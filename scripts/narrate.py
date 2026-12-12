"""Generate one WAV per scene using locally installed Kokoro weights."""

import json
import os
import sys
from pathlib import Path

import soundfile
from kokoro_onnx import Kokoro
from recovery import record_stage


def main():
    storyboard, assets, weights, voices = map(Path, sys.argv[1:])
    model = Kokoro(str(weights), str(voices))
    scenes = json.loads(storyboard.read_text(encoding="utf-8"))["scenes"]
    for scene in scenes:
        index = scene["index"]
        voice = scene["kokoroVoice"]
        language = "en-gb" if voice.startswith("b") else "en-us"
        samples, sample_rate = model.create(
            scene["narration"], voice=voice, speed=1.03, lang=language
        )
        output = assets / f"speech-{index}.wav"
        temporary = output.with_name(f".{output.name}.{os.getpid()}.tmp.wav")
        try:
            soundfile.write(temporary, samples, sample_rate, format="WAV")
            temporary.replace(output)
        finally:
            temporary.unlink(missing_ok=True)
        fingerprint = scene.get("recoveryFingerprint")
        if fingerprint:
            record_stage(storyboard.parent, f"voice-raw-{index}", fingerprint, output)


if __name__ == "__main__":
    main()
