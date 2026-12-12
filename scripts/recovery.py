"""Atomic stage records shared by local generation scripts."""

import hashlib
import json
import os
import tempfile
from pathlib import Path


def record_stage(directory: Path, stage: str, fingerprint: str, artifact: Path):
    size = artifact.stat().st_size
    if size == 0:
        raise ValueError(f"Local stage {stage} produced an empty artifact.")
    digest = hashlib.sha256()
    with artifact.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)

    manifest_path = directory / ".local-recovery.json"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    else:
        manifest = {"version": 1, "stages": {}}
    if manifest.get("version") != 1 or not isinstance(manifest.get("stages"), dict):
        raise ValueError("The local recovery manifest is incompatible.")
    manifest["stages"][stage] = {
        "fingerprint": fingerprint,
        "sha256": digest.hexdigest(),
        "bytes": size,
    }

    temporary = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=directory,
            prefix=".local-recovery.",
            suffix=".tmp",
            delete=False,
        ) as output:
            temporary = Path(output.name)
            json.dump(manifest, output, indent=2)
            output.write("\n")
        os.replace(temporary, manifest_path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
