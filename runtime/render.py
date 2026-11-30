"""LTX-2.5 full-frame renderer for one Harness plugin activation."""

import base64
import json
import logging
import os
import secrets
import sys
import tempfile
import threading
from pathlib import Path
from typing import Annotated, Literal

import requests
from fastapi import Depends, FastAPI, Form, Header, HTTPException, Path as PathParameter, Request, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, model_validator

from fish_audio import FishAudio, FishError, PreviewId, PreviewRequest, SavePresetRequest
from fish_voices import MAX_AUDIO_BYTES, create_voice as create_fish_voice, edit_voice as edit_fish_voice, list_voices as list_fish_voices, prepare_reference_audio
from serve import serve

sys.path.insert(0, os.environ["DSH_AVATAR_ENGINE"])
from job_store import JobStore
from local_ltx import MAX_SECONDS, last_reference_frame, prepare_reference
from portrait_render import PortraitRenderer, reference_canvas, trim_speech_tail
from local_tts import LocalTTSLengthError, QwenTTSClient
from ltx_concat import join_ltx_segments, join_ltx_speech
from ltx_speech import _estimated_segments, synthesize_ltx_segments
from output_utils import save_video_output
from progress_utils import scale_progress

token = os.environ["DSH_AVATAR_RENDER_TOKEN"]
output_dir = Path(os.environ["DSH_AVATAR_OUTPUT"])
tts = QwenTTSClient()
ltx = PortraitRenderer()
store = JobStore()
admission_lock = threading.Lock()
fish_timeout = float(os.environ["DSH_AVATAR_FISH_TIMEOUT"])
fish = FishAudio(Path(os.environ["DSH_AVATAR_FISH_PRESETS"]), fish_timeout)


def admit(x_avatar_token: str = Header(default="")):
    if not secrets.compare_digest(x_avatar_token, token):
        raise HTTPException(403)


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, dependencies=[Depends(admit)])


@app.exception_handler(FishError)
async def fish_error(_request: Request, error: FishError):
    return Response(status_code=error.status, headers={"x-avatar-fish-error": error.code})


def require_fish_key(x_avatar_fish_key: str = Header(default="")):
    if not x_avatar_fish_key:
        raise FishError("fishNotConfigured", 409)
    return x_avatar_fish_key


class RenderRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    video_b64: str
    voice_id: str | None = None
    preview_id: PreviewId | None = None
    voice_profile: str | None = None
    reference_text: str | None = None
    language: str = "Chinese"
    expression: Literal["natural", "expressive"] = "natural"
    engine: Literal["ltx_direct"]

    @model_validator(mode="after")
    def select_audio(self):
        if self.preview_id is not None:
            if self.voice_id is not None or self.voice_profile is not None or self.reference_text is not None:
                raise ValueError("Select a single speech source.")
        elif not self.voice_id:
            raise ValueError("Select a voice or a completed preview.")
        return self


active_request: RenderRequest | None = None


def generate(job_id, req, progress, speech):
    try:
        progress(5, "avatar", "")
        portrait, _, _ = prepare_reference(base64.b64decode(req.video_b64, validate=True), detailed=True)
        width, height = reference_canvas(portrait, max_edge=int(os.environ["DSH_AVATAR_RENDER_MAX_EDGE"]),
                                        max_pixels=int(os.environ["DSH_AVATAR_RENDER_MAX_PIXELS"]))
        progress(36, "voice", "")
        if speech is None:
            speech = synthesize_ltx_segments(
                req.text,
                lambda text: tts.synthesize(text=text, voice_id=req.voice_id, voice_profile=req.voice_profile,
                                            reference_text=req.reference_text, language=req.language),
                MAX_SECONDS,
                lambda fraction, message: progress(scale_progress(36, 44, fraction), "voice", message),
            )
        speech = (*speech[:-1], trim_speech_tail(speech[-1]))
        style = "expressive" if req.expression == "expressive" else "relaxed" if ltx.relaxed_jaw_available else "standard"
        clips = []
        for index, wav in enumerate(speech):
            if clips:
                portrait = last_reference_frame(clips[-1])

            def report(fraction, message):
                progress(scale_progress(45, 98, 0.96 * (index + fraction) / len(speech)), "lipsync", message)

            report(0, "")
            clips.append(ltx.render(portrait, width, height, wav, report, prompt_style=style))
        progress(99, "mux", "")
        video = clips[0] if len(clips) == 1 else join_ltx_segments(clips, speech)
        with tempfile.TemporaryDirectory(prefix=".render-", dir=output_dir) as staging:
            file = save_video_output(video, "harness-" + job_id, Path(staging))
            file.replace(output_dir / file.name)
        return {"output_name": file.name}
    except Exception:
        logging.getLogger("digital-human").exception("Local full-frame generation failed")
        raise

def run_job(job_id, request, speech):
    global active_request

    def progress(value, stage, message):
        store.update(job_id, progress=value, stage=stage, message=message)

    try:
        result = generate(job_id, request, progress, speech)
    except Exception as exc:
        with admission_lock:
            active_request = None
            store.fail(job_id, str(exc))
    else:
        with admission_lock:
            active_request = None
            store.complete(job_id, result)


@app.get("/health")
def health():
    return {"ltx_direct": ltx.relaxed_jaw_available or ltx.available,
            "ltx_expressive": ltx.is_available("expressive")}


@app.get("/voices")
def voices():
    return tts.voices()


