"""Small client for the existing local Qwen3-TTS service."""

from __future__ import annotations

import io
import os
import math
import re
import wave
from typing import Any

import requests


class LocalTTSError(RuntimeError):
    """Raised when the local Qwen service is unavailable or rejects a request."""


class LocalTTSLengthError(LocalTTSError):
    """The generated speech exceeded its duration or token budget."""


AUDIO_TOKENS_PER_SECOND = 12.5
AUDIO_DURATION_TOLERANCE_SECONDS = 0.5
TOKEN_LIMIT_DURATION_MARGIN_SECONDS = 0.25
MAX_PHYSICAL_AUDIO_SECONDS = 330.0
TTS_RETRY_SEEDS = (42, 43, 44)


def max_allowed_audio_seconds(text: str, language: str = "Chinese") -> float:
    compact = re.sub(r"\s+", "", text)
    cjk_count = len(re.findall(r"[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]", compact))
    latin_words = len(re.findall(r"[A-Za-z0-9]+", text))
    expected_seconds = 1.0 + cjk_count / 3.3 + latin_words / 2.5
    return min(320.0, max(8.0, expected_seconds * 2.0 + 2.0))


def max_audio_tokens(text: str, language: str = "Chinese") -> int:
    return min(
        4096,
        max(96, math.ceil(max_allowed_audio_seconds(text, language) * AUDIO_TOKENS_PER_SECOND)),
    )


def audio_duration_seconds(audio_bytes: bytes) -> float:
    try:
        with wave.open(io.BytesIO(audio_bytes), "rb") as wav_file:
            frame_rate = wav_file.getframerate()
            duration = wav_file.getnframes() / frame_rate
    except (EOFError, wave.Error, ZeroDivisionError) as exc:
        raise LocalTTSError(f"无法读取本机 TTS 生成的 WAV：{exc}") from exc
    if duration > MAX_PHYSICAL_AUDIO_SECONDS:
        raise LocalTTSLengthError(
            f"本机音色生成了异常的 {duration:.1f} 秒音频，已停止口型合成。"
        )
    return duration


def validate_synthesized_audio(
    audio_bytes: bytes,
    *,
    text: str,
    language: str = "Chinese",
) -> float:
    duration = audio_duration_seconds(audio_bytes)

    limit = max_allowed_audio_seconds(text, language)
    protection_limit = limit + AUDIO_DURATION_TOLERANCE_SECONDS
    if duration > protection_limit:
        raise LocalTTSLengthError(
            f"本机音色生成了 {duration:.1f} 秒音频，明显过长"
            f"（当前文本保护上限 {protection_limit:.1f} 秒），"
            "已停止口型合成；请重试或更换音色。"
        )
    return duration


def _stop_reason(response: Any) -> str | None:
    headers = getattr(response, "headers", None)
    try:
        value = headers.get("X-TTS-Stop-Reason")
    except (AttributeError, TypeError):
        return None
    return value.lower() if isinstance(value, str) else None


def generation_hit_token_limit(
    *,
    response: Any,
    duration: float,
    max_tokens: int,
) -> bool:
    stop_reason = _stop_reason(response)
    if stop_reason == "length":
        return True
    if stop_reason == "eos":
        return False

    token_budget_seconds = max_tokens / AUDIO_TOKENS_PER_SECOND
    return abs(duration - token_budget_seconds) <= TOKEN_LIMIT_DURATION_MARGIN_SECONDS


class QwenTTSClient:
    def __init__(self, endpoint: str | None = None, timeout: float = 600.0) -> None:
        self.endpoint = (endpoint or os.environ.get("QWEN_TTS_ENDPOINT") or "http://127.0.0.1:7860").rstrip("/")
        self.timeout = timeout

    def health(self) -> dict[str, Any]:
        response = requests.get(f"{self.endpoint}/api/health", timeout=5)
        response.raise_for_status()
        return response.json()

    def voices(self) -> dict[str, Any]:
        try:
            response = requests.get(f"{self.endpoint}/api/voices", timeout=10)
            response.raise_for_status()
            return response.json()
        except requests.RequestException as exc:
            raise LocalTTSError(f"无法连接本机 Qwen TTS：{exc}") from exc

    def synthesize(
        self,
        *,
        text: str,
        voice_id: str,
        voice_profile: str | None = None,
        reference_text: str | None = None,
        language: str = "Chinese",
    ) -> bytes:
        token_limit = max_audio_tokens(text, language)
        payload: dict[str, Any] = {
            "model": "qwen3-tts",
            "input": text,
            "voice": voice_id,
            "response_format": "wav",
            "speed": 1.0,
            "language": language,
            "max_tokens": token_limit,
        }
        if voice_profile:
            payload.update(
                voice_profile=voice_profile,
                reference_text=reference_text or "",
            )

        for attempt, seed in enumerate(TTS_RETRY_SEEDS, start=1):
            try:
                response = requests.post(
                    f"{self.endpoint}/v1/audio/speech",
                    json=payload | {"seed": seed},
                    timeout=self.timeout,
                )
            except requests.RequestException as exc:
                raise LocalTTSError(f"本机 Qwen TTS 请求失败：{exc}") from exc

            if response.status_code != 200:
                detail = response.text[:500]
                error_type = LocalTTSError
                if response.status_code == 502 and "TTS generation failed to reach end-of-speech" in detail:
                    error_type = LocalTTSLengthError
                raise error_type(
                    f"本机 Qwen TTS 返回 {response.status_code}：{detail}"
                )

            duration = audio_duration_seconds(response.content)
            if generation_hit_token_limit(
                response=response,
                duration=duration,
                max_tokens=token_limit,
            ):
                if attempt < len(TTS_RETRY_SEEDS):
                    continue
                raise LocalTTSLengthError(
                    f"本机音色连续 {len(TTS_RETRY_SEEDS)} 次未正常结束"
                    "（均跑满音频长度上限），已停止口型合成；"
                    "请更换克隆音色或缩短参考音频。"
                )

            if _stop_reason(response) != "eos":
                validate_synthesized_audio(
                    response.content,
                    text=text,
                    language=language,
                )
            return response.content

        raise AssertionError("unreachable")

