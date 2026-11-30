"""Local Phosphene bridge for LTX-2.5 audio-driven portrait video."""

from __future__ import annotations

import io
import json
import math
import os
import struct
import subprocess
import tempfile
import time
from collections.abc import Callable
from hashlib import sha256
from pathlib import Path
from typing import Literal

import requests

from local_tts import audio_duration_seconds


FPS = 24
MAX_SECONDS = 10
PROMPT = (
    "Fixed-camera portrait of the same subject as in the reference image. "
    "Preserve the identity, visual style, clothing, background, and framing. "
    "The subject speaks in sync with the supplied audio, with subtle natural "
    "blinks and head motion, then relaxes their lips when speech ends."
)
RELAXED_JAW_PROMPT = (
    "Fixed-camera portrait of the same subject as in the reference image. "
    "Preserve the identity, visual style, clothing, background, and framing. "
    "The subject speaks conversationally in sync with the supplied audio. "
    "Their jaw stays relaxed, close to its resting position. The lips articulate "
    "each syllable with small, smooth movements and gently meet at pauses. "
    "Blinks and head movements are subtle."
)
EXPRESSIVE_PROMPT = (
    "A fixed camera shows the same character as the reference. Preserve its original illustration "
    "or animation style, face proportions, colors, outline, clothing, background and framing. "
    "The character speaks conversationally in sync with the supplied audio, with clearly readable, "
    "smoothly changing mouth shapes. The mouth opens distinctly on stressed vowels, rounds on "
    "rounded vowels, and gently closes for closed-mouth consonants and pauses. The corners of "
    "the mouth and the cheeks move naturally with each phrase. On emphasized words the eyebrows "
    "lift and the eyes brighten, then the face settles back to a relaxed expression during pauses. "
    "Head and body motion stay gentle."
)
PromptStyle = Literal["standard", "relaxed", "expressive"]
_PROMPT_CACHE = {
    "standard": (PROMPT, "prompt.safetensors"),
    "relaxed": (RELAXED_JAW_PROMPT, "prompt-relaxed-jaw.safetensors"),
    "expressive": (EXPRESSIVE_PROMPT, "prompt-expressive.safetensors"),
}


class LocalLTXError(RuntimeError):
    """An actionable failure from the local LTX generation path."""


def speech_frame_count(duration: float) -> int:
    if not 0 < duration <= MAX_SECONDS:
        raise LocalLTXError(
            f"LTX-2.5 当前支持最长 {MAX_SECONDS} 秒的语音。"
            f"本次语音 {duration:.1f} 秒，请缩短台词或切换 MuseTalk。"
        )
    # LTX requires 8n+1 frames. Round up to cover the complete speech.
    return max(33, 1 + 8 * math.ceil((duration * FPS - 1) / 8))


def prepare_conditioning_audio(wav: bytes, destination: Path, *, frames: int) -> None:
    """Apply QuokkaiLab's MIT-licensed ringmod70 recipe to the model input."""
    import numpy as np
    import soundfile as sf
    from scipy.signal import butter, sosfiltfilt

    samples, rate = sf.read(io.BytesIO(wav), dtype="float64", always_2d=True)
    speech = samples.mean(axis=1)
    active = np.flatnonzero(np.abs(speech) > 0.01)
    if rate <= 13000 or not active.size or not np.isfinite(speech).all():
        raise LocalLTXError("本机 LTX 需要包含清晰语音且采样率高于 13 kHz 的 WAV。")

    pad = max(0, math.ceil((frames + 1) * rate / FPS) - speech.size)
    speech = np.pad(speech, (0, pad))
    time_axis = np.arange(speech.size) / rate
    modulation = 0.55 + 0.45 * np.cos(2 * np.pi * 70 * time_axis)
    band = butter(2, [180, 6500], fs=rate, btype="bandpass", output="sos")
    driver = sosfiltfilt(band, speech * modulation)
    driver *= 0.95 / max(np.max(np.abs(driver)), np.finfo(float).tiny)
    first, last = active[[0, -1]]
    driver[:first + 1] = speech[:first + 1]
    driver[last:] = speech[last:]
    driver[speech == 0] = 0
    sf.write(destination, driver, rate, subtype="PCM_24")


def trim_to_speech(video: bytes, wav: bytes) -> bytes:
    """Keep native LTX frames through the end of the speech."""
    with tempfile.TemporaryDirectory(prefix="local-ltx-trim-") as directory:
        original = Path(directory) / "motion.mp4"
        speech = Path(directory) / "speech.wav"
        output = Path(directory) / "final.mp4"
        original.write_bytes(video)
        speech.write_bytes(wav)
        subprocess.run([
            "ffmpeg", "-v", "error", "-i", str(original), "-i", str(speech),
            "-map", "0:v:0", "-map", "1:a:0", "-t", f"{audio_duration_seconds(wav):.6f}",
            "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-movflags", "+faststart", str(output),
        ], check=True, timeout=60)
        return output.read_bytes()


