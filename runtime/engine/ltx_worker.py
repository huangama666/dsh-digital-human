"""Short-lived MLX worker for the local LTX-2.5 portrait generator."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import mlx.core as mx


def encode_prompt(job: Path, models: Path, prompt: str) -> None:
    from ltx_pipelines_mlx.utils.blocks import PromptEncoder

    encoder = PromptEncoder(str(models / "ltx-2.5-mlx-q4"), str(models / "gemma4-12b-ltx25-q4"))
    video, audio = encoder(prompt)
    mx.eval(video, audio)
    mx.save_safetensors(str(job / "prompt.safetensors"), {"video": video, "audio": audio})


def generate(job: Path, models: Path, settings: dict) -> None:
    from ltx_pipelines_mlx.a2vid_distilled import A2VidDistilledPipeline

    embeddings = mx.load(str(job / "prompt.safetensors"))

    def report(fraction: float, message: str) -> None:
        temporary = job / "progress.tmp"
        temporary.write_text(json.dumps([fraction, message]))
        temporary.replace(job / "progress.json")

    class ConditionedPipeline(A2VidDistilledPipeline):
        def _load_text_encoder(self):
            # The split Gemma pack was encoded with Phosphene's own runtime.
            return None

        def _encode_text(self, _prompt):
            return embeddings["video"], embeddings["audio"]

        def _run_denoise_loop(self, *, ancestral, audio_state, on_step, sigmas, **kwargs):
            if not audio_state.frozen or mx.any(audio_state.denoise_mask).item():
                raise RuntimeError("LTX must preserve the audio condition in both stages")
            base, span, message = (
                (0.18, 0.35, "LTX-2.5 正在生成动作和嘴型")
                if len(sigmas) == 9 else (0.53, 0.35, "LTX-2.5 正在细化画面")
            )
            report(base, message)
            completed = 0

            def step(*args, **step_kwargs):
                nonlocal completed
                completed += 1
                report(base + span * min(1, completed / (len(sigmas) - 1)), message)
                if on_step:
                    on_step(*args, **step_kwargs)

            return super()._run_denoise_loop(
                ancestral=False, audio_state=audio_state, on_step=step, sigmas=sigmas, **kwargs,
            )

        def _load_decoders(self):
            report(0.9, "LTX-2.5 正在解码视频")
            return super()._load_decoders()

    pipeline = ConditionedPipeline(model_dir=str(models / "ltx-2.5-mlx-q4"), low_memory=True)
    pipeline.generate_and_save(
        prompt=settings["prompt"],
        output_path=str(job / "render.mp4"),
        audio_path=job / "driver.wav",
        width=settings["width"],
        height=settings["height"],
        num_frames=settings["frames"],
        frame_rate=settings["fps"],
        image=str(job / "portrait.png"),
        seed=42,
        stage1_steps=8,
        stage2_steps=3,
    )


def main() -> None:
    mode, directory = sys.argv[1:]
    job = Path(directory)
    settings = json.loads((job / "settings.json").read_text())
    models = Path(settings["models"])
    mx.set_cache_limit(4 * 1024**3)
    if mode == "encode":
        encode_prompt(job, models, settings["prompt"])
    elif mode == "render":
        generate(job, models, settings)
    else:
        raise ValueError(f"Unknown worker mode {mode}")


if __name__ == "__main__":
    main()
