from fastapi.testclient import TestClient

from api.app import app


def test_an_unknown_path_is_not_found() -> None:
    assert TestClient(app).get("/nowhere").status_code == 404
