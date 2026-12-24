"""Saved scores: one folder each, with the score and the sound it came from."""

import json
import re
import shutil
from datetime import UTC, datetime
from pathlib import Path

from jsonschema import Draft202012Validator

from . import paths

SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
_schema = Draft202012Validator(json.loads((paths.SHARED / "score.schema.json").read_text("utf-8")))


class BadScore(ValueError):
    pass


def check(score: object) -> dict:
    error = next(iter(_schema.iter_errors(score)), None)
    if error:
        raise BadScore(f"/{'/'.join(map(str, error.absolute_path))} {error.message}"[:300])
    assert isinstance(score, dict)
    return score


class Library:
    """The player's own scores, plus the examples that come with the program. Examples are never written to."""

    def __init__(self, own: Path, samples: Path):
        self.own = own
        self.samples = samples

    def _find(self, score_id: str, name: str) -> Path | None:
        if not SLUG.match(score_id):
            return None
        return next((f for base in (self.own, self.samples) if (f := base / score_id / name).is_file()), None)

    def get(self, score_id: str) -> dict | None:
        f = self._find(score_id, "score.json")
        return json.loads(f.read_text("utf-8")) if f else None

    def audio(self, score_id: str) -> Path | None:
        return self._find(score_id, "audio.m4a")

    def list(self) -> list[dict]:
        found: dict[str, dict] = {}
        for base in (self.samples, self.own):
            for f in base.glob("*/score.json"):
                try:
                    s = json.loads(f.read_text("utf-8"))
                    found[s["id"]] = {
                        "id": s["id"], "title": s["metadata"]["title"], "length": s["length"], "notes": len(s["notes"]),
                        "sample": base == self.samples, "changed": datetime.fromtimestamp(f.stat().st_mtime, UTC).isoformat(),
                    }
                except (OSError, ValueError, KeyError):
                    continue
        return sorted(found.values(), key=lambda s: s["changed"], reverse=True)

    def save(self, score: object) -> dict:
        s = check(score)
        if not SLUG.match(s["id"]):
            raise BadScore("id")
        folder = self.own / s["id"]
        folder.mkdir(parents=True, exist_ok=True)
        # Written beside and then swapped in, so that a crash cannot leave half a file.
        new = folder / "score.json.new"
        new.write_text(json.dumps(s, ensure_ascii=False, indent=1), "utf-8")
        new.replace(folder / "score.json")
        return s

    def delete(self, score_id: str) -> bool:
        folder = self.own / score_id
        if not SLUG.match(score_id) or not (folder / "score.json").is_file():
            return False
        shutil.rmtree(folder)
        return True
