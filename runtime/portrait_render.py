"""Preserve approved speech samples when conditioning the migrated LTX worker."""

import io
import json
import math
import shutil
import struct
import tempfile
from collections.abc import Callable
from pathlib import Path

import numpy as np
import soundfile as sf

import local_ltx
from local_ltx import FPS, ConditionedLTX, LocalLTXError, speech_frame_count, trim_to_speech
from local_tts import audio_duration_seconds


def trim_speech_tail(wav: bytes) -> bytes:
    """Remove excess low-energy audio after the final phrase, keeping 160 ms for its decay."""
    try:
        with sf.SoundFile(io.BytesIO(wav)) as source:
            rate, subtype = source.samplerate, source.subtype
            samples = source.read(dtype="float64", always_2d=True)
    except (OSError, sf.LibsndfileError) as exc:
        raise LocalLTXError("无法读取配音的 WAV 音频。") from exc
    if not samples.size or not np.isfinite(samples).all():
        return wav

    window = max(1, round(rate * 0.03))
    starts = np.arange(0, len(samples), window)
    lengths = np.minimum(window, len(samples) - starts)
    mean_square = np.add.reduceat(np.mean(samples * samples, axis=1), starts) / lengths
    peak = np.max(mean_square)
    if peak == 0:
        return wav
    audible = np.flatnonzero(mean_square >= min(10 ** (-45 / 10), peak * 10 ** (-35 / 10)))
    end = (int(audible[-1]) + 1) * window + math.ceil(rate * 0.16)
    if end >= len(samples):
        return wav

    output = io.BytesIO()
    sf.write(output, samples[:end], rate, format="WAV", subtype=subtype)
    return output.getvalue()


def prepare_conditioning_audio(wav: bytes, destination: Path, *, frames: int) -> None:
    """Downmix to mono and append silence without filtering, modulation, or gain."""
    samples, rate = sf.read(io.BytesIO(wav), dtype="float64", always_2d=True)
    speech = samples.mean(axis=1)
    if rate <= 13000 or not np.isfinite(speech).all() or not np.any(speech):
        raise LocalLTXError("本机 LTX 需要包含清晰语音且采样率高于 13 kHz 的 WAV。")
    padding = max(0, math.ceil((frames + 1) * rate / FPS) - len(speech))
    sf.write(destination, np.pad(speech, (0, padding)), rate, subtype="PCM_24")


def reference_canvas(png: bytes, *, max_edge: int, max_pixels: int) -> tuple[int, int]:
    """Fit the decoded portrait into the configured native LTX pixel budget."""
    width, height = struct.unpack_from(">II", png, 16)
    scale = min(max_edge / max(width, height), math.sqrt(max_pixels / (width * height)))
    canvas = [max(256, math.floor(width * scale / 64) * 64), max(256, math.floor(height * scale / 64) * 64)]
    while canvas[0] * canvas[1] > max_pixels:
        canvas[0 if canvas[0] >= canvas[1] else 1] -= 64
    return canvas[0], canvas[1]


class PortraitRenderer(ConditionedLTX):
    """Use migrated weights and prompt caches with the supplied speech waveform."""

    def render(
        self, portrait: bytes, width: int, height: int, wav: bytes,
        progress: Callable[[float, str], None], *, prompt_style: local_ltx.PromptStyle = "standard",
    ) -> bytes:
        """Generate native frames with the supplied speech and mux the same WAV."""
        frames = speech_frame_count(audio_duration_seconds(wav))
        runtime = self._runtime(prompt_style=prompt_style)
        if runtime is None:
            raise LocalLTXError("本机 LTX 原声驱动未配置，请检查 MLX 源码和本机权重路径。")
        python, models, cached_prompt = runtime
        self.wait_for_phosphene(progress)
        worker = Path(local_ltx.__file__).with_name("ltx_worker.py")
        with tempfile.TemporaryDirectory(prefix="ltx-portrait-") as directory:
            job = Path(directory)
            (job / "portrait.png").write_bytes(portrait)
            prepare_conditioning_audio(wav, job / "driver.wav", frames=frames)
            (job / "settings.json").write_text(json.dumps({
                "models": str(models), "width": width, "height": height,
                "frames": frames, "fps": FPS, "prompt": local_ltx._PROMPT_CACHE[prompt_style][0],
            }))
            progress(0.05, "正在加载 LTX-2.5 人物和语音条件")
            if cached_prompt:
                shutil.copyfile(cached_prompt, job / "prompt.safetensors")
            else:
                self._run(python, worker, "encode", job, self.project / "ltx-2-mlx", progress)
            progress(0.12, "正在载入 LTX-2.5 生成模型")
            self._run(python, worker, "render", job, self.source, progress)
            progress(0.97, "正在合入原始配音")
            return trim_to_speech((job / "render.mp4").read_bytes(), wav)
