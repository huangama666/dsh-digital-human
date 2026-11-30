"""Split a narration into complete WAV segments for LTX audio conditioning."""

from __future__ import annotations

import re
from collections import deque
from collections.abc import Callable
from math import isclose

from local_tts import LocalTTSError, LocalTTSLengthError, audio_duration_seconds
from ltx_concat import join_ltx_speech


_TOKEN = re.compile(
    r"(?:(?P<sentence>(?:[。！？!?…]|\.(?![A-Za-z0-9]))+[”’」』）》】〉〕\"')\]]*)"
    r"|(?P<clause>[，、,；;：:]+[”’」』）》】〉〕\"')\]]*)"
    r"|(?P<number>[0-9]+(?:[.,][0-9]+)*)"
    r"|(?P<word>[A-Za-z][A-Za-z0-9]*(?:['’\-][A-Za-z0-9]+)*)"
    r"|(?P<character>[^\W_])|(?P<other>\S))\s*"
)
_TTS_PADDING_SECONDS = 0.75
_OPENING_PUNCTUATION = "“‘「『（(【["


def _split_point(text: str, limit: float, *, balance: bool = False) -> int | None:
    boundaries = []
    seconds = 0.0
    has_speech = False
    last_spoken = 0
    for token in _TOKEN.finditer(text):
        kind = token.lastgroup
        end = token.end()
        if kind in {"word", "character", "number"}:
            has_speech = True
            last_spoken = end
            if kind == "number":
                seconds += max(0.4, len(token.group("number")) * 0.25)
            else:
                seconds += 0.4 if kind == "word" else 1 / 3.3
        elif kind == "sentence":
            seconds += 0.25
        elif kind == "clause":
            seconds += 0.15

        if not has_speech or end == len(text) or token.group().rstrip() in _OPENING_PUNCTUATION:
            continue
        if kind == "sentence" or "\n" in token.group():
            priority = 2
        elif kind == "clause":
            priority = 1
        elif text[end].isalnum() or text[end] in _OPENING_PUNCTUATION:
            priority = 0
        else:
            continue
        boundaries.append((end, seconds, priority))

    # Each side needs some speech. Keep trailing punctuation with the words.
    boundaries = [point for point in boundaries if point[0] < last_spoken]
    if not boundaries:
        return None

    if balance:
        midpoint = seconds / 2
        central = [point for point in boundaries if abs(point[1] - midpoint) <= seconds / 4]
        candidates = central or boundaries
        return max(candidates, key=lambda point: (point[2], -abs(point[1] - midpoint)))[0]

    if seconds + _TTS_PADDING_SECONDS <= limit:
        return None
    fitting = [point for point in boundaries if point[1] + _TTS_PADDING_SECONDS <= limit]
    return max(fitting, key=lambda point: (point[2], point[0]))[0] if fitting else boundaries[0][0]


def _estimated_segments(text: str, limit: float) -> deque[str]:
    segments = deque()
    while (split := _split_point(text, limit)) is not None:
        segments.append(text[:split])
        text = text[split:]
    segments.append(text)
    return segments


def synthesize_ltx_segments(
    text: str,
    synthesize: Callable[[str], bytes],
    max_seconds: float,
    progress: Callable[[float, str], None],
) -> list[bytes]:
    if not text.strip():
        raise ValueError("请输入要生成配音的文字。")
    if max_seconds <= 0:
        raise ValueError("LTX 音频时长上限必须大于 0。")

    pending = deque([text])
    progress(0, "正在生成配音")
    completed = []
    completed_characters = 0
    completed_duration = 0.0
    while pending:
        segment = pending.popleft()
        try:
            audio = synthesize(segment)
            duration = audio_duration_seconds(audio)
        except LocalTTSLengthError as exc:
            length_error = exc
        else:
            if duration <= 0:
                raise LocalTTSError("本机音色生成的音频为空，请重试或更换音色。")
            if duration <= max_seconds:
                completed.append(audio)
                completed_characters += len(segment)
                completed_duration += duration
                progress(completed_characters / len(text), f"已完成 {len(completed)} 段配音")
                continue
            length_error = LocalTTSLengthError(
                f"配音片段仍有 {duration:.1f} 秒，超过 LTX 单段 {max_seconds:g} 秒上限，"
                "且无法继续断句。请重试或更换音色。"
            )

        shorter = _estimated_segments(segment, max_seconds)
        if len(shorter) == 1:
            split = _split_point(segment, max_seconds, balance=True)
            if split is None:
                raise length_error
            shorter = [segment[:split], segment[split:]]
        pending.extendleft(reversed(shorter))

    if len(completed) > 1 and (completed_duration <= max_seconds or isclose(completed_duration, max_seconds)):
        combined = join_ltx_speech(completed)
        if audio_duration_seconds(combined) <= max_seconds:
            return [combined]
    return completed
