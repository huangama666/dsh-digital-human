"""Persist completed local avatar videos with safe, readable filenames."""

from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path


def save_video_output(
    video_bytes: bytes,
    avatar_key: str,
    output_dir: Path,
    *,
    timestamp: datetime | None = None,
) -> Path:
    output_dir.mkdir(parents=True, exist_ok=True)
    safe_key = re.sub(r"[^\w-]+", "-", avatar_key, flags=re.UNICODE).strip("-_")
    safe_key = safe_key[:48] or "avatar"
    stamp = (timestamp or datetime.now()).strftime("%Y%m%d_%H%M%S")
    path = output_dir / f"数字人_{stamp}_{safe_key}.mp4"
    suffix = 2
    while path.exists():
        path = output_dir / f"数字人_{stamp}_{safe_key}-{suffix}.mp4"
        suffix += 1
    path.write_bytes(video_bytes)
    return path
