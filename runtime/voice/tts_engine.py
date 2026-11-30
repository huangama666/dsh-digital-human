from __future__ import annotations

import io
import random
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any

CUSTOM_VOICE_MODEL = "mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit"
CLONE_MODEL = "mlx-community/Qwen3-TTS-12Hz-0.6B-Base-8bit"


@dataclass(frozen=True)
class GenerationInput:
    text: str
    voice: str
    language: str
    speed: float
    instructions: str | None
    reference_audio: Path | None
    reference_text: str | None
    seed: int
    max_tokens: int


class TTSEngine:
    """Lazy, single-request MLX-Audio wrapper for the two Qwen3-TTS modes."""

    def __init__(self) -> None:
        self._model: Any | None = None
        self._model_id: str | None = None
        self._lock = threading.RLock()
        self._last_generation_token_counts: tuple[int, ...] = ()
        self._last_generation_hit_token_limit = False

    @property
    def loaded_model(self) -> str | None:
        return self._model_id

    @property
    def last_generation_token_counts(self) -> tuple[int, ...]:
        return self._last_generation_token_counts

    @property
    def last_generation_hit_token_limit(self) -> bool:
        return self._last_generation_hit_token_limit

    def _load(self, model_id: str) -> Any:
        if self._model is not None and self._model_id == model_id:
            return self._model
        if self._model is not None:
            self._model = None
            self._model_id = None
            try:
                import mlx.core as mx

                mx.clear_cache()
            except ImportError:
                pass
        try:
            from mlx_audio.tts.utils import load_model
        except ImportError as exc:
            raise RuntimeError(
                "MLX-Audio is not installed. Run `python -m pip install -e .`."
            ) from exc
        self._model = load_model(model_id)
        self._model_id = model_id
        return self._model

    @staticmethod
    def _to_wav(results: Any) -> tuple[bytes, tuple[int, ...]]:
        import numpy as np
        import soundfile as sf

        chunks: list[np.ndarray] = []
        token_counts: list[int] = []
        sample_rate: int | None = None
        for result in results:
            chunks.append(np.asarray(result.audio, dtype=np.float32).reshape(-1))
            sample_rate = int(result.sample_rate)
            token_count = getattr(result, "token_count", None)
            if token_count is not None:
                token_counts.append(int(token_count))
        if not chunks or sample_rate is None:
            raise RuntimeError("Qwen TTS returned no audio")
        audio = np.concatenate(chunks)
        output = io.BytesIO()
        sf.write(output, audio, sample_rate, format="WAV", subtype="PCM_16")
        return output.getvalue(), tuple(token_counts)

    def generate(self, request: Any) -> tuple[bytes, str]:
        is_clone = bool(getattr(request, "voice_profile", None))
        model_id = CLONE_MODEL if is_clone else CUSTOM_VOICE_MODEL
        generation = GenerationInput(
            text=request.input,
            voice=request.voice,
            language=request.language,
            speed=request.speed,
            instructions=request.instructions,
            reference_audio=getattr(request, "reference_audio", None),
            reference_text=getattr(request, "reference_text", None),
            seed=request.seed,
            max_tokens=request.max_tokens,
        )
        with self._lock:
            import numpy as np

            self._last_generation_token_counts = ()
            self._last_generation_hit_token_limit = False
            random.seed(generation.seed)
            np.random.seed(generation.seed)
            try:
                import mlx.core as mx

                mx.random.seed(generation.seed)
            except ImportError:
                pass
            model = self._load(model_id)
            results = model.generate(
                text=generation.text,
                voice=generation.voice,
                speed=generation.speed,
                lang_code=generation.language,
                instruct=generation.instructions,
                ref_audio=(
                    str(generation.reference_audio)
                    if generation.reference_audio is not None
                    else None
                ),
                ref_text=generation.reference_text,
                max_tokens=generation.max_tokens,
                verbose=False,
            )
            audio_bytes, token_counts = self._to_wav(results)
            self._last_generation_token_counts = token_counts
            self._last_generation_hit_token_limit = any(
                count >= generation.max_tokens for count in token_counts
            )
            return audio_bytes, "voice_clone" if is_clone else "custom_voice"
