"""One transcription, start to end. Reads the request from standard input and prints progress, one JSON object per line."""

import json
import re
import sys
import tempfile
import unicodedata
import uuid
from pathlib import Path

from .. import paths
from ..scores import Library
from . import audio, build, notes, timing
from .errors import TranscribeError


def say(**values: object) -> None:
    print(json.dumps(values), flush=True)


def slug(title: str) -> str:
    plain = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode().lower()
    words = re.sub(r"[^a-z0-9]+", "-", plain).strip("-")[:40].strip("-")
    return f"{words or 'tab'}-{uuid.uuid4().hex[:5]}"


def run(request: dict, library: Library) -> str:
    start, end = float(request["from"]), float(request["to"])
    with tempfile.TemporaryDirectory(prefix="grg-") as tmp:
        folder = Path(tmp)
        title = request.get("title") or ""
        if video := request.get("video"):
            from . import download

            say(step="download", progress=0)
            source, title = download.fetch(video, folder, lambda p: say(progress=p))
        else:
            source = Path(request["file"])
            title = Path(title).stem
        say(step="audio", progress=None)
        clip = audio.cut(source, folder / "clip.wav", start, end - start)
        heard = clip
        if request.get("stems"):
            from . import stems

            say(step="stems", progress=0)
            heard = stems.guitar(clip, folder, lambda p: say(progress=p))
        say(step="notes", progress=0)
        samples = audio.load(heard, notes.RATE)
        found = notes.find(samples, lambda p: say(progress=p))
        if len(found) < 3:
            raise TranscribeError("noNotes")
        say(step="fingering", progress=None)
        grid = timing.grid(found, len(samples) / notes.RATE)
        score_id = slug(title)
        score = build.score(found, grid, score_id, title or "Tab", len(samples) / notes.RATE, (video, start) if video else None)
        say(step="export")
        target = library.own / score_id
        target.mkdir(parents=True)
        audio.encode(clip, target / "audio.m4a", grid.zero)
        library.save(score)
        return score_id


def main() -> int:
    request = json.loads(sys.stdin.read())
    library = Library(paths.WORKSPACE / "scores", paths.SAMPLES)
    try:
        say(score=run(request, library))
        return 0
    except TranscribeError as e:
        say(error=e.kind, detail=e.detail)
        return 1


if __name__ == "__main__":
    sys.exit(main())
