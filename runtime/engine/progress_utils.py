"""Progress helpers shared by the generation pipeline."""

from __future__ import annotations


def scale_progress(start: int, end: int, fraction: float) -> int:
    fraction = max(0.0, min(1.0, float(fraction)))
    return round(start + (end - start) * fraction)
