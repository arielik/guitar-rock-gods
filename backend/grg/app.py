"""The local server: the page, the models, saved scores and transcription jobs. It only ever listens on this computer."""

import uuid
from contextlib import asynccontextmanager
from urllib.parse import urlparse

from fastapi import Body, FastAPI, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import export, paths
from .jobs import Runner, video_id
from .scores import BadScore, Library, check
from .transcriber.build import refinger

LOCAL = {"localhost", "127.0.0.1", "[::1]"}
MAX_UPLOAD = 500 * 1024 * 1024


def is_local(host: str | None) -> bool:
    return bool(host) and (host.rsplit(":", 1)[0] if not host.endswith("]") else host).lower() in LOCAL


def allowed(headers) -> bool:
    """Other web pages must not reach this server, not even with a domain name that points to 127.0.0.1."""
    origin = headers.get("origin")
    return is_local(headers.get("host")) and (origin is None or is_local(urlparse(origin).netloc))


class Files(StaticFiles):
    """Asks the browser to check for a newer copy, or an update would keep showing the old page."""

    async def get_response(self, path: str, scope) -> Response:
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable" if path.startswith("assets") else "no-cache"
        return response


class Clip(BaseModel):
    url: str = Field(max_length=500)
    start: float = Field(ge=0, le=36000, alias="from")
    end: float = Field(gt=0, le=36000, alias="to")
    stems: bool = False


def create_app(library: Library | None = None, runner: Runner | None = None) -> FastAPI:
    library = library or Library(paths.WORKSPACE / "scores", paths.SAMPLES)
    runner = runner or Runner()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        yield
        await runner.close()

    app = FastAPI(title="Guitar Rock Gods", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)

    @app.middleware("http")
    async def only_this_computer(request: Request, call_next):
        if not allowed(request.headers):
            return JSONResponse({"detail": "forbidden"}, 403)
        return await call_next(request)

    @app.get("/api/status")
    def status() -> dict:
        return {"app": "guitar-rock-gods", "transcriber": runner.status()}

    # ---- Scores ----

    @app.get("/api/scores")
    def scores() -> list[dict]:
        return library.list()

    @app.get("/api/scores/{score_id}")
    def score(score_id: str) -> dict:
        if found := library.get(score_id):
            return {"score": found, "audio": library.audio(score_id) is not None}
        raise HTTPException(404)

    @app.put("/api/scores/{score_id}")
    def save(score_id: str, body: dict = Body()) -> dict:
        try:
            if body.get("id") != score_id:
                raise BadScore("id")
            return library.save(body)
        except BadScore as e:
            raise HTTPException(422, str(e)) from e

    @app.delete("/api/scores/{score_id}", status_code=204)
    def delete(score_id: str) -> None:
        if not library.delete(score_id):
            raise HTTPException(404)

    @app.get("/api/scores/{score_id}/audio")
    def audio(score_id: str) -> FileResponse:
        if f := library.audio(score_id):
            return FileResponse(f, media_type="audio/mp4")
        raise HTTPException(404)

    @app.post("/api/export/{kind}")
    def exported(kind: str, body: dict = Body()) -> Response:
        try:
            s = check(body)
        except BadScore as e:
            raise HTTPException(422, str(e)) from e
        if kind == "midi":
            return Response(export.midi(s), media_type="audio/midi")
        if kind == "ascii":
            return PlainTextResponse(export.ascii_tab(s))
        raise HTTPException(404)

    @app.post("/api/refinger")
    def refingered(body: dict = Body(), near: int | None = Query(None, ge=0, le=19)) -> dict:
        try:
            return refinger(check(body), near)
        except BadScore as e:
            raise HTTPException(422, str(e)) from e

    # ---- Jobs ----

    def check_range(start: float, end: float) -> None:
        if not 2 <= end - start <= 120:
            raise HTTPException(422, "range")

    @app.post("/api/install")
    async def install(stems: bool = False) -> dict:
        return runner.start("install", {"stems": stems}).view()

    @app.post("/api/jobs")
    async def transcribe(clip: Clip) -> dict:
        found = video_id(clip.url)
        if not found:
            raise HTTPException(422, "url")
        check_range(clip.start, clip.end)
        return runner.start("transcribe", {"video": found, "from": clip.start, "to": clip.end, "stems": clip.stems}).view()

    @app.post("/api/jobs/file")
    async def transcribe_file(request: Request, name: str = "", start: float = 0, end: float = 60, stems: bool = False) -> dict:
        check_range(start, end)
        folder = paths.WORKSPACE / "uploads"
        folder.mkdir(parents=True, exist_ok=True)
        target = folder / uuid.uuid4().hex
        size = 0
        with target.open("wb") as f:
            async for chunk in request.stream():
                size += len(chunk)
                if size > MAX_UPLOAD:
                    break
                f.write(chunk)
        if not 0 < size <= MAX_UPLOAD:
            target.unlink()
            raise HTTPException(413)
        return runner.start("transcribe", {"file": str(target), "title": name[:120], "from": start, "to": end, "stems": stems}).view()

    @app.get("/api/jobs/{job_id}")
    def job(job_id: str) -> dict:
        if found := runner.jobs.get(job_id):
            return found.view()
        raise HTTPException(404)

    @app.websocket("/api/jobs/{job_id}/events")
    async def events(ws: WebSocket, job_id: str) -> None:
        found = runner.jobs.get(job_id)
        if not allowed(ws.headers) or not found:
            await ws.close(1008)
            return
        await ws.accept()
        try:
            while True:
                changed = found.changed
                await ws.send_json(found.view())
                if found.state in ("done", "error"):
                    break
                await changed.wait()
            await ws.close()
        except WebSocketDisconnect:
            pass

    @app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "DELETE"])
    def unknown(rest: str) -> None:
        raise HTTPException(404)

    app.mount("/vendor", Files(directory=paths.VENDOR))
    if paths.WEB.is_dir():
        app.mount("/", Files(directory=paths.WEB, html=True))
    return app
