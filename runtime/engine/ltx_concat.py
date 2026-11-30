"""Join LTX clips on the sample clock of their original Qwen speech."""

from __future__ import annotations

import io
import math
import subprocess
import tempfile
import wave
from collections.abc import Sequence
from contextlib import ExitStack, suppress
from pathlib import Path
from typing import BinaryIO

from local_ltx import FPS, LocalLTXError


def _write_speech(speech: Sequence[bytes], destination: Path | BinaryIO) -> tuple[int, list[int]]:
    """Write one PCM stream and allocate frames against cumulative sample counts."""
    writer = None
    samples = previous_boundary = 0
    frame_counts = []
    with ExitStack() as stack:
        for index, segment in enumerate(speech, 1):
            try:
                with wave.open(io.BytesIO(segment), "rb") as reader:
                    channels, sample_width, rate, count, compression, _ = reader.getparams()
                    pcm = reader.readframes(count)
            except (EOFError, wave.Error) as exc:
                raise LocalLTXError(f"第 {index} 段语音不是可读取的 PCM WAV。") from exc
            if rate <= 0 or sample_width not in (1, 2, 3, 4):
                raise LocalLTXError(f"第 {index} 段语音的采样格式无效。")
            if not count or len(pcm) != count * channels * sample_width:
                raise LocalLTXError(f"第 {index} 段语音为空或音频数据不完整。")

            current_format = (channels, sample_width, rate, compression)
            if writer is None:
                format_key = current_format
                target = str(destination) if isinstance(destination, Path) else destination
                writer = stack.enter_context(wave.open(target, "wb"))
                writer.setnchannels(channels)
                writer.setsampwidth(sample_width)
                writer.setframerate(rate)
            elif current_format != format_key:
                raise LocalLTXError(f"第 {index} 段的语音格式与前面各段不一致。")

            writer.writeframesraw(pcm)
            samples += count
            boundary = (samples * FPS + rate - 1) // rate
            frame_counts.append(boundary - previous_boundary)
            previous_boundary = boundary
    return rate, frame_counts


def join_ltx_speech(speech: Sequence[bytes]) -> bytes:
    output = io.BytesIO()
    _write_speech(speech, output)
    return output.getvalue()


def _append_clip(source: Path, destination: BinaryIO, frames: int, header: bytes, index: int) -> bytes:
    """Stream one clip in display order with its original frame boundaries."""
    with tempfile.TemporaryFile() as log, subprocess.Popen([
        "ffmpeg", "-nostdin", "-v", "error", "-threads", "2", "-i", str(source),
        "-map", "0:v:0", "-frames:v", str(frames), "-pix_fmt", "yuv420p",
        "-fps_mode", "passthrough", "-f", "yuv4mpegpipe", "pipe:1",
    ], stdout=subprocess.PIPE, stderr=log) as decoder:
        decoded = decoder.stdout
        try:
            clip_header = decoded.readline(4096)
            fields = {item[:1]: item[1:] for item in clip_header.split()[1:]}
            if not clip_header.startswith(b"YUV4MPEG2 ") or fields.get(b"F") != f"{FPS}:1".encode():
                raise LocalLTXError(f"第 {index} 段没有可合成的 {FPS} fps 画面。")
            if header and clip_header != header:
                raise LocalLTXError(f"第 {index} 段的画面格式与前面各段不一致。")
            if not header:
                header = clip_header
                destination.write(header)

            size = int(fields[b"W"]) * int(fields[b"H"]) * 3 // 2
            last_frame = b""
            count = 0
            for _ in range(frames):
                marker = decoded.readline(4096)
                if not marker:
                    break
                frame = decoded.read(size)
                if marker != b"FRAME\n" or len(frame) != size:
                    raise LocalLTXError(f"第 {index} 段含有不完整的画面。")
                destination.write(marker)
                destination.write(frame)
                last_frame = frame
                count += 1

            if decoder.wait(timeout=30):
                log.seek(0)
                raise LocalLTXError(f"第 {index} 段画面解码失败。") from subprocess.CalledProcessError(
                    decoder.returncode, "ffmpeg", stderr=log.read().decode(errors="replace")
                )
            if count != frames:
                # A trimmed clip can end a frame early. A larger gap means the render is incomplete.
                if count != frames - 1 or not last_frame:
                    raise LocalLTXError(f"第 {index} 段生成的画面未覆盖语音。")
                destination.write(b"FRAME\n")
                destination.write(last_frame)
        except BaseException:
            if decoder.poll() is None:
                decoder.kill()
            raise
    return header


def join_ltx_segments(clips: Sequence[bytes], speech: Sequence[bytes]) -> bytes:
    """Join all pictures and encode the original PCM once, with no per-clip AAC padding."""
    if not clips or len(clips) != len(speech):
        raise LocalLTXError("待合成的画面与语音段数不一致。")

    try:
        with tempfile.TemporaryDirectory(prefix="local-ltx-join-") as directory:
            base = Path(directory)
            audio, source, output = base / "speech.wav", base / "clip.mp4", base / "final.mp4"
            rate, frame_counts = _write_speech(speech, audio)
            with tempfile.TemporaryFile() as log, subprocess.Popen([
                "ffmpeg", "-nostdin", "-v", "error", "-f", "yuv4mpegpipe", "-i", "pipe:0",
                "-i", str(audio), "-map", "0:v:0", "-map", "1:a:0",
                "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ar", str(rate),
                "-movie_timescale", str(math.lcm(rate, FPS)), "-movflags", "+faststart", str(output),
            ], stdin=subprocess.PIPE, stderr=log) as encoder:
                header = b""
                try:
                    for index, (clip, frames) in enumerate(zip(clips, frame_counts), 1):
                        if frames:
                            source.write_bytes(clip)
                            header = _append_clip(source, encoder.stdin, frames, header, index)
                    encoder.stdin.close()
                    if encoder.wait(timeout=120):
                        log.seek(0)
                        raise LocalLTXError("视频片段合成失败。") from subprocess.CalledProcessError(
                            encoder.returncode, "ffmpeg", stderr=log.read().decode(errors="replace")
                        )
                except BaseException:
                    if encoder.poll() is None:
                        encoder.kill()
                    with suppress(BrokenPipeError):
                        encoder.stdin.close()
                    raise
            return output.read_bytes()
    except (OSError, subprocess.SubprocessError) as exc:
        raise LocalLTXError("无法合成 LTX 视频片段，请检查本机 FFmpeg 后重试。") from exc
