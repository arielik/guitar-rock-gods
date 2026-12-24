"""Long work, one at a time: installing the transcription tools and making a tab. Each runs in its own process."""

import asyncio
import hashlib
import json
import os
import re
import shutil
import sys
import uuid
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from . import paths

VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
YOUTUBE = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "www.youtube-nocookie.com"}


def video_id(url: str) -> str | None:
    """The id in a YouTube address, or None. Only the id is used from then on, so nothing else in the text can do harm."""
    try:
        u = urlparse(url.strip() if "://" in url else f"https://{url.strip()}")
        host = (u.hostname or "").lower()
    except ValueError:
        return None
    if u.scheme not in ("http", "https"):
        return None
    parts = [p for p in u.path.split("/") if p]
    found = None
    if host == "youtu.be" and parts:
        found = parts[0]
    elif host in YOUTUBE:
        if parts[:1] == ["watch"]:
            found = parse_qs(u.query).get("v", [None])[0]
        elif len(parts) >= 2 and parts[0] in ("shorts", "embed", "live", "v"):
            found = parts[1]
    return found if found and VIDEO_ID.match(found) else None


@dataclass
class Job:
    id: str
    kind: str
    state: str = "queued"
    step: str = "queued"
    progress: float | None = None
    score: str | None = None
    error: str | None = None
    detail: str | None = None
    changed: asyncio.Event = field(default_factory=asyncio.Event, repr=False)

    def view(self) -> dict:
        return {k: getattr(self, k) for k in ("id", "kind", "state", "step", "progress", "score", "error", "detail")}

    def update(self, **values: object) -> None:
        for k, v in values.items():
            setattr(self, k, v)
        self.changed.set()
        self.changed = asyncio.Event()


def uv() -> str | None:
    home = Path.home()
    candidates = [os.environ.get("UV"), shutil.which("uv"), home / ".local/bin/uv", home / ".cargo/bin/uv"]
    return next((str(c) for c in candidates if c and Path(c).exists()), None)


class Runner:
    def __init__(self, root: Path = paths.ROOT, env: Path = paths.TOOLS_ENV):
        self.root = root
        self.env = env
        self.jobs: dict[str, Job] = {}
        self.turn = asyncio.Lock()
        self.tasks: set[asyncio.Task] = set()

    # ---- What is installed ----

    @property
    def python(self) -> Path:
        return self.env / ("Scripts/python.exe" if os.name == "nt" else "bin/python")

    def _wanted(self) -> str:
        return hashlib.sha256((self.root / "uv.lock").read_bytes()).hexdigest()

    def status(self) -> dict:
        try:
            done = json.loads((self.env / "installed.json").read_text("utf-8"))
            ready = self.python.exists() and done["lock"] == self._wanted()
        except (OSError, ValueError, KeyError):
            return {"installed": False, "stems": False}
        return {"installed": ready, "stems": ready and bool(done.get("stems"))}

    # ---- Running ----

    def start(self, kind: str, request: dict) -> Job:
        job = Job(id=uuid.uuid4().hex[:12], kind=kind)
        self.jobs[job.id] = job
        task = asyncio.create_task(self._run(job, request))
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)
        return job

    async def _run(self, job: Job, request: dict) -> None:
        async with self.turn:
            job.update(state="running")
            try:
                if not self.status()["installed"] or (request.get("stems") and not self.status()["stems"]):
                    await self._install(job, stems=bool(request.get("stems")) or self.status()["stems"])
                if job.kind == "transcribe" and job.state == "running":
                    await self._transcribe(job, request)
                if job.state == "running":
                    job.update(state="done", step="done", progress=1)
            except Exception as e:  # noqa: BLE001 - whatever happened, the page must hear about it
                job.update(state="error", step="error", error=job.error or "other", detail=job.detail or f"{type(e).__name__}: {e}"[:300])
            finally:
                if upload := request.get("file"):
                    Path(upload).unlink(missing_ok=True)

    async def _install(self, job: Job, stems: bool) -> None:
        tool = uv()
        if not tool:
            raise RuntimeError("uv")
        job.update(step="install", progress=None)
        command = [tool, "sync", "--frozen", "--no-dev", "--extra", "transcribe", *(["--extra", "stems"] if stems else [])]
        env = {**os.environ, "UV_PROJECT_ENVIRONMENT": str(self.env)}
        env.pop("VIRTUAL_ENV", None)
        process = await asyncio.create_subprocess_exec(*command, cwd=self.root, env=env, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
        last: deque[str] = deque(maxlen=6)
        async for line in self._lines(process.stderr):
            last.append(line)
            job.update(detail=line[:200])
        if await process.wait():
            job.error, job.detail = "install", " ".join(last)[-300:]
            raise RuntimeError("install")
        (self.env / "installed.json").write_text(json.dumps({"lock": self._wanted(), "stems": stems}), "utf-8")
        job.update(detail=None)

    async def _transcribe(self, job: Job, request: dict) -> None:
        env = {**os.environ, "PYTHONPATH": str(self.root / "backend"), "PYTHONUNBUFFERED": "1", "PYTHONUTF8": "1",
               "PATH": f"{self.python.parent}{os.pathsep}{os.environ.get('PATH', '')}"}
        process = await asyncio.create_subprocess_exec(
            str(self.python), "-m", "grg.transcriber", cwd=self.root, env=env,
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        )
        assert process.stdin
        process.stdin.write(json.dumps(request).encode())
        process.stdin.close()
        noise: deque[str] = deque(maxlen=12)

        async def drain() -> None:
            async for line in self._lines(process.stderr):
                noise.append(line)
                print(line, file=sys.stderr)

        errors = asyncio.create_task(drain())
        try:
            async for line in self._lines(process.stdout):
                try:
                    job.update(**{k: v for k, v in json.loads(line).items() if k in ("step", "progress", "score", "error", "detail")})
                except ValueError:
                    continue
            code = await process.wait()
        finally:
            if process.returncode is None:
                process.kill()
            await errors
        if code or not job.score:
            job.detail = job.detail or " ".join(noise)[-300:]
            raise RuntimeError("transcriber")

    @staticmethod
    async def _lines(stream: asyncio.StreamReader | None):
        """Lines ended by a newline or by the carriage return of a progress bar, however long they are."""
        assert stream
        rest = b""
        while chunk := await stream.read(4096):
            *lines, rest = re.split(rb"[\r\n]+", rest + chunk)
            for line in lines:
                if text := line.decode("utf-8", "replace").strip():
                    yield text
        if text := rest.decode("utf-8", "replace").strip():
            yield text

    async def close(self) -> None:
        for t in list(self.tasks):
            t.cancel()
        await asyncio.gather(*self.tasks, return_exceptions=True)
