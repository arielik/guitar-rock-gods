"""Sound in, tab out. Needs the transcription packages: uv run --extra transcribe pytest"""

import json
import subprocess
import sys
import wave

import pytest

pytest.importorskip("onnxruntime")
pytest.importorskip("imageio_ffmpeg")
np = pytest.importorskip("numpy")

from grg import paths  # noqa: E402
from grg.scores import Library  # noqa: E402
from grg.transcriber import __main__ as program  # noqa: E402
from grg.transcriber import notes, timing  # noqa: E402

RATE = 22050


def play(events: list[tuple[float, float, int]], seconds: float) -> "np.ndarray":
    """A plain plucked string: overtones that fade, the high ones first."""
    x = np.zeros(int(seconds * RATE), np.float32)
    for start, length, midi in events:
        t = np.arange(int(length * RATE)) / RATE
        hz = 440 * 2 ** ((midi - 69) / 12)
        y = sum(np.sin(2 * np.pi * hz * k * t) * np.exp(-t * (1.2 + 0.9 * k)) / k**1.3 for k in range(1, 9))
        y *= np.minimum(1, t / 0.003) * np.minimum(1, (length - t) / 0.02)
        a = int(start * RATE)
        x[a : a + len(y)] += (y * 0.2).astype(np.float32)[: len(x) - a]
    return x


def melody() -> list[tuple[float, float, int]]:
    return [(0.4 + i * 0.5, 0.45, m) for i, m in enumerate([52, 55, 57, 59, 57, 55, 52, 50, 52, 55, 57, 59])]


def test_a_melody_is_found_note_by_note():
    found = notes.find(play(melody(), 7))
    right = [any(n.midi == m and abs(n.start - t) < 0.05 for n in found) for t, _, m in melody()]
    assert sum(right) >= 11
    assert len(found) <= 15


def test_the_pulse_is_found():
    g = timing.grid(notes.find(play(melody(), 7)), 7)
    assert g.bpm == pytest.approx(120, abs=1.5)
    assert g.zero == pytest.approx(0.4, abs=0.06)


def write(path, x) -> None:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())


def test_from_file_to_saved_tab(tmp_path, capsys):
    source = tmp_path / "Mi riff.wav"
    write(source, play(melody(), 7))
    library = Library(tmp_path / "own", tmp_path / "samples")
    score_id = program.run({"file": str(source), "title": "Mi riff ñandú.wav", "from": 0.2, "to": 6.8, "stems": False}, library)
    assert score_id.startswith("mi-riff-nandu-")
    score = library.get(score_id)
    assert score["metadata"]["title"]["es"] == "Mi riff ñandú"
    assert 10 <= len(score["notes"]) <= 15
    assert library.audio(score_id).stat().st_size > 10000
    steps = [json.loads(line).get("step") for line in capsys.readouterr().out.splitlines()]
    assert [s for s in steps if s] == ["audio", "notes", "fingering", "export"]


def test_silence_is_explained(tmp_path):
    source = tmp_path / "silence.wav"
    write(source, np.zeros(RATE * 4, np.float32))
    request = json.dumps({"file": str(source), "from": 0, "to": 4})
    done = subprocess.run([sys.executable, "-m", "grg.transcriber"], input=request, capture_output=True, text=True, cwd=paths.ROOT, env={"PYTHONPATH": str(paths.ROOT / "backend"), "PATH": ""}, check=False)
    assert done.returncode == 1
    assert json.loads(done.stdout.splitlines()[-1])["error"] == "noNotes"
