"""Fetches the sound of one YouTube video with yt-dlp."""

import re
from collections.abc import Callable
from pathlib import Path

from .errors import TranscribeError


def fetch(video: str, folder: Path, progress: Callable[[float], None]) -> tuple[Path, str]:
    from yt_dlp import YoutubeDL
    from yt_dlp.utils import DownloadError

    def hook(d: dict) -> None:
        total = d.get("total_bytes") or d.get("total_bytes_estimate")
        if d.get("status") == "downloading" and total:
            progress(round(d["downloaded_bytes"] / total, 2))

    options = {
        "format": "bestaudio[ext=m4a]/bestaudio/best",
        "outtmpl": str(folder / "source.%(ext)s"),
        "noplaylist": True, "quiet": True, "no_warnings": True, "noprogress": True, "logtostderr": True,
        "progress_hooks": [hook], "socket_timeout": 20, "retries": 3, "max_filesize": 600 * 1024 * 1024,
        "match_filter": lambda info, *, incomplete: "live" if info.get("is_live") else None,
    }
    try:
        with YoutubeDL(options) as ydl:
            info = ydl.extract_info(f"https://www.youtube.com/watch?v={video}", download=True)
    except DownloadError as e:
        text = re.sub(r"\x1b\[[0-9;]*m", "", str(e)).removeprefix("ERROR: ")
        kind = "network" if re.search(r"resolve|timed out|connection|unreachable|proxy", text, re.I) else "unavailable"
        raise TranscribeError(kind, text[:300]) from e
    file = next(iter(folder.glob("source.*")), None)
    if not info or not file:
        raise TranscribeError("unavailable")
    return file, info.get("title") or ""
