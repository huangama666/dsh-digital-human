from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from tts_engine import CLONE_MODEL, CUSTOM_VOICE_MODEL, TTSEngine
from voice_store import MAX_AUDIO_BYTES, VoiceStore


HOST = "127.0.0.1"
PORT = 7860
MAX_GENERATION_ATTEMPTS = 3
PROJECT_ROOT = Path(__file__).resolve().parent
STATIC_ROOT = PROJECT_ROOT / "static"
VOICE_ROOT = PROJECT_ROOT / "data" / "voices"

SPEAKERS = [
    "Vivian",
    "Serena",
    "Uncle_Fu",
    "Dylan",
    "Eric",
    "Ryan",
    "Aiden",
    "Ono_Anna",
    "Sohee",
]
SPEAKER_DETAILS = {
    "Vivian": {"label": "Vivian", "description": "明亮、略带俏皮的年轻女声", "language": "Chinese"},
    "Serena": {"label": "Serena", "description": "温暖、柔和的年轻女声", "language": "Chinese"},
    "Uncle_Fu": {"label": "Uncle Fu", "description": "沉稳、低沉的男声", "language": "Chinese"},
    "Dylan": {"label": "Dylan", "description": "清晰自然的北京男声", "language": "Chinese"},
    "Eric": {"label": "Eric", "description": "略带沙哑、活泼的成都男声", "language": "Chinese"},
    "Ryan": {"label": "Ryan", "description": "节奏感强的男声", "language": "English"},
    "Aiden": {"label": "Aiden", "description": "阳光的美式男声", "language": "English"},
    "Ono_Anna": {"label": "Ono Anna", "description": "俏皮的日语女声", "language": "Japanese"},
    "Sohee": {"label": "Sohee", "description": "温暖的韩语女声", "language": "Korean"},
}
LANGUAGES = [
    "Auto",
    "Chinese",
    "English",
    "Japanese",
    "Korean",
    "German",
    "French",
    "Spanish",
    "Italian",
    "Portuguese",
    "Russian",
]


class TTSRequest(BaseModel):
    model: str = "qwen3-tts"
    input: str = Field(..., min_length=1)
    voice: str = "Vivian"
    response_format: str = "wav"
    speed: float = 1.0
    instructions: str | None = None
    language: str = "Chinese"
    voice_profile: str | None = None
    reference_text: str | None = None
    reference_audio: str | None = Field(default=None, exclude=True)
    seed: int = 42
    max_tokens: int = Field(default=4096, ge=64, le=4096)


def _error(message: str, param: str | None = None, status_code: int = 400) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={
            "error": {
                "message": message,
                "type": "invalid_request_error",
                "param": param,
            }
        },
    )


def _validate_request(request: TTSRequest, store: VoiceStore) -> dict[str, Any] | None:
    if request.model != "qwen3-tts":
        return {"message": "only model 'qwen3-tts' is supported", "param": "model"}
    if not request.input.strip():
        return {"message": "input must not be empty", "param": "input"}
    if len(request.input) > 4000:
        return {"message": "input exceeds the 4,000 character limit", "param": "input"}
    if request.response_format != "wav":
        return {"message": "only response_format='wav' is supported", "param": "response_format"}
    if not 0.25 <= request.speed <= 4.0:
        return {"message": "speed must be between 0.25 and 4.0", "param": "speed"}
    if request.language not in LANGUAGES:
        return {"message": "unsupported language", "param": "language"}
    if request.voice_profile:
        if not (request.reference_text or "").strip():
            return {"message": "reference_text is required for voice cloning", "param": "reference_text"}
        try:
            profile = store.get(request.voice_profile)
        except ValueError:
            profile = None
        if profile is None:
            return {"message": "voice profile was not found", "param": "voice_profile"}
        try:
            store.audio_path(request.voice_profile)
        except (FileNotFoundError, KeyError, ValueError):
            return {"message": "voice profile audio is missing", "param": "voice_profile"}
    elif request.voice not in SPEAKERS:
        return {"message": "unknown built-in voice", "param": "voice"}
    return None


def _request_with_profile(request: TTSRequest, store: VoiceStore) -> TTSRequest:
    if not request.voice_profile:
        return request
    profile = store.get(request.voice_profile)
    assert profile is not None
    return request.model_copy(
        update={
            "voice": request.voice_profile,
            "reference_audio": str(store.audio_path(request.voice_profile)),
            "reference_text": request.reference_text or profile["reference_text"],
        }
    )


