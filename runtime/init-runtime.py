"""Initialize the current user's Apple Silicon runtime from code and public model releases."""

import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ENGINE = ("job_store", "local_ltx", "local_tts", "ltx_concat", "ltx_speech", "ltx_worker", "output_utils", "progress_utils")
VOICE = ("server", "tts_engine", "voice_store")
RENDER = ("https://github.com/dgrauet/ltx-2-mlx.git", "747b30ef10e92a011e85b2aa0f6c4ee86ced5218")
ENCODER = ("https://github.com/mrbizarro/ltx-2-mlx.git", "bf419b6f76e7753993eb7c3df3b15e1451310409")
VIDEO_MODELS = {
    "Mrbizarro/ltx-2.5-mlx-q4": "7a04a46f15dd3849829d89525428db0b7c400637",
    "Mrbizarro/gemma4-12b-ltx25-q4": "a186d38b1eaf3eabb9ea2a22b190c36729157027",
}
VOICE_MODELS = {
    "mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit": "049ef77fe8816b536193c0c25f9a214d17921282",
    "mlx-community/Qwen3-TTS-12Hz-0.6B-Base-8bit": "50f45ef0047cde7e84c2ef04326acb8ada2436a7",
}
INIT = ".dsh-runtime-init-v1"
READY = ".dsh-runtime-ready-v1"


def run(*args, **opts):
    return subprocess.run([str(arg) for arg in args], check=True, **opts)


def fetch_source(destination, release):
    url, commit = release
    if not destination.exists():
        with tempfile.TemporaryDirectory(dir=destination.parent) as temp:
            tree = Path(temp) / "tree"
            run("git", "init", "-q", tree)
            run("git", "-C", tree, "fetch", "-q", "--depth=1", url, commit)
            run("git", "-C", tree, "checkout", "-q", "--detach", "FETCH_HEAD")
            tree.rename(destination)
    actual = run("git", "-C", destination, "rev-parse", "HEAD", capture_output=True, text=True).stdout.strip()
    if actual != commit:
        raise SystemExit(f"Unexpected engine revision at {destination}. Use a fresh runtime directory.")


def install_python(folder, interpreter, packages):
    executable = folder / "bin/python"
    if not executable.is_file():
        run(interpreter, "-m", "venv", folder)
    run(executable, "-m", "pip", "install", "--disable-pip-version-check", *packages)
    return executable


def download_models(root):
    from huggingface_hub import snapshot_download

    hub = root / "huggingface/hub"
    models = root / "hey-gen/musetalk-mac/.runtime/ltx-mlx/models"
    for repo, revision in VIDEO_MODELS.items():
        snapshot_download(repo_id=repo, revision=revision, local_dir=models / repo.split("/")[1], max_workers=3)
    for repo, revision in VOICE_MODELS.items():
        snap = Path(snapshot_download(repo_id=repo, revision=revision, cache_dir=hub, max_workers=3))
        # MLX-Audio opens the published model name offline. Pin its local main ref to this release.
        refs = snap.parent.parent / "refs"
        refs.mkdir(exist_ok=True)
        (refs / "main").write_text(revision)


