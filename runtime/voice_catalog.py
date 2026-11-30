"""Serialize Qwen voice catalog writes and recover staged reference deletions."""

import json
import shutil
import threading

from voice_store import VOICE_ID_PATTERN, VoiceStore


class ManagedVoiceStore(VoiceStore):
    """Retain clone IDs, speech references, and Qwen's on-disk profile format."""

    def __init__(self, root):
        super().__init__(root)
        self._mutations = threading.Lock()
        self._recover_deletions()

    def _read_profiles(self):
        data = json.loads(self.metadata_path.read_text(encoding="utf-8"))
        if not isinstance(data, list) or not all(isinstance(profile, dict) for profile in data):
            raise RuntimeError("Qwen voice catalog is unreadable")
        return data

    def create(self, name, audio_name, audio_bytes, reference_text):
        with self._mutations:
            self._read_profiles()
            return super().create(name, audio_name, audio_bytes, reference_text)

    def rename(self, voice_id, name):
        """Commit only the display name of an existing clone."""
        self._validate_voice_id(voice_id)
        with self._mutations:
            profiles = self._read_profiles()
            for profile in profiles:
                if profile.get("id") == voice_id:
                    profile["name"] = name
                    self._write_profiles(profiles)
                    return True
            return False

    def reference(self, voice_id):
        """Read audio and its transcript while mutations are excluded."""
        with self._mutations:
            profiles = self._read_profiles()
            profile = next((entry for entry in profiles if entry.get("id") == voice_id), None)
            if profile is None:
                return None
            return self.audio_path(voice_id).read_bytes(), profile["reference_text"]

    def delete(self, voice_id):
        """Remove the profile and recording, restoring the recording if metadata fails."""
        self._validate_voice_id(voice_id)
        with self._mutations:
            profiles = self._read_profiles()
            remaining = [profile for profile in profiles if profile.get("id") != voice_id]
            if len(remaining) == len(profiles):
                return False
            original = self.audio_root / voice_id
            staged = self.audio_root / f".delete-{voice_id}"
            if original.is_symlink() or self.root not in original.resolve().parents:
                raise RuntimeError("Qwen voice recording path escapes its store")
            if original.exists():
                original.rename(staged)
            try:
                self._write_profiles(remaining)
            except Exception:
                if staged.exists():
                    staged.rename(original)
                raise
            if staged.exists():
                shutil.rmtree(staged)
            return True

    def _recover_deletions(self):
        saved = {profile.get("id") for profile in self._read_profiles()}
        for staged in self.audio_root.glob(".delete-*"):
            voice_id = staged.name.removeprefix(".delete-")
            if not VOICE_ID_PATTERN.fullmatch(voice_id) or staged.is_symlink() or not staged.is_dir():
                continue
            if voice_id in saved:
                staged.rename(self.audio_root / voice_id)
            else:
                shutil.rmtree(staged)
