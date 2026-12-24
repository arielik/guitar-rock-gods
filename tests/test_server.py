import json

import pytest

from grg.jobs import video_id


def test_status_says_who_it_is(client):
    r = client.get("/api/status").json()
    assert r == {"app": "guitar-rock-gods", "transcriber": {"installed": False, "stems": False}}


def test_other_sites_are_refused(client):
    assert client.get("/api/status", headers={"host": "evil.example"}).status_code == 403
    assert client.get("/api/status", headers={"origin": "https://evil.example"}).status_code == 403
    assert client.post("/api/install", headers={"origin": "null"}).status_code == 403
    assert client.get("/api/status", headers={"origin": "http://localhost:5173"}).status_code == 200
    assert client.get("/api/status", headers={"host": "127.0.0.1:8000"}).status_code == 200


def test_scores_are_saved_listed_and_deleted(client, riff):
    assert client.get("/api/scores").json() == []
    assert client.put(f"/api/scores/{riff['id']}", json=riff).status_code == 200
    assert [s["id"] for s in client.get("/api/scores").json()] == [riff["id"]]
    assert client.get(f"/api/scores/{riff['id']}").json() == {"score": riff, "audio": False}
    assert client.get(f"/api/scores/{riff['id']}/audio").status_code == 404
    assert client.delete(f"/api/scores/{riff['id']}").status_code == 204
    assert client.get(f"/api/scores/{riff['id']}").status_code == 404


def test_examples_can_be_changed_but_not_lost(client, library, riff):
    folder = library.samples / riff["id"]
    folder.mkdir(parents=True)
    (folder / "score.json").write_text(json.dumps(riff), "utf-8")
    changed = {**riff, "bpm": 90}
    client.put(f"/api/scores/{riff['id']}", json=changed)
    assert client.get(f"/api/scores/{riff['id']}").json()["score"]["bpm"] == 90
    client.delete(f"/api/scores/{riff['id']}")
    assert client.get(f"/api/scores/{riff['id']}").json()["score"]["bpm"] == riff["bpm"]


@pytest.mark.parametrize("change", [{"id": "../../etc"}, {"id": "Other"}, {"notes": "no"}, {"bpm": 0}, {"extra": 1}])
def test_bad_scores_are_refused(client, riff, change):
    assert client.put(f"/api/scores/{riff['id']}", json={**riff, **change}).status_code == 422


def test_paths_cannot_escape(client):
    for path in ("/api/scores/..%2F..%2Fpyproject", "/api/scores/..", "/vendor/..%2Fpyproject.toml", "/..%2Fpyproject.toml"):
        assert client.get(path).status_code in (403, 404)


@pytest.mark.parametrize(
    ("url", "found"),
    [
        ("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3", "dQw4w9WgXcQ"),
        ("youtu.be/dQw4w9WgXcQ?si=x", "dQw4w9WgXcQ"),
        ("https://m.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://music.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ", None),
        ("https://evil.example/?u=youtube.com/watch?v=dQw4w9WgXcQ", None),
        ("file:///etc/passwd", None),
        ("https://www.youtube.com/watch?v=--exec;rm", None),
        ("https://www.youtube.com/", None),
        ("http://[bad", None),
        ("", None),
    ],
)
def test_only_youtube_addresses(url, found):
    assert video_id(url) == found


def test_jobs_check_what_they_are_given(client):
    good = {"url": "https://youtu.be/dQw4w9WgXcQ", "from": 0, "to": 20}
    assert client.post("/api/jobs", json={**good, "url": "https://example.com"}).json()["detail"] == "url"
    assert client.post("/api/jobs", json={**good, "to": 500}).json()["detail"] == "range"
    assert client.post("/api/jobs", json={**good, "to": 1}).json()["detail"] == "range"
    assert client.get("/api/jobs/nothing").status_code == 404


def test_a_job_tells_its_story_over_the_socket(client, monkeypatch):
    async def install(job, stems):
        job.update(step="install", detail="unpacking")

    async def transcribe(job, request):
        assert request["video"] == "dQw4w9WgXcQ"
        job.update(step="notes", progress=0.5)
        job.update(score="my-tab")

    monkeypatch.setattr(client.runner, "_install", install)
    monkeypatch.setattr(client.runner, "_transcribe", transcribe)
    job = client.post("/api/jobs", json={"url": "https://youtu.be/dQw4w9WgXcQ", "from": 5, "to": 20}).json()
    with client.websocket_connect(f"ws://localhost:8000/api/jobs/{job['id']}/events") as ws:
        while (seen := ws.receive_json())["state"] not in ("done", "error"):
            pass
    assert (seen["state"], seen["score"]) == ("done", "my-tab")


def test_a_failed_job_says_why(client, monkeypatch):
    async def install(job, stems):
        job.error, job.detail = "install", "no internet"
        raise RuntimeError

    monkeypatch.setattr(client.runner, "_install", install)
    job = client.post("/api/install").json()
    with client.websocket_connect(f"ws://localhost:8000/api/jobs/{job['id']}/events") as ws:
        while (seen := ws.receive_json())["state"] not in ("done", "error"):
            pass
    assert (seen["state"], seen["error"], seen["detail"]) == ("error", "install", "no internet")


def test_exports(client, riff):
    r = client.post("/api/export/midi", json=riff)
    assert r.content[:4] == b"MThd"
    tab = client.post("/api/export/ascii", json=riff).text
    assert "Standard E (E A D G B E), 80 bpm, 4/4" in tab
    assert client.post("/api/export/pdf", json=riff).status_code == 404
    assert client.post("/api/export/midi", json={}).status_code == 422


def test_refinger_keeps_the_sounds(client, riff):
    midi = lambda s: sorted((n["startTime"], s["tuning"]["midi"][n["string"] - 1] + n["fret"]) for n in s["notes"])
    moved = client.post("/api/refinger?near=5", json=riff).json()
    assert midi(moved) == midi(riff)
    assert client.put(f"/api/scores/{riff['id']}", json=moved).status_code == 200
