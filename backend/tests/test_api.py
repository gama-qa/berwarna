"""API tests. Ollama is replaced by an in-process httpx.MockTransport (no real inference here).

Real-model checks live in tests/test_ai_live.py and only run when Ollama has the model.
"""

import json
from collections.abc import Iterator

import httpx
import pytest
from fastapi.testclient import TestClient

from config import Settings
from main import create_app
from tests.conftest import image_bytes, mock_ollama_client, solid

MODEL = "qwen3-vl:2b"
GREEN_PNG = image_bytes(solid((46, 158, 68), (200, 200)))


def ollama_handler(chat_content: str | None = None, *, installed: bool = True, vision: bool = True,
                   chat_status: int = 200, raise_on_chat: Exception | None = None):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/tags":
            models = [{"name": MODEL}] if installed else [{"name": "other:1b"}]
            return httpx.Response(200, json={"models": models})
        if request.url.path == "/api/show":
            caps = ["completion", "vision"] if vision else ["completion"]
            return httpx.Response(200, json={"capabilities": caps})
        if request.url.path == "/api/chat":
            if raise_on_chat:
                raise raise_on_chat
            body = json.loads(request.content)
            assert body["stream"] is False
            assert body["messages"][1]["images"], "image must be sent to the model"
            return httpx.Response(chat_status, json={"message": {"role": "assistant", "content": chat_content or ""}})
        return httpx.Response(404)

    return handler


def unreachable_handler(request: httpx.Request) -> httpx.Response:
    raise httpx.ConnectError("connection refused", request=request)


def make_client(handler, **overrides: object) -> Iterator[TestClient]:
    settings = Settings(_env_file=None, ollama_model=MODEL, **overrides)  # type: ignore[call-arg]
    app = create_app(settings, ai_client=mock_ollama_client(handler))
    with TestClient(app) as client:
        yield client


@pytest.fixture
def offline_client() -> Iterator[TestClient]:
    yield from make_client(unreachable_handler)


def post_image(client: TestClient, path: str, data: bytes = GREEN_PNG, **form: str):
    return client.post(path, files={"image": ("photo.png", data, "image/png")}, data=form)


# ---------- /health and /v1/ai/status ----------

def test_health_reports_ai_unreachable(offline_client: TestClient) -> None:
    body = offline_client.get("/health").json()
    assert body["status"] == "ok"
    assert body["reference_colors"] >= 50
    assert body["ai"]["ollama_reachable"] is False
    assert body["ai"]["ready"] is False


def test_ai_status_model_missing() -> None:
    for client in make_client(ollama_handler(installed=False)):
        body = client.get("/v1/ai/status").json()
        assert body["ollama_reachable"] is True
        assert body["model_installed"] is False
        assert "ollama pull" in body["detail"]


def test_ai_status_rejects_non_vision_model() -> None:
    for client in make_client(ollama_handler(vision=False)):
        body = client.get("/v1/ai/status").json()
        assert body["model_installed"] is True
        assert body["vision_supported"] is False
        assert body["ready"] is False


# ---------- /v1/colors/scan ----------

def test_scan_returns_measured_color(offline_client: TestClient) -> None:
    response = post_image(offline_client, "/v1/colors/scan", profile_type="deutan",
                          region_of_interest=json.dumps({"x": 0.3, "y": 0.3, "width": 0.4, "height": 0.4}))
    assert response.status_code == 200
    body = response.json()
    assert body["profile_type"] == "deutan"
    assert body["color"]["color_name"] == "Hijau"
    assert body["color"]["measured_hex"] == "#2E9E44"
    assert body["color"]["family"] == "hijau"
    assert body["color"]["quality"]["level"] == "good"
    assert len(body["scan_id"]) == 32


def test_scan_defaults_profile_to_unknown(offline_client: TestClient) -> None:
    body = post_image(offline_client, "/v1/colors/scan").json()
    assert body["profile_type"] == "unknown"


def test_scan_rejects_invalid_image(offline_client: TestClient) -> None:
    response = post_image(offline_client, "/v1/colors/scan", data=b"hello")
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_image"


def test_scan_rejects_invalid_profile(offline_client: TestClient) -> None:
    response = post_image(offline_client, "/v1/colors/scan", profile_type="martian")
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_profile"


