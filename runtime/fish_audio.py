"""Host private Fish Audio synthesis, reusable takes and named presets."""

import io
import secrets
import sqlite3
import threading
import time
import wave
from collections import OrderedDict
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Callable, Literal

import requests
import msgpack
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError

SAMPLE_RATE = 24000
MAX_RESPONSE_BYTES = 4 * 1024 * 1024
MAX_TAKE_BYTES = 64 * 1024 * 1024
MAX_CACHE_BYTES = 96 * 1024 * 1024
MAX_TAKES = 4
SCHEMA_VERSION = 1

PreviewId = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{32}$")]
PresetName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class FishSettings(BaseModel):
    """All per-segment settings preserved by a named preset."""

    model_config = ConfigDict(extra="forbid", strict=True, frozen=True, str_strip_whitespace=True)

    model: Literal["s2.1-pro", "s2.1-pro-free", "s2-pro"]
    reference_id: str = Field(alias="referenceId", pattern=r"^(?:[A-Za-z0-9_-]{1,128}|local:[a-f0-9]{12})$")
    emotion: str = Field(min_length=1, max_length=80, pattern=r"^[^\[\]\r\n\x00-\x1f]+$")
    speed: float = Field(ge=0.5, le=2)
    temperature: float = Field(ge=0, le=1)
    top_p: float = Field(alias="topP", ge=0, le=1)


class PreviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    text: str = Field(min_length=1, max_length=4000)
    settings: FishSettings


class SavePresetRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: PresetName
    preview_id: PreviewId = Field(alias="previewId")


class FishError(RuntimeError):
    """Stable failure reported by the private renderer."""

    def __init__(self, code: str, status: int):
        super().__init__(code)
        self.code, self.status = code, status


@dataclass(frozen=True)
class Take:
    text: str
    settings: FishSettings
    segments: tuple[bytes, ...]
    size: int


class FishAudio:
    """Keep completed audio in memory and write preset changes transactionally."""

    def __init__(self, preset_path: Path, timeout: float):
        self._preset_path = preset_path
        self._timeout = timeout
        self._generation = threading.Lock()
        self._cache_lock = threading.Lock()
        self._takes: OrderedDict[str, Take] = OrderedDict()

    def _synthesize(self, key: str, text: str, settings: FishSettings, deadline: float, reference) -> bytes:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise FishError("fishUnavailable", 504)
        pcm = bytearray()
        payload = {
            "text": f"[{settings.emotion}] {text.strip()}",
            "format": "pcm", "sample_rate": SAMPLE_RATE,
            "temperature": settings.temperature, "top_p": settings.top_p, "prosody": {"speed": settings.speed},
        }
        headers = {"Authorization": f"Bearer {key}", "model": settings.model}
        if reference is None:
            payload["reference_id"] = settings.reference_id
            options = {"json": payload}
        else:
            payload["references"] = [{"audio": reference[0], "text": reference[1]}]
            headers["Content-Type"] = "application/msgpack"
            options = {"data": msgpack.packb(payload, use_bin_type=True)}
        try:
            with requests.post(
                "https://api.fish.audio/v1/tts",
                headers=headers, **options,
                timeout=(min(10, remaining), remaining), allow_redirects=False, stream=True,
            ) as response:
                code = response.status_code
                if code in (401, 403):
                    raise FishError("fishAuth", 502)
                if code == 402:
                    raise FishError("fishCredit", 502)
                if code in (400, 404, 422):
                    raise FishError("fishVoice", 400)
                if code == 429:
                    raise FishError("fishBusy", 429)
                media = response.headers.get("content-type", "").partition(";")[0].strip().lower()
                if code != 200 or media not in {"audio/pcm", "audio/x-pcm", "application/octet-stream"}:
                    raise FishError("fishUnavailable", 502)
                for chunk in response.iter_content(32 * 1024):
                    if time.monotonic() >= deadline:
                        raise FishError("fishUnavailable", 504)
                    if len(pcm) + len(chunk) > MAX_RESPONSE_BYTES:
                        raise FishError("fishPreviewTooLong", 413)
                    pcm.extend(chunk)
        except requests.RequestException as exc:
            raise FishError("fishUnavailable", 502) from exc
        if not pcm or len(pcm) % 2:
            raise FishError("fishUnavailable", 502)
        result = io.BytesIO()
        with wave.open(result, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(SAMPLE_RATE)
            wav.writeframes(pcm)
        return result.getvalue()

    def preview(self, key: str, request: PreviewRequest, prepare: Callable[[Callable[[str], bytes]], list[bytes]],
                reference: tuple[bytes, str] | None = None) -> str:
        """Publish an ID only after all bounded speech segments are available."""
        if request.settings.reference_id.startswith("local:") != (reference is not None):
            raise FishError("fishInvalidSettings", 400)
        if not self._generation.acquire(blocking=False):
            raise FishError("fishBusy", 429)
        try:
            deadline = time.monotonic() + self._timeout
            total = 0

            def synthesize(text):
                nonlocal total
                wav = self._synthesize(key, text, request.settings, deadline, reference)
                total += len(wav)
                if total > MAX_TAKE_BYTES:
                    raise FishError("fishPreviewTooLong", 413)
                return wav

            segments = tuple(prepare(synthesize))
            take = Take(request.text, request.settings, segments, sum(map(len, segments)))
            identifier = secrets.token_hex(16)
            with self._cache_lock:
                while (
                    len(self._takes) >= MAX_TAKES
                    or sum(prior.size for prior in self._takes.values()) + take.size > MAX_CACHE_BYTES
                ):
                    self._takes.popitem(last=False)
                self._takes[identifier] = take
            return identifier
        finally:
            self._generation.release()

    def take(self, preview_id: str, text: str | None = None) -> Take:
        """Resolve approved samples and optionally require the same script."""
        with self._cache_lock:
            take = self._takes.get(preview_id)
            if take is None:
                raise FishError("fishPreviewMissing", 404)
            if text is not None and take.text != text:
                raise FishError("fishPreviewStale", 409)
            self._takes.move_to_end(preview_id)
            return take

    def _schema(self, database):
        version = database.execute("PRAGMA user_version").fetchone()[0]
        if version == 0:
            database.execute("CREATE TABLE IF NOT EXISTS preset (name TEXT PRIMARY KEY, settings TEXT NOT NULL)")
            database.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
        elif version != SCHEMA_VERSION:
            raise FishError("fishPresetsUnavailable", 503)

    def _list(self, database):
        return [
            {"name": name, "settings": FishSettings.model_validate_json(value).model_dump(by_alias=True)}
            for name, value in database.execute("SELECT name, settings FROM preset ORDER BY name COLLATE NOCASE, name")
        ]

    def presets(self):
        """Load named presets from the current local store."""
        try:
            with closing(sqlite3.connect(self._preset_path)) as database, database:
                self._schema(database)
                return self._list(database)
        except (sqlite3.Error, ValidationError) as exc:
            raise FishError("fishPresetsUnavailable", 503) from exc

    def save(self, name: str, preview_id: str):
        """Upsert the preview's settings by name and return the stored list after commit."""
        settings = self.take(preview_id).settings.model_dump_json(by_alias=True)
        try:
            with closing(sqlite3.connect(self._preset_path)) as database, database:
                self._schema(database)
                database.execute(
                    "INSERT INTO preset (name, settings) VALUES (?, ?) "
                    "ON CONFLICT (name) DO UPDATE SET settings = excluded.settings",
                    (name, settings),
                )
                return self._list(database)
        except (sqlite3.Error, ValidationError) as exc:
            raise FishError("fishPresetSaveUnknown", 503) from exc