def _config_payload() -> dict[str, Any]:
    return {
        "models": {"custom_voice": CUSTOM_VOICE_MODEL, "voice_clone": CLONE_MODEL},
        "speakers": SPEAKERS,
        "speaker_details": SPEAKER_DETAILS,
        "languages": LANGUAGES,
        "response_formats": ["wav"],
        "limits": {"max_text_chars": 4000, "min_speed": 0.25, "max_speed": 4.0, "max_audio_bytes": MAX_AUDIO_BYTES},
        "api": {
            "endpoint": f"http://{HOST}:{PORT}/v1/audio/speech",
            "standard_parameters": ["model", "input", "voice", "response_format", "speed"],
            "qwen_parameters": ["instructions", "language", "voice_profile", "reference_text", "seed"],
        },
    }


def create_app(engine: TTSEngine | None = None, store: VoiceStore | None = None) -> FastAPI:
    app = FastAPI(title="Qwen TTS Local Panel", version="0.1.0")
    app.state.engine = engine or TTSEngine()
    app.state.voice_store = store or VoiceStore(VOICE_ROOT)
    app.state.request_lock = threading.Lock()

    @app.get("/api/health")
    def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "host": HOST,
            "port": PORT,
            "device": "apple_silicon_mlx",
            "loaded_model": app.state.engine.loaded_model,
        }

    @app.get("/api/config")
    def config() -> dict[str, Any]:
        return _config_payload()

    @app.get("/v1/models")
    def models() -> dict[str, Any]:
        return {
            "object": "list",
            "data": [{"id": "qwen3-tts", "object": "model", "owned_by": "qwen"}],
        }

    @app.get("/api/voices")
    def voices() -> dict[str, Any]:
        return {"builtin": [SPEAKER_DETAILS[name] | {"id": name, "kind": "builtin"} for name in SPEAKERS], "clones": app.state.voice_store.list()}

    @app.post("/api/voices", status_code=201, response_model=None)
    async def create_voice(
        name: str = Form(...),
        reference_text: str = Form(...),
        audio: UploadFile = File(...),
    ) -> dict[str, Any] | JSONResponse:
        payload = await audio.read(MAX_AUDIO_BYTES + 1)
        if len(payload) > MAX_AUDIO_BYTES:
            return _error("audio exceeds 20MB limit", "audio")
        try:
            return app.state.voice_store.create(
                name=name,
                audio_name=audio.filename or "reference.wav",
                audio_bytes=payload,
                reference_text=reference_text,
            )
        except ValueError as exc:
            return _error(str(exc), "audio")

    @app.delete("/api/voices/{voice_id}", status_code=204)
    def delete_voice(voice_id: str) -> Response:
        try:
            deleted = app.state.voice_store.delete(voice_id)
        except ValueError:
            deleted = False
        if not deleted:
            raise HTTPException(status_code=404, detail="voice profile was not found")
        return Response(status_code=204)

    @app.post("/v1/audio/speech", response_model=None)
    def speech(request: TTSRequest) -> Response | JSONResponse:
        validation_error = _validate_request(request, app.state.voice_store)
        if validation_error:
            return _error(validation_error["message"], validation_error["param"])
        if not app.state.request_lock.acquire(blocking=False):
            return _error("another TTS request is already running", status_code=409)
        try:
            request = _request_with_profile(request, app.state.voice_store)
            base_seed = request.seed
            for attempt in range(1, MAX_GENERATION_ATTEMPTS + 1):
                attempt_request = request.model_copy(
                    update={"seed": base_seed + attempt - 1}
                )
                audio_bytes, model_kind = app.state.engine.generate(attempt_request)
                if not getattr(
                    app.state.engine,
                    "last_generation_hit_token_limit",
                    False,
                ):
                    break
            else:
                return _error(
                    "TTS generation failed to reach end-of-speech after "
                    f"{MAX_GENERATION_ATTEMPTS} attempts",
                    status_code=502,
                )
        except Exception as exc:
            return _error(f"TTS generation failed: {exc}", status_code=500)
        finally:
            app.state.request_lock.release()
        token_counts = getattr(app.state.engine, "last_generation_token_counts", ())
        headers = {
            "X-TTS-Model": model_kind,
            "X-Sample-Rate": "24000",
            "X-TTS-Stop-Reason": "eos",
            "X-TTS-Max-Tokens": str(request.max_tokens),
            "X-TTS-Attempts": str(attempt),
            "X-TTS-Seed": str(attempt_request.seed),
        }
        if token_counts:
            headers["X-TTS-Token-Count"] = ",".join(
                str(count) for count in token_counts
            )
        return Response(
            content=audio_bytes,
            media_type="audio/wav",
            headers=headers,
        )

    if STATIC_ROOT.is_dir():
        app.mount("/static", StaticFiles(directory=STATIC_ROOT), name="static")

        @app.get("/")
        def index() -> FileResponse:
            return FileResponse(STATIC_ROOT / "index.html")

    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=HOST, port=PORT, log_level="info")
