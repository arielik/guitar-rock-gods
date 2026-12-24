import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from grg.app import create_app
from grg.jobs import Runner
from grg.scores import Library

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def riff() -> dict:
    return json.loads((ROOT / "shared/scores/first-rock-riff.json").read_text("utf-8"))


@pytest.fixture
def library(tmp_path) -> Library:
    return Library(tmp_path / "own", tmp_path / "samples")


@pytest.fixture
def client(library, tmp_path):
    runner = Runner(env=tmp_path / "env")
    with TestClient(create_app(library, runner), base_url="http://localhost:8000") as c:
        c.runner = runner
        yield c
