"""The parts of the transcriber that need no packages: fingering, building the score, exporting."""

import json
from pathlib import Path

import pytest

from grg.export import ascii_tab, midi
from grg.scores import check
from grg.transcriber.build import refinger, score
from grg.transcriber.fingering import STANDARD, choose, fingers, shapes
from grg.transcriber.model import Found, Grid

SCORES = sorted((Path(__file__).resolve().parents[1] / "shared/scores").glob("*.json"))


def line(*midis: int, gap: float = 0.4) -> list[Found]:
    return [Found(i * gap, i * gap + gap * 0.9, m, 0.9) for i, m in enumerate(midis)]


def test_a_scale_stays_in_one_place():
    path = choose([(i * 0.3, (m,)) for i, m in enumerate([45, 48, 50, 52, 55, 57])], STANDARD, near=5)
    assert [p.places[0] for p in path] == [(6, 5), (6, 8), (5, 5), (5, 7), (4, 5), (4, 7)]
    assert fingers(path) == [[1], [4], [1], [3], [1], [3]]


def test_power_chord_and_open_chord():
    path = choose([(0, (43, 50))], STANDARD)
    assert path[0].places == ((6, 3), (5, 5))
    assert fingers(path) == [[1, 3]]
    em = choose([(0, (40, 47, 52, 55, 59, 64))], STANDARD)
    assert em[0].places == ((6, 0), (5, 2), (4, 2), (3, 0), (2, 0), (1, 0))


def test_no_shape_uses_a_string_twice_or_an_impossible_stretch():
    for s in shapes((52, 55, 60, 64), STANDARD):
        assert len({a for a, _ in s.places}) == 4
        pressed = [f for _, f in s.places if f]
        assert not pressed or max(pressed) - min(pressed) <= 5


def test_score_is_valid_and_strings_do_not_overlap():
    notes = [*line(40, 43, 45, 45, 47), Found(2.0, 4.0, 40, 0.8), Found(2.01, 4.0, 47, 0.7), Found(2.02, 4.0, 52, 0.6), Found(2.5, 3.0, 47, 0.9)]
    s = check(score(notes, Grid(120, 0), "a-tab", "Título", 5, ("dQw4w9WgXcQ", 12.5)))
    assert s["youtube"] == {"videoId": "dQw4w9WgXcQ", "offset": 12.5}
    assert len({n["startTime"] for n in s["notes"][5:8]}) == 1
    for string in range(1, 7):
        own = [n for n in s["notes"] if n["string"] == string]
        assert all(a["startTime"] + a["duration"] <= b["startTime"] + 0.001 for a, b in zip(own, own[1:]))
    assert all(0 <= n["confidence"] <= 1 for n in s["notes"])


def test_low_notes_mean_a_lower_tuning():
    assert score(line(38, 45, 38, 50), Grid(100, 0), "a", "A", 5, None)["tuning"]["name"] == "Drop D"
    low = score(line(36, 43, 36, 48), Grid(100, 0), "a", "A", 5, None)
    assert low["tuning"]["midi"][5] == 36
    assert low["notes"][0]["fret"] == 0


@pytest.mark.parametrize("file", SCORES, ids=lambda f: f.stem)
def test_every_shared_exercise_exports(file):
    s = json.loads(file.read_text("utf-8"))
    tab = ascii_tab(s)
    rows = [r for r in tab.splitlines() if "|" in r]
    assert len(rows) % 6 == 0
    assert all(len({len(r) for r in rows[i : i + 6]}) == 1 for i in range(0, len(rows), 6))
    assert sum(c.isdigit() for r in rows for c in r) >= len(s["notes"]) * 0.9
    data = midi(s)
    assert data.count(b"\xff\x2f\x00") == 1
    check(refinger(s, None))


def test_midi_has_every_note_at_its_beat(riff):
    data = midi(riff)
    body = data[22:]
    at = i = ons = 0
    first = None
    while i < len(body):
        delta = 0
        while True:
            b = body[i]
            i += 1
            delta = delta << 7 | b & 0x7F
            if b < 0x80:
                break
        at += delta
        kind = body[i]
        if kind == 0xFF:
            i += 3 + body[i + 2]
        elif kind >> 4 == 0xC:
            i += 2
        else:
            if kind >> 4 == 9:
                ons += 1
                first = first if first is not None else at
            i += 3
    assert ons == len(riff["notes"])
    assert first == round(riff["notes"][0]["startTime"] * riff["bpm"] / 60 * 480)
