"""Mkulima AI: admin-only PDF ingestion, retrieval, validated citations and the public ask endpoint.

Embeddings and the agent are faked, so no OpenAI request is made."""
import hashlib
import math
import unittest
from array import array
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.core.config import settings
from app.data_access.database import database
from app.main import app
from app.mkulima import assistant, knowledge


def make_pdf(*pages: str) -> bytes:
    """A minimal valid PDF with one line of Helvetica text per page."""
    objects = ["<< /Type /Catalog /Pages 2 0 R >>", ""]
    kids = []
    for text in pages:
        stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode()
        page_id, content_id = len(objects) + 1, len(objects) + 2
        kids.append(f"{page_id} 0 R")
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {content_id} 0 R "
                       f"/Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>")
        objects.append(f"<< /Length {len(stream)} >>\nstream\n{stream.decode()}\nendstream")
    objects[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>"
    output, offsets = b"%PDF-1.4\n", []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(output))
        output += f"{number} 0 obj\n{body}\nendobj\n".encode()
    xref = len(output)
    output += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    output += "".join(f"{offset:010d} 00000 n \n" for offset in offsets).encode()
    output += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF".encode()
    return output


def fake_embed(texts: list[str]) -> list[array]:
    """Bag-of-words hashing: texts sharing words point in similar directions."""
    vectors = []
    for text in texts:
        vector = [0.0] * 64
        for word in text.lower().split():
            vector[hashlib.md5(word.strip(".,?").encode()).digest()[0] % 64] += 1
        norm = math.sqrt(sum(value * value for value in vector)) or 1.0
        vectors.append(array("f", (value / norm for value in vector)))
    return vectors


METADATA = {"title": "Maize pest guide", "source_name": "Demo extension notes", "source_date": "2025-03",
            "coverage": "Nakuru County", "evidence_status": "simulated"}


class MkulimaTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        config = replace(settings, env="test", load_demo_seed=False, openai_api_key="test-key",
                         database_url=f"sqlite:///{Path(directory.name) / 'mkulima.db'}")
        for target in ("app.data_access.database.settings", "app.mkulima.knowledge.settings", "app.mkulima.assistant.settings"):
            self.enterContext(patch(target, config))
        self.enterContext(patch("app.api.v1.user_plans.settings", replace(config, frontend_url="http://localhost:3000")))
        self.enterContext(patch("app.mkulima.knowledge.embed", fake_embed))
        assistant._recent.clear()
        self.enterContext(TestClient(app))
        self.admin = self.account("Officer", "officer@example.invalid", admin=True)
        self.farmer = self.account("Wanjiku", "wanjiku@example.invalid")

    def account(self, name, email, admin=False):
        client = TestClient(app)
        self.addCleanup(client.close)
        response = client.post("/api/v1/auth/register", json={"name": name, "email": email,
            "password": "mkulima-test-123", "password_confirmation": "mkulima-test-123"})
        self.assertEqual(response.status_code, 201, response.text)
        if admin:
            with database() as connection:
                connection.execute("UPDATE users SET role='admin' WHERE email=?", (email,))
        return client

    def upload(self, client, pdf: bytes, **overrides):
        return client.post("/api/v1/mkulima/documents", data={**METADATA, **overrides},
                           files={"file": ("guide.pdf", pdf, "application/pdf")})

    def test_admin_uploads_lists_searches_and_deletes(self):
        pdf = make_pdf("Fall armyworm eats maize leaves in the whorl.", "Weed maize twice before tasselling.")
        document = self.upload(self.admin, pdf).json()
        self.assertEqual((document["pages"], document["chunk_count"], document["evidence_status"]), (2, 2, "simulated"))
        self.assertEqual([item["id"] for item in self.admin.get("/api/v1/mkulima/documents").json()], [document["id"]])

        hits = knowledge.search("armyworm on maize leaves")
        self.assertEqual((hits[0]["page"], hits[0]["title"]), (1, "Maize pest guide"))
        self.assertIn("armyworm", hits[0]["content"])

        self.assertEqual(self.admin.delete(f"/api/v1/mkulima/documents/{document['id']}").status_code, 204)
        self.assertEqual(knowledge.search("armyworm"), [])
        with database() as connection:
            self.assertEqual(connection.execute("SELECT COUNT(*) AS n FROM mkulima_chunks").fetchone()["n"], 0)
        self.assertEqual(self.admin.delete(f"/api/v1/mkulima/documents/{document['id']}").status_code, 404)

    def test_only_admins_manage_knowledge(self):
        self.assertEqual(self.farmer.get("/api/v1/mkulima/documents").status_code, 403)
        self.assertEqual(self.upload(self.farmer, make_pdf("Some text here for the guide.")).status_code, 403)
        self.assertEqual(TestClient(app).get("/api/v1/mkulima/documents").status_code, 401)

    def test_rejects_non_pdf_textless_pdf_and_bad_status(self):
        self.assertEqual(self.upload(self.admin, b"not a pdf").status_code, 422)
        self.assertIn("No text", self.upload(self.admin, make_pdf("")).json()["detail"])
        self.assertEqual(self.upload(self.admin, make_pdf("Valid text for the guide."), evidence_status="official").status_code, 422)

    def test_chunks_long_pages_with_overlap_and_page_numbers(self):
        long_page = " ".join(f"word{index}" for index in range(1500))
        chunks = knowledge.chunk_pages(["short page text here", long_page])
        self.assertEqual(chunks[0], (1, "short page text here"))
        self.assertTrue(all(page == 2 and len(text) <= knowledge.CHUNK_CHARS for page, text in chunks[1:]))
        self.assertGreater(len(chunks), 3)
        self.assertIn(chunks[1][1].split()[-1], chunks[2][1].split())  # overlap carries the boundary forward

    def test_ask_cites_only_retrieved_passages(self):
        self.upload(self.admin, make_pdf("Fall armyworm eats maize leaves in the whorl."))

        async def fake_agent(messages, lookup):
            self.assertEqual(messages[-1], {"role": "user", "content": "What eats maize leaves?"})
            self.assertEqual(messages[0]["role"], "user")
            hits = lookup("maize leaves armyworm")
            return assistant._AgentAnswer(answer="Fall armyworm (simulated source).", found_in_knowledge=True,
                                          source_ids=[hits[0]["id"], 9999], location=None, season=None)

        with patch("app.mkulima.assistant._run_agent", fake_agent):
            response = TestClient(app).post("/api/v1/mkulima/ask", json={
                "question": "What eats maize leaves?", "history": [{"role": "user", "content": "Hello"},
                                                                    {"role": "assistant", "content": "Hi, ask me."}]})
        body = response.json()
        self.assertEqual(response.status_code, 200, body)
        self.assertTrue(body["found_in_knowledge"])
        self.assertEqual([(source["title"], source["page"], source["evidence_status"]) for source in body["sources"]],
                         [("Maize pest guide", 1, "simulated")])
        self.assertIsNone(body["location"])
        self.assertIn("not a substitute", body["disclaimer"])

    def test_uncited_answer_is_not_marked_as_from_knowledge(self):
        async def fake_agent(messages, lookup):
            return assistant._AgentAnswer(answer="I could not find that.", found_in_knowledge=True,
                                          source_ids=[1], location="Kisumu", season=None)

        with patch("app.mkulima.assistant._run_agent", fake_agent):
            body = TestClient(app).post("/api/v1/mkulima/ask", json={"question": "When do I plant rice?"}).json()
        self.assertFalse(body["found_in_knowledge"])
        self.assertEqual((body["sources"], body["location"]), ([], "Kisumu"))

    def test_ask_needs_api_key_and_is_rate_limited(self):
        with patch("app.mkulima.knowledge.settings", replace(settings, openai_api_key=None)):
            self.assertEqual(TestClient(app).post("/api/v1/mkulima/ask", json={"question": "Hello?"}).status_code, 503)
        assistant._recent.clear()

        async def fake_agent(messages, lookup):
            return assistant._AgentAnswer(answer="ok", found_in_knowledge=False, source_ids=[], location=None, season=None)

        client = TestClient(app)
        with patch("app.mkulima.assistant._run_agent", fake_agent):
            codes = [client.post("/api/v1/mkulima/ask", json={"question": "Hello?"}).status_code
                     for _ in range(assistant.RATE_LIMIT + 1)]
        self.assertEqual((codes.count(200), codes[-1]), (assistant.RATE_LIMIT, 429))

    def test_agent_failure_returns_502(self):
        async def broken(messages, lookup):
            raise RuntimeError("model down")

        with patch("app.mkulima.assistant._run_agent", broken):
            response = TestClient(app).post("/api/v1/mkulima/ask", json={"question": "Hello?"})
        self.assertEqual(response.status_code, 502)


if __name__ == "__main__":
    unittest.main()
