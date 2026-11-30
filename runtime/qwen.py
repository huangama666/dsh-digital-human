"""Mount the migrated Qwen voice application under a private URL prefix."""

import fcntl
import base64
import os
import sys
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, HTTPException, Path as PathParameter, Response
from pydantic import BaseModel, Field

from serve import serve

qwen_root = Path(os.environ["DSH_AVATAR_QWEN"])
sys.path.insert(0, str(qwen_root))
from server import VOICE_ROOT, create_app
from voice_catalog import ManagedVoiceStore


class VoiceRename(BaseModel):
    name: str = Field(max_length=80)


def mount_qwen():
    catalog = ManagedVoiceStore(VOICE_ROOT)
    qwen_app = create_app(store=catalog)

    @qwen_app.patch("/api/voices/{voice_id}", status_code=204)
    def rename(voice_id: Annotated[str, PathParameter(pattern=r"^[a-f0-9]{12}$")], payload: VoiceRename):
        name = payload.name.strip()
        if not name:
            raise HTTPException(422)
        if not catalog.rename(voice_id, name):
            raise HTTPException(404)
        return Response(status_code=204)

    @qwen_app.get("/api/voices/{voice_id}/reference")
    def reference(voice_id: Annotated[str, PathParameter(pattern=r"^[a-f0-9]{12}$")]):
        result = catalog.reference(voice_id)
        if result is None:
            raise HTTPException(404)
        audio, transcript = result
        return {"audio": base64.b64encode(audio).decode("ascii"), "text": transcript}

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.mount("/" + os.environ["DSH_AVATAR_TTS_KEY"], qwen_app)
    return app


with (qwen_root.parent / ".activation.lock").open("a") as lock:
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError as exc:
        raise SystemExit("This digital-human runtime is already active in another Harness process.") from exc
    serve(mount_qwen())
