"""Illustrate a generated storyboard using a local Diffusers pipeline."""

import json
import os
import sys
from pathlib import Path

import torch
from diffusers import AutoPipelineForText2Image
from recovery import record_stage

directory = Path(sys.argv[1])
weights = Path(sys.argv[2])
device = "mps" if torch.backends.mps.is_available() else "cpu"
variant = "fp16" if any((weights / "unet").glob("*.fp16*.safetensors")) else None
pipeline = AutoPipelineForText2Image.from_pretrained(
    weights, local_files_only=True, variant=variant, use_safetensors=True,
    torch_dtype=torch.float16 if device == "mps" else torch.float32,
).to(device)
board = json.loads((directory / "local-storyboard.json").read_text())
presets = {"turbo": (384, 640, 2, 0.0), "standard": (512, 768, 25, 7.5), "sdxl": (768, 1024, 25, 5.0)}
width, height, steps, guidance = presets[board["settings"]["imagePreset"]]
scene_indexes = (
    {int(value) for value in sys.argv[3].split(",")}
    if len(sys.argv) > 3 and sys.argv[3]
    else set(range(1, len(board["scenes"]) + 1))
)
fingerprints = json.loads(sys.argv[4]) if len(sys.argv) > 4 and sys.argv[4] else {}
if any(index < 1 or index > len(board["scenes"]) for index in scene_indexes):
    raise ValueError("Scene indexes must refer to the current storyboard.")
for index, scene in enumerate(board["scenes"], start=1):
    if index not in scene_indexes:
        continue
    direction = scene.get("artDirectionOverride")
    if direction is None:
        direction = board.get("artDirection", board["settings"]["style"])
    style = f"{direction}, " if direction else ""
    image = pipeline(
        prompt=style + "portrait composition, " + scene["imagePrompt"],
        height=height, width=width, num_inference_steps=steps, guidance_scale=guidance,
    ).images[0]
    output = directory / scene["image"]
    temporary = output.with_name(f".{output.name}.{os.getpid()}.tmp")
    try:
        image.save(temporary, format="PNG")
        temporary.replace(output)
    finally:
        temporary.unlink(missing_ok=True)
    if str(index) in fingerprints:
        record_stage(directory, f"visual-{index}", fingerprints[str(index)], output)