@pytest.mark.parametrize("roi", ["not json", '{"x": 0.9, "y": 0, "width": 0.5, "height": 0.5}', '{"x": -1}'])
def test_scan_rejects_invalid_roi(offline_client: TestClient, roi: str) -> None:
    response = post_image(offline_client, "/v1/colors/scan", region_of_interest=roi)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_region"


def test_scan_requires_image(offline_client: TestClient) -> None:
    response = offline_client.post("/v1/colors/scan", data={"profile_type": "protan"})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_request"


def test_scan_rejects_oversized_upload() -> None:
    for client in make_client(unreachable_handler, max_upload_mb=0.001):
        response = post_image(client, "/v1/colors/scan", data=image_bytes(solid((1, 2, 3), (400, 400)), "BMP"))
        assert response.status_code == 413
        assert response.json()["error"]["code"] == "file_too_large"


# ---------- /v1/ai/explain ----------

def test_explain_falls_back_when_ollama_unreachable(offline_client: TestClient) -> None:
    response = post_image(offline_client, "/v1/ai/explain", profile_type="deutan")
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "fallback"
    assert body["model"] is None
    assert body["fallback_reason"]
    assert body["color"]["color_name"] == "Hijau"
    assert "hijau" in body["explanation"].lower()
    assert "deutan" in body["personalized_note"]


def test_explain_uses_mocked_model_output() -> None:
    content = json.dumps({
        "object_name": "Tas",
        "explanation": "Tas ini diperkirakan berwarna hijau.",
        "personalized_note": "Bagi sebagian pengguna deutan, warna ini mungkin mirip cokelat.",
        "recommendation": None,
    })
    for client in make_client(ollama_handler(content)):
        body = post_image(client, "/v1/ai/explain", profile_type="deutan").json()
        assert body["source"] == "ai"
        assert body["model"] == MODEL
        assert body["object_name"] == "Tas"
        assert body["color"]["color_name"] == "Hijau"  # engine result preserved


def test_explain_accepts_continuation_of_prefilled_brace_with_trailing_text() -> None:
    # qwen3-vl continues the pre-filled "{" so its content usually lacks the opening brace.
    content = ('"object_name": "Kaus", "explanation": "Kaus ini diperkirakan berwarna hijau.", '
               '"personalized_note": null, "recommendation": null}\nSemoga membantu!')
    for client in make_client(ollama_handler(content)):
        body = post_image(client, "/v1/ai/explain", profile_type="normal").json()
        assert body["source"] == "ai"
        assert body["object_name"] == "Kaus"


def test_explain_sends_assistant_prefill_to_skip_thinking() -> None:
    seen: dict[str, object] = {}
    base = ollama_handler(json.dumps({"object_name": None, "explanation": "Ini berwarna hijau.",
                                      "personalized_note": None, "recommendation": None}))

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/chat":
            seen.update(json.loads(request.content))
        return base(request)

    for client in make_client(handler):
        post_image(client, "/v1/ai/explain")
    messages = seen["messages"]
    assert isinstance(messages, list)
    assert messages[-1] == {"role": "assistant", "content": "{"}


def test_explain_rejects_model_that_contradicts_measured_color() -> None:
    content = json.dumps({"object_name": "Tas", "explanation": "Tas ini berwarna merah.",
                          "personalized_note": None, "recommendation": None})
    for client in make_client(ollama_handler(content)):
        body = post_image(client, "/v1/ai/explain", profile_type="protan").json()
        assert body["source"] == "fallback"
        assert body["object_name"] is None
        assert "hijau" in body["explanation"].lower()


@pytest.mark.parametrize("content", ["", "sorry I cannot", '{"object_name": 5}', "[1,2]"])
def test_explain_handles_malformed_model_output(content: str) -> None:
    for client in make_client(ollama_handler(content)):
        body = post_image(client, "/v1/ai/explain").json()
        assert body["source"] == "fallback"
        assert body["fallback_reason"] == "Respons AI tidak valid."


def test_explain_handles_timeout() -> None:
    for client in make_client(ollama_handler(raise_on_chat=httpx.ReadTimeout("slow"))):
        body = post_image(client, "/v1/ai/explain").json()
        assert body["source"] == "fallback"
        assert "batas waktu" in body["fallback_reason"]


