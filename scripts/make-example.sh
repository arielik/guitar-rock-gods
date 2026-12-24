#!/bin/sh
# Makes samples/offline-example again: our own riff, played by our own synth and heard by our own transcriber.
# It is a real draft, mistakes included, so there is something to correct in the editor.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
bundle=frontend/scripts/.render-score.mjs
trap 'rm -rf "$tmp" "$bundle"' EXIT
(cd frontend && npx rolldown scripts/render-score.ts --platform node -f esm -o scripts/.render-score.mjs >/dev/null)
node "$bundle" first-rock-riff "$tmp/riff.wav"
PYTHONPATH=backend uv run --extra transcribe python - "$tmp/riff.wav" <<'PY'
import json, shutil, sys
from pathlib import Path
from grg.scores import Library
from grg.transcriber.__main__ import run

made = Path(sys.argv[1]).parent / "made"
library = Library(made, made)
folder = made / run({"file": sys.argv[1], "from": 0, "to": 14, "stems": False}, library)
score = json.loads((folder / "score.json").read_text("utf-8"))
score["id"] = "offline-example"
score["metadata"]["title"] = {"en": "First rock riff (draft)", "es": "Primer riff de rock (borrador)"}
score["metadata"]["license"] = "original"
target = Path("samples/offline-example")
target.mkdir(parents=True, exist_ok=True)
(target / "score.json").write_text(json.dumps(score, ensure_ascii=False, indent=1) + "\n", "utf-8")
shutil.copy(folder / "audio.m4a", target / "audio.m4a")
print(len(score["notes"]), "notes", score["bpm"], "bpm")
PY