@app.post("/fish/preview", status_code=201)
def preview_fish(request: PreviewRequest, key: str = Depends(require_fish_key)):
    reference = None
    if request.settings.reference_id.startswith("local:"):
        voice_id = request.settings.reference_id.removeprefix("local:")
        try:
            with requests.get(f"{tts.endpoint}/api/voices/{voice_id}/reference", timeout=30,
                              allow_redirects=False, stream=True) as response:
                if response.status_code == 404:
                    raise FishError("voiceMissing", 404)
                if response.status_code != 200:
                    raise FishError("unavailable", 503)
                payload = bytearray()
                for chunk in response.iter_content(32 * 1024):
                    if len(payload) + len(chunk) > MAX_AUDIO_BYTES * 4 // 3 + 32 * 1024:
                        raise FishError("voiceAudioTooLarge", 413)
                    payload.extend(chunk)
                data = json.loads(payload)
                if not isinstance(data, dict) or not isinstance(data.get("audio"), str) or not isinstance(data.get("text"), str):
                    raise FishError("invalidVoiceAudio", 400)
                reference = (prepare_reference_audio(base64.b64decode(data["audio"], validate=True), fish_timeout), data["text"])
        except (requests.RequestException, ValueError) as exc:
            raise FishError("invalidVoiceAudio", 400) from exc

    def prepare(synthesize):
        estimated_limit = MAX_SECONDS * min(1, request.settings.speed)
        return [
            segment
            for part in _estimated_segments(request.text, estimated_limit)
            for segment in synthesize_ltx_segments(part, synthesize, MAX_SECONDS, lambda _fraction, _message: None)
        ]

    try:
        return {"id": fish.preview(key, request, prepare, reference=reference)}
    except LocalTTSLengthError as exc:
        raise FishError("fishPreviewTooLong", 413) from exc


@app.get("/fish/preview/{preview_id}")
def listen_fish(preview_id: PreviewId):
    segments = fish.take(preview_id).segments
    wav = segments[0] if len(segments) == 1 else join_ltx_speech(segments)
    return Response(wav, media_type="audio/wav")


@app.get("/fish/presets")
def list_fish_presets():
    return fish.presets()


@app.post("/fish/presets")
def save_fish_preset(request: SavePresetRequest):
    return fish.save(request.name, request.preview_id)


@app.get("/fish/voices")
def owned_fish_voices(key: str = Depends(require_fish_key)):
    return list_fish_voices(key, fish_timeout)


@app.post("/fish/voices", status_code=201)
def clone_fish_voice(name: Annotated[str, Form(min_length=1, max_length=80)],
                     reference_text: Annotated[str, Form(min_length=1, max_length=4000)],
                     audio: UploadFile, key: str = Depends(require_fish_key)):
    return create_fish_voice(key, name, reference_text, audio.file.read(MAX_AUDIO_BYTES + 1), fish_timeout)


class FishVoiceEdit(BaseModel):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,128}$")
    kind: Literal["rename", "delete"]
    name: str = Field(max_length=80)


@app.post("/fish/edit-voice")
def change_fish_voice(request: FishVoiceEdit, key: str = Depends(require_fish_key)):
    if request.kind == "rename" and not request.name.strip():
        raise FishError("invalidVoiceName", 400)
    edit_fish_voice(key, request.id, request.kind, request.name, fish_timeout)
    return {"ok": True}


@app.post("/jobs", status_code=202)
def submit(req: RenderRequest):
    global active_request
    capabilities = health()
    if not capabilities["ltx_direct"] or (req.expression == "expressive" and not capabilities["ltx_expressive"]):
        raise HTTPException(503)
    with admission_lock:
        if active_request is not None:
            raise HTTPException(409)
        if req.voice_profile is not None and not any(
            profile.get("id") == req.voice_profile for profile in tts.voices().get("clones", [])
        ):
            raise HTTPException(404)
        speech = fish.take(req.preview_id, req.text).segments if req.preview_id is not None else None
        job_id = store.create()
        active_request = req
        try:
            threading.Thread(target=run_job, args=(job_id, req, speech), name=f"avatar-{job_id[:8]}", daemon=True).start()
        except Exception as exc:
            active_request = None
            store.fail(job_id, str(exc))
            raise
        return {"job_id": job_id}


@app.delete("/voices/{voice_id}", status_code=204)
def delete_voice(voice_id: Annotated[str, PathParameter(pattern=r"^[a-f0-9]{12}$")]):
    with admission_lock:
        if active_request is not None and active_request.voice_profile == voice_id:
            raise HTTPException(409)
        try:
            response = requests.delete(f"{tts.endpoint}/api/voices/{voice_id}", timeout=10)
        except requests.RequestException as exc:
            raise HTTPException(502) from exc
        if response.status_code == 404:
            raise HTTPException(404)
        if response.status_code != 204:
            raise HTTPException(502)
    return Response(status_code=204)


def job(job_id):
    try:
        return store.get(job_id)
    except KeyError as exc:
        file = next(output_dir.glob(f"数字人_*_harness-{job_id}.mp4"), None)
        if not file:
            raise HTTPException(404) from exc
        return {"status": "complete", "stage": "complete", "progress": 100, "result": {"output_name": file.name}}


@app.get("/jobs/{job_id}")
def status(job_id: Annotated[str, PathParameter(pattern=r"^[0-9a-f]{32}$")]):
    return job(job_id)


@app.get("/jobs/{job_id}/video")
def video(job_id: Annotated[str, PathParameter(pattern=r"^[0-9a-f]{32}$")]):
    state = job(job_id)
    if state["status"] != "complete":
        raise HTTPException(404)
    file = output_dir / state["result"]["output_name"]
    if not file.is_file():
        raise HTTPException(404)
    return FileResponse(file, media_type="video/mp4")


serve(app)