def test_explain_handles_ollama_http_error() -> None:
    for client in make_client(ollama_handler("{}", chat_status=500)):
        body = post_image(client, "/v1/ai/explain").json()
        assert body["source"] == "fallback"


def test_explain_model_missing_falls_back() -> None:
    for client in make_client(ollama_handler(installed=False)):
        body = post_image(client, "/v1/ai/explain").json()
        assert body["source"] == "fallback"
        assert "ollama pull" in body["fallback_reason"]


def test_explain_poor_quality_recommends_rescan(offline_client: TestClient) -> None:
    dark = image_bytes(solid((5, 5, 5), (200, 200)))
    body = post_image(offline_client, "/v1/ai/explain", data=dark).json()
    assert body["color"]["quality"]["level"] in ("uncertain", "poor")
    assert body["recommendation"]


def test_normal_profile_has_no_personalized_note(offline_client: TestClient) -> None:
    body = post_image(offline_client, "/v1/ai/explain", profile_type="normal").json()
    assert body["personalized_note"] is None


# ---------- /v1/ai/complete ----------
def _complete_form(**over: str) -> dict:
    form = {"system": "Kamu asisten.", "text": "Apa warnanya?", "schema": json.dumps({"type": "object"}), "max_tokens": "120"}
    form.update(over)
    return form


def test_complete_forwards_schema_and_image_and_returns_content() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/chat":
            seen.update(json.loads(request.content))
            return httpx.Response(200, json={"message": {"role": "assistant", "content": '{"ok":true}'}})
        return ollama_handler("")(request)

    for client in make_client(handler):
        body = client.post("/v1/ai/complete", data=_complete_form(), files={"image": ("s.png", GREEN_PNG, "image/png")}).json()
        assert body["content"] == '{"ok":true}'
        assert body["model"] == MODEL
    assert seen["format"] == {"type": "object"}
    assert seen["think"] is False
    assert seen["options"]["num_predict"] == 120
    assert [m["role"] for m in seen["messages"]] == ["system", "user"]
    assert seen["messages"][1]["images"], "the image is forwarded"


def test_complete_works_without_an_image() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/chat":
            assert "images" not in json.loads(request.content)["messages"][1]
            return httpx.Response(200, json={"message": {"content": "{}"}})
        return ollama_handler("")(request)

    for client in make_client(handler):
        assert client.post("/v1/ai/complete", data=_complete_form()).status_code == 200


@pytest.mark.parametrize("over", [{"schema": "bukan json"}, {"schema": "[]"}, {"max_tokens": "0"}, {"max_tokens": "5000"}, {"text": "x" * 20_001}])
def test_complete_rejects_invalid_requests(over: dict) -> None:
    for client in make_client(ollama_handler("{}")):
        response = client.post("/v1/ai/complete", data=_complete_form(**over))
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "invalid_request"


def _chat_handler(status: int = 200, content: str = "{}", error: Exception | None = None):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/chat":
            if error:
                raise error
            return httpx.Response(status, json={"message": {"content": content}})
        return ollama_handler("")(request)

    return handler


def test_complete_maps_ollama_failures() -> None:
    for client in make_client(unreachable_handler):
        response = client.post("/v1/ai/complete", data=_complete_form())
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "ai_unavailable"
    cases = [(_chat_handler(status=500), "ai_failed"), (_chat_handler(content="   "), "ai_failed"), (_chat_handler(error=httpx.ReadTimeout("slow")), "ai_timeout")]
    for handler, code in cases:
        for client in make_client(handler):
            assert client.post("/v1/ai/complete", data=_complete_form()).json()["error"]["code"] == code


def test_complete_retries_once_with_a_closed_think_block_when_a_reasoning_model_returns_nothing() -> None:
    calls: list[list[dict]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/chat":
            messages = json.loads(request.content)["messages"]
            calls.append(messages)
            content = "" if len(calls) == 1 else '{"ok":true}'
            return httpx.Response(200, json={"message": {"role": "assistant", "content": content, "thinking": "..."}})
        return ollama_handler("")(request)

    for client in make_client(handler):
        calls.clear()
        body = client.post("/v1/ai/complete", data=_complete_form()).json()
        assert body["content"] == '{"ok":true}'
        assert len(calls) == 2 and calls[1][-1] == {"role": "assistant", "content": "<think>\n\n</think>\n\n"}