def prepare(root):
    os.umask(0o077)
    for binary in ("python3.11", "python3.12", "git", "ffmpeg", "ffprobe"):
        if not shutil.which(binary):
            raise SystemExit(f"Missing {binary}. Install Git, FFmpeg (with ffprobe), Python 3.11 and Python 3.12, then retry.")
    root.mkdir(parents=True, exist_ok=True)
    # Only an empty directory or a previous run of this initializer may be modified.
    # Lock the directory inode so probing an existing installation never creates a file in it.
    lock = os.open(root, os.O_RDONLY)
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit("Another initializer is running in this directory.")
        marker = root / INIT
        if not marker.exists() and any(root.iterdir()):
            raise SystemExit("This directory contains an existing runtime or personal files. Select a new, empty directory.")
        if (root / READY).is_file():
            print(f"Already initialized: {root}")
            return
        marker.touch(exist_ok=True)
        engine = root / "hey-gen/musetalk-mac"
        voice = root / "qwen-tts"
        ltx = engine / ".runtime/ltx-mlx"
        ltx.mkdir(parents=True, exist_ok=True)
        voice.mkdir(exist_ok=True)
        for directory, target, files in (("engine", engine, ENGINE), ("voice", voice, VOICE)):
            for name in files:
                shutil.copyfile(HERE / directory / (name + ".py"), target / (name + ".py"))
        fetch_source(ltx / "render-source", RENDER)
        fetch_source(ltx / "encode-source", ENCODER)
        packages = ltx / "packages"
        if not packages.is_symlink():
            packages.symlink_to("render-source/packages", target_is_directory=True)

        host = install_python(engine / ".venv", "python3.11", [
            "fastapi", "uvicorn", "python-multipart", "requests", "pydantic>=2,<3", "soundfile", "scipy", "msgpack",
        ])
        voice_py = install_python(voice / ".venv", "python3.12", [
            "mlx-audio==0.5.0", "mlx==0.32.2", "fastapi", "uvicorn", "python-multipart", "soundfile", "pydantic>=2,<3",
        ])
        helper = install_python(ltx / "python", "python3.11", [
            "mlx==0.31.1", "mlx-lm==0.31.1", "mlx-arsenal==0.11.1", "transformers==5.12.1",
            "numpy", "pillow", "tqdm", "safetensors", "einops", "sentencepiece", "huggingface-hub",
        ])
        print("Downloading public LTX, Gemma and Qwen weights to your own runtime.", flush=True)
        run(helper, HERE / "init-runtime.py", "--download-models", root)
        # The split Gemma pack has a different loader from the render pipeline. Use its pinned source to encode.
        prompt_code = "import json,local_ltx; print(json.dumps(list(local_ltx._PROMPT_CACHE.values())))"
        prompts = json.loads(run(host, "-c", prompt_code, cwd=engine, text=True, capture_output=True).stdout)
        package_dirs = ("ltx-core-mlx", "ltx-pipelines-mlx")
        encode_env = dict(os.environ, PYTHONPATH=os.pathsep.join(str(ltx / "encode-source/packages" / p / "src") for p in package_dirs))
        for prompt, filename in prompts:
            digest = hashlib.sha256(prompt.encode()).hexdigest()
            target = ltx / filename
            checksum = target.with_suffix(".sha256")
            if target.is_file() and checksum.is_file() and checksum.read_text().strip() == digest:
                continue
            with tempfile.TemporaryDirectory(dir=ltx) as temp:
                job = Path(temp)
                (job / "settings.json").write_text(json.dumps({"prompt": prompt, "models": str(ltx / "models")}))
                run(helper, engine / "ltx_worker.py", "encode", job, env=encode_env)
                (job / "prompt.safetensors").replace(target)
                checksum.write_text(digest)

        render_env = dict(os.environ, PYTHONPATH=os.pathsep.join(str(packages / p / "src") for p in package_dirs))
        run(helper, "-c", "from ltx_pipelines_mlx.a2vid_distilled import A2VidDistilledPipeline", env=render_env)
        run(voice_py, "-c", "from mlx_audio.tts.utils import load_model; import voice_store", cwd=voice)
        run(host, "-c", "from local_ltx import ConditionedLTX; assert ConditionedLTX().available", cwd=engine)
        (root / READY).touch()
        print(f"Runtime ready: {root}. Re-enable the Digital Human plugin in Harness.")
    finally:
        os.close(lock)


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "--download-models":
        download_models(Path(sys.argv[2]))
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True, help="Your local digital-human runtime directory")
    parser.add_argument("--plan", action="store_true", help="Show downloads and local paths without writing any files")
    args = parser.parse_args()
    root = args.root.expanduser().resolve()
    if args.plan:
        print(f"Runtime: {root}\nPython 3.11 + 3.12, Git, FFmpeg and Apple Silicon macOS")
        for project, revision in (RENDER, ENCODER, *VIDEO_MODELS.items(), *VOICE_MODELS.items()):
            print(f"{project} @ {revision}")
        return
    if sys.platform != "darwin" or platform.machine() != "arm64":
        parser.error("This runtime requires Apple Silicon macOS.")
    prepare(root)


if __name__ == "__main__":
    main()
