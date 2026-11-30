"""Manage owned Fish Audio voices and normalize recordings for upload."""

import json
import re
import subprocess
import tempfile
import wave
from pathlib import Path

import requests

from fish_audio import FishError, SAMPLE_RATE

MAX_AUDIO_BYTES = 20 * 1024 * 1024
PAGE_SIZE = 100
MAX_PAGES = 10
MAX_JSON_BYTES = 4 * 1024 * 1024
AUDIO_DEMUXERS = "wav,mp3,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,ogg,flac,caf"


def _request(key, method, path, timeout, failure, *, read_json=True, **options):
    try:
        with requests.request(
            method, "https://api.fish.audio" + path, headers={"Authorization": f"Bearer {key}"},
            allow_redirects=False, stream=True, timeout=(min(10, timeout), timeout), **options,
        ) as response:
            status = response.status_code
            if status == 401:
                raise FishError("fishAuth", 502)
            if status == 403:
                raise FishError("fishClonePermission", 403)
            if status == 402:
                raise FishError("fishCredit", 502)
            if status == 429:
                raise FishError("fishBusy", 429)
            if status == 404 and method in ("PATCH", "DELETE"):
                raise FishError("voiceMissing", 404)
            if status in (400, 415, 422) and method == "POST":
                raise FishError("invalidVoiceAudio", 400)
            if not 200 <= status < 300:
                raise FishError(failure, 502)
            if not read_json:
                return None
            data = bytearray()
            for chunk in response.iter_content(32 * 1024):
                if len(data) + len(chunk) > MAX_JSON_BYTES:
                    raise FishError(failure, 502)
                data.extend(chunk)
            return json.loads(data)
    except (requests.RequestException, ValueError) as exc:
        raise FishError(failure, 502) from exc


def _voice(model, failure):
    if not isinstance(model, dict):
        raise FishError(failure, 502)
    voice_id, title = model.get("_id"), model.get("title")
    if not isinstance(voice_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", voice_id) or not isinstance(title, str):
        raise FishError(failure, 502)
    stage = model.get("state")
    return {"id": voice_id, "label": title, "kind": "fishClone",
            "state": stage if stage in ("trained", "failed") else "processing"}


def list_voices(key: str, timeout: float):
    """Return owned TTS voices from the active Fish Audio workspace."""
    result = {}
    failure = "fishVoiceLibraryFailed"
    for page in range(1, MAX_PAGES + 1):
        models = _request(key, "GET", "/model", timeout, failure, params={
            "self": "true", "page_size": PAGE_SIZE, "page_number": page, "sort_by": "created_at",
        })
        if not isinstance(models, dict) or not isinstance(models.get("items"), list):
            raise FishError(failure, 502)
        for model in models["items"]:
            if isinstance(model, dict) and model.get("type") == "tts":
                voice = _voice(model, failure)
                result[voice["id"]] = voice
        total = models.get("total")
        has_more = models.get("has_more")
        if not models["items"] or has_more is False or (has_more is not True and isinstance(total, int) and page * PAGE_SIZE >= total):
            return list(result.values())
    raise FishError(failure, 502)


def _wav(audio, destination, timeout):
    """Decode a seekable sample using only the supported audio demuxers."""
    try:
        source = destination.with_name("upload")
        source.write_bytes(audio)
        subprocess.run(
            ["ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-format_whitelist", AUDIO_DEMUXERS, "-i", str(source),
             "-map", "0:a:0", "-ac", "1", "-ar", str(SAMPLE_RATE), "-c:a", "pcm_s16le",
             "-fs", str(MAX_AUDIO_BYTES + 1), str(destination)],
            capture_output=True, check=True, timeout=timeout,
        )
        if destination.stat().st_size > MAX_AUDIO_BYTES:
            raise FishError("voiceAudioTooLarge", 413)
        with wave.open(str(destination), "rb") as reference:
            if not reference.getnframes():
                raise FishError("invalidVoiceAudio", 400)
    except (OSError, EOFError, subprocess.SubprocessError, wave.Error) as exc:
        raise FishError("invalidVoiceAudio", 400) from exc


def create_voice(key: str, name: str, transcript: str, audio: bytes, timeout: float):
    """Create a private quick clone from one recording and its spoken text."""
    if not audio:
        raise FishError("invalidVoiceAudio", 400)
    if len(audio) > MAX_AUDIO_BYTES:
        raise FishError("voiceAudioTooLarge", 413)
    with tempfile.TemporaryDirectory(prefix="dsh-fish-voice-") as directory:
        sample = Path(directory) / "reference.wav"
        _wav(audio, sample, timeout)
        with sample.open("rb") as recording:
            model = _request(key, "POST", "/model", timeout, "voiceSaveUnknown", data={
                "type": "tts", "title": name, "texts": transcript, "train_mode": "fast",
                "visibility": "private", "generate_sample": "false",
            }, files={"voices": ("reference.wav", recording, "audio/wav")})
    if not isinstance(model, dict) or model.get("visibility") != "private":
        raise FishError("voiceSaveUnknown", 502)
    return _voice(model, "voiceSaveUnknown")

def prepare_reference_audio(audio: bytes, timeout: float) -> bytes:
    """Prepare one local recording as bounded mono PCM WAV for inline cloning."""
    if not audio or len(audio) > MAX_AUDIO_BYTES:
        raise FishError("invalidVoiceAudio", 400)
    with tempfile.TemporaryDirectory(prefix="dsh-fish-reference-") as directory:
        output = Path(directory) / "reference.wav"
        _wav(audio, output, timeout)
        return output.read_bytes()


def edit_voice(key: str, voice_id: str, kind: str, name: str, timeout: float):
    """Acknowledge a cloud rename or removal after the API returns success."""
    path = "/model/" + voice_id
    if kind == "rename":
        _request(key, "PATCH", path, timeout, "voiceChangeUnknown", json={"title": name}, read_json=False)
    else:
        _request(key, "DELETE", path, timeout, "voiceChangeUnknown", read_json=False)
