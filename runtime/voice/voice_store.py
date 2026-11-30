from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4


# Browser MediaRecorder commonly emits WebM/OGG/MP4; ffmpeg-backed MLX-Audio
# decoding handles these containers in addition to the usual upload formats.
ALLOWED_AUDIO_EXTENSIONS = {".wav", ".mp3", ".m4a", ".flac", ".webm", ".ogg", ".mp4", ".caf"}
MAX_AUDIO_BYTES = 20 * 1024 * 1024
VOICE_ID_PATTERN = re.compile(r"^[a-f0-9]{12}$")


class VoiceStore:
    """Persist local clone profiles and keep every path under one root."""

    def __init__(self, root: Path | str = Path("data/voices")) -> None:
        self.root = Path(root).expanduser().resolve()
        self.audio_root = self.root / "audio"
        self.metadata_path = self.root / "voices.json"
        self.audio_root.mkdir(parents=True, exist_ok=True)
        if not self.metadata_path.exists():
            self._write_profiles([])

    def _read_profiles(self) -> list[dict]:
        try:
            payload = json.loads(self.metadata_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return []
        return payload if isinstance(payload, list) else []

    def _write_profiles(self, profiles: list[dict]) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        temporary_path = self.metadata_path.with_suffix(".json.tmp")
        temporary_path.write_text(
            json.dumps(profiles, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        temporary_path.replace(self.metadata_path)

    @staticmethod
    def _validate_audio_name(audio_name: str) -> str:
        safe_name = Path(audio_name).name
        if not audio_name or safe_name != audio_name:
            raise ValueError("audio filename must not contain a path")
        if Path(safe_name).suffix.lower() not in ALLOWED_AUDIO_EXTENSIONS:
            raise ValueError("unsupported audio format")
        return safe_name

    @staticmethod
    def _validate_voice_id(voice_id: str) -> None:
        if not VOICE_ID_PATTERN.fullmatch(voice_id):
            raise ValueError("invalid voice id")

    def list(self) -> list[dict]:
        return sorted(
            self._read_profiles(),
            key=lambda profile: profile.get("created_at", ""),
            reverse=True,
        )

    def get(self, voice_id: str) -> dict | None:
        self._validate_voice_id(voice_id)
        return next((item for item in self._read_profiles() if item.get("id") == voice_id), None)

    def create(
        self,
        name: str,
        audio_name: str,
        audio_bytes: bytes,
        reference_text: str,
    ) -> dict:
        clean_name = name.strip()
        clean_text = reference_text.strip()
        if not clean_name:
            raise ValueError("voice name is required")
        if not clean_text:
            raise ValueError("reference text is required")
        if not audio_bytes:
            raise ValueError("audio is required")
        if len(audio_bytes) > MAX_AUDIO_BYTES:
            raise ValueError("audio exceeds 20MB limit")

        safe_audio_name = self._validate_audio_name(audio_name)
        voice_id = uuid4().hex[:12]
        voice_dir = self.audio_root / voice_id
        voice_dir.mkdir(parents=True, exist_ok=False)
        audio_path = voice_dir / safe_audio_name
        audio_path.write_bytes(audio_bytes)

        profile = {
            "id": voice_id,
            "name": clean_name,
            "kind": "clone",
            "model": "mlx-community/Qwen3-TTS-12Hz-0.6B-Base-8bit",
            "audio_path": str(Path("audio") / voice_id / safe_audio_name),
            "reference_text": clean_text,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        profiles = self._read_profiles()
        profiles.append(profile)
        self._write_profiles(profiles)
        return profile

    def audio_path(self, voice_id: str) -> Path:
        profile = self.get(voice_id)
        if profile is None:
            raise KeyError(voice_id)
        candidate = (self.root / profile["audio_path"]).resolve()
        if self.root not in candidate.parents:
            raise ValueError("stored audio path escapes voice store")
        if not candidate.is_file():
            raise FileNotFoundError(candidate)
        return candidate

    def delete(self, voice_id: str) -> bool:
        self._validate_voice_id(voice_id)
        profiles = self._read_profiles()
        profile = next((item for item in profiles if item.get("id") == voice_id), None)
        if profile is None:
            return False
        voice_dir = (self.root / "audio" / voice_id).resolve()
        if self.root not in voice_dir.parents:
            raise ValueError("voice path escapes voice store")
        for child in voice_dir.iterdir() if voice_dir.is_dir() else ():
            if child.is_file() or child.is_symlink():
                child.unlink()
        if voice_dir.is_dir():
            voice_dir.rmdir()
        self._write_profiles([item for item in profiles if item.get("id") != voice_id])
        return True
