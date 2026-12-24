"""Everything that goes through ffmpeg. The program comes with the imageio-ffmpeg package, so nobody has to install it."""

import subprocess
import wave
from pathlib import Path

import numpy as np

from .errors import TranscribeError


def _ffmpeg(*args: str) -> bytes:
    import imageio_ffmpeg

    done = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-nostdin", "-y", *args], capture_output=True, check=False)
    if done.returncode:
        raise TranscribeError("audio", done.stderr.decode("utf-8", "replace")[-300:])
    return done.stdout


def cut(source: Path, target: Path, start: float, seconds: float) -> Path:
    _ffmpeg("-ss", f"{start:.3f}", "-i", str(source), "-t", f"{seconds:.3f}", "-vn", "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", str(target))
    with wave.open(str(target)) as w:
        if w.getnframes() < 44100:
            raise TranscribeError("range")
    return target


def load(source: Path, rate: int) -> np.ndarray:
    raw = _ffmpeg("-i", str(source), "-ac", "1", "-ar", str(rate), "-f", "f32le", "-")
    x = np.frombuffer(raw, np.float32).copy()
    peak = float(np.abs(x).max(initial=0))
    return x * (0.9 / peak) if peak > 1e-4 else x


def encode(source: Path, target: Path, start: float) -> None:
    _ffmpeg("-ss", f"{start:.4f}", "-i", str(source), "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(target))
