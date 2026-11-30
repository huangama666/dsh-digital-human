"""Thread-safe in-memory state for long-running local generation jobs."""

from __future__ import annotations

import copy
import threading
import uuid
from typing import Any


class JobStore:
    def __init__(self) -> None:
        self._jobs: dict[str, dict[str, Any]] = {}
        self._lock = threading.RLock()

    def create(self) -> str:
        job_id = uuid.uuid4().hex
        with self._lock:
            self._jobs[job_id] = {
                "id": job_id,
                "status": "queued",
                "progress": 0,
                "stage": "queued",
                "message": "等待开始",
                "result": None,
                "error": None,
            }
        return job_id

    def update(self, job_id: str, *, progress: int, stage: str, message: str) -> None:
        progress = max(0, min(99, int(progress)))
        with self._lock:
            job = self._jobs[job_id]
            if job["status"] in {"complete", "failed"} or progress < job["progress"]:
                return
            job.update(
                status="running",
                progress=progress,
                stage=stage,
                message=message,
            )

    def complete(self, job_id: str, result: dict[str, Any]) -> None:
        with self._lock:
            self._jobs[job_id].update(
                status="complete",
                progress=100,
                stage="complete",
                message="视频生成完成",
                result=result,
                error=None,
            )

    def fail(self, job_id: str, error: str) -> None:
        with self._lock:
            self._jobs[job_id].update(
                status="failed",
                stage="failed",
                message="生成失败",
                error=error,
            )

    def get(self, job_id: str) -> dict[str, Any]:
        with self._lock:
            return copy.deepcopy(self._jobs[job_id])