def prepare_reference(media: bytes, *, detailed: bool = False) -> tuple[bytes, int, int]:
    """Decode an image or the first frame of a video and choose an LTX canvas."""
    with tempfile.TemporaryDirectory(prefix="local-ltx-") as directory:
        source = Path(directory) / "reference"
        source.write_bytes(media)
        try:
            png = subprocess.run(
                [
                    "ffmpeg", "-v", "error", "-i", str(source), "-map", "0:v:0",
                    "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1",
                ],
                check=True, capture_output=True, timeout=30,
            ).stdout
        except (OSError, subprocess.SubprocessError) as exc:
            raise LocalLTXError("无法读取人物素材，请换一张照片或一个可播放的视频。") from exc

    if len(png) < 24 or png[:8] != b"\x89PNG\r\n\x1a\n":
        raise LocalLTXError("人物素材中没有可用的画面。")
    width, height = struct.unpack_from(">II", png, 16)
    square = max(width, height) / min(width, height) < 1.16
    square_edge, other_edge = (512, 640) if detailed else (448, 512)
    edge = square_edge if square else other_edge
    while True:
        scale = edge / max(width, height)
        canvas_width = max(256, round(width * scale / 64) * 64)
        canvas_height = max(256, round(height * scale / 64) * 64)
        if not detailed or canvas_width * canvas_height <= square_edge**2:
            return png, canvas_width, canvas_height
        edge -= 64


def last_reference_frame(video: bytes) -> bytes:
    """Use the previous segment's ending pose as the next segment's start."""
    with tempfile.TemporaryDirectory(prefix="local-ltx-continuation-") as directory:
        source = Path(directory) / "segment.mp4"
        source.write_bytes(video)
        try:
            png = subprocess.run([
                "ffmpeg", "-v", "error", "-sseof", "-0.5", "-i", str(source),
                "-map", "0:v:0", "-vf", "reverse", "-frames:v", "1",
                "-f", "image2pipe", "-c:v", "png", "pipe:1",
            ], check=True, capture_output=True, timeout=30).stdout
        except (OSError, subprocess.SubprocessError) as exc:
            raise LocalLTXError("无法读取上一段视频的末帧。") from exc
    if not png.startswith(b"\x89PNG\r\n\x1a\n"):
        raise LocalLTXError("上一段视频没有可用的末帧。")
    return png


class ConditionedLTX:
    """Render native A2V in short-lived MLX processes and mux the source speech."""

    def __init__(self) -> None:
        self.source = Path(__file__).resolve().parent / ".runtime" / "ltx-mlx"
        self.phosphene = os.environ.get("PHOSPHENE_LOCAL_URL", "").rstrip("/")

    @property
    def available(self) -> bool:
        return self.is_available()

    @property
    def relaxed_jaw_available(self) -> bool:
        return self.is_available("relaxed")

    def is_available(self, prompt_style: PromptStyle = "standard") -> bool:
        pipeline = self.source / "packages/ltx-pipelines-mlx/src/ltx_pipelines_mlx/a2vid_distilled.py"
        return pipeline.is_file() and self._runtime(prompt_style=prompt_style) is not None

    def _local_runtime(self, *, prompt_style: PromptStyle = "standard") -> tuple[Path, Path, Path] | None:
        python = self.source / "python/bin/python"
        models = self.source / "models"
        prompt_text, cache_name = _PROMPT_CACHE[prompt_style]
        prompt = self.source / cache_name
        if not (python.is_file() and prompt.is_file()
                and (models / "ltx-2.5-mlx-q4/transformer-distilled.safetensors").is_file()):
            return None
        try:
            digest = prompt.with_suffix(".sha256").read_text().strip()
        except OSError:
            return None
        if digest != sha256(prompt_text.encode("utf-8")).hexdigest():
            return None
        return python, models, prompt

    def _runtime(self, *, prompt_style: PromptStyle = "standard") -> tuple[Path, Path, Path | None] | None:
        return self._local_runtime(prompt_style=prompt_style)

    def wait_for_phosphene(self, progress: Callable[[float, str], None]) -> None:
        if not self.phosphene:
            return
        deadline = time.monotonic() + 1800
        with requests.Session() as session:
            session.trust_env = False
            while time.monotonic() < deadline:
                try:
                    response = session.get(self.phosphene + "/status", timeout=2)
                    response.raise_for_status()
                    state = response.json()
                except (requests.RequestException, ValueError):
                    # A standalone render can run with Phosphene turned off.
                    return
                if not (state.get("running") or (state.get("gpu") or {}).get("busy")):
                    return
                progress(0.02, "等待本机已有的 LTX 生成任务结束")
                time.sleep(2)
        raise LocalLTXError("本机 LTX 仍在执行其他任务，请在工作台查看队列。")

    def _run(
        self, python: Path, worker: Path, mode: str, job: Path, source: Path,
        progress: Callable[[float, str], None],
    ) -> None:
        env = os.environ.copy()
        env["PYTHONPATH"] = os.pathsep.join(str(source / "packages" / package / "src") for package in (
            "ltx-core-mlx", "ltx-pipelines-mlx",
        ))
        status = job / "progress.json"
        log_path = job / f"{mode}.log"
        deadline = time.monotonic() + 1800
        with log_path.open("w+b") as log, subprocess.Popen(
            [str(python), "-u", str(worker), mode, str(job)],
            cwd=job, env=env, stdout=log, stderr=subprocess.STDOUT,
        ) as process:
            reported = None
            try:
                while process.poll() is None:
                    if mode == "render" and status.is_file():
                        update = tuple(json.loads(status.read_text()))
                        if reported != update:
                            progress(*update)
                            reported = update
                    if time.monotonic() >= deadline:
                        raise LocalLTXError("本机 LTX-2.5 生成超时。")
                    time.sleep(0.5)
            finally:
                if process.poll() is None:
                    process.kill()
            if process.returncode:
                log.seek(max(0, log.seek(0, os.SEEK_END) - 1600))
                detail = log.read().decode(errors="replace").strip().splitlines()
                raise LocalLTXError(f"本机 LTX-2.5 生成失败：{detail[-1] if detail else process.returncode}")
