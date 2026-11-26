from __future__ import annotations

import base64
import copy
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_support import TestClient
import server
from medsim_backend.runtime import runtime
from medsim_backend.protected_images import ProtectedImages
from medsim_backend.image_assistance import POLICY, assistance_adjustment


class ImageAssistanceTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(server.app)
        self.headers = {
            "Origin": "http://localhost:5173",
            "User-Agent": "image-assistance-test",
        }
        version = server._INVESTIGATION_CASES["im-005"]["caseVersion"]
        self.attempt = self.client.post(
            "/api/attempts",
            headers=self.headers,
            json={"caseId": "im-005", "caseVersion": version},
        ).json()
        self.id = self.attempt["attemptId"]
        self.state = server._INVESTIGATION_ATTEMPTS[self.id]
        self.prefix = f"/api/attempts/{self.id}/investigations"
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        data = base64.b64decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII="
        )
        sha = hashlib.sha256(data).hexdigest()
        (self.root / f"{sha}.png").write_bytes(data)
        investigation = next(
            item
            for item in self.state["investigationCase"]["investigations"]
            if item["testId"] == "cxr"
        )
        self.report = investigation["result"]
        row = {
            "caseId": "im-005",
            "caseVersion": version,
            "investigationId": "cxr",
            "sha256": sha,
            "file": f"{sha}.png",
            "clinicalRelease": "qualified-review-approved",
            "reportSha256": hashlib.sha256(self.report.encode()).hexdigest(),
        }
        manifest = self.root / "manifest.json"
        manifest.write_text(json.dumps({"mappings": [row]}))
        self.images = ProtectedImages(manifest, self.root)
        self.patcher = patch.object(
            runtime.investigation_service, "images", self.images
        )
        self.patcher.start()

    def tearDown(self):
        self.patcher.stop()
        self.client.close()
        self.temp.cleanup()

    def post(self, path, payload):
        return self.client.post(path, headers=self.headers, json=payload)

    def order(self):
        reply = self.post(
            self.prefix + "/orders",
            {"investigationId": "cxr", "indication": "Case-specific indication"},
        )
        self.assertEqual(reply.status_code, 201)
        order_id = reply.json()["orderId"]
        self.state["orders"][order_id]["availableAt"] = 0
        self.path = f"{self.prefix}/{order_id}"
        return self.client.get(self.path, headers=self.headers).json()

    def ready(self):
        order = self.order()
        self.assertNotIn(self.report, json.dumps(order))
        self.assertNotIn("structuredResult", order["resultSnapshot"])
        self.assertIsNone(order["resultSnapshot"]["abnormal"])
        image = self.client.get(self.path + "/image", headers=self.headers)
        self.assertEqual(image.status_code, 200)
        self.assertEqual(image.headers["cache-control"], "private, no-store")
        self.assertNotIn(
            "pneumonia", image.headers.get("content-disposition", "").lower()
        )
        response = self.post(
            self.path + "/image-receipt",
            {"deliveryToken": order["image"]["deliveryToken"], "state": "ready"},
        )
        self.assertEqual(response.status_code, 200)
        return order

    def reveal(self, request="request-image-00001"):
        return self.post(
            self.path + "/explanation", {"requestId": request, "confirmed": True}
        )

    def receipt(self, request="request-image-00001"):
        return self.post(self.path + "/explanation-receipt", {"requestId": request})

    def evaluate(self):
        return self.post(
            "/api/local-ai/evaluate",
            {
                "attemptId": self.id,
                "caseId": "im-005",
                "caseVersion": self.state["caseVersion"],
            },
        )

    def test_unique_counts_cap_floor_and_earlier_policy(self):
        for count, deduction in [(0, 0), (1, 0.5), (2, 1), (6, 3), (10, 3)]:
            events = [
                {
                    "caseVersion": "1.3.0",
                    "investigationId": str(i),
                    "deliveryState": "accepted",
                    "chargeable": True,
                }
                for i in range(count)
            ]
            state = {"assistancePolicy": POLICY, "imageAssistance": events}
            result = assistance_adjustment(state, 2)
            self.assertEqual(result["deduction"], deduction)
            self.assertEqual(result["final_score"], max(0, 2 - deduction))
            self.assertEqual(result["explanation_count"], count)
            self.assertIsNone(assistance_adjustment({"imageAssistance": events}, 2))
        events.append(copy.deepcopy(events[0]))
        self.assertEqual(assistance_adjustment(state, 2)["deduction"], 3)

    def test_receipt_replay_recovery_and_evaluation_interlock(self):
        self.ready()
        reveal = self.reveal()
        self.assertEqual(reveal.status_code, 200)
        self.assertEqual(reveal.json()["explanation"], self.report)
        self.assertEqual(assistance_adjustment(self.state, 10)["deduction"], 0)
        self.assertEqual(self.evaluate().status_code, 409)
        recovered = self.client.get(
            f"/api/attempts/{self.id}/recovery", headers=self.headers
        ).json()
        self.assertEqual(
            recovered["pendingAssistanceRequestIds"], ["request-image-00001"]
        )
        self.assertNotIn(self.report, json.dumps(recovered))
        replay = self.reveal("request-image-tab-two")
        self.assertEqual(replay.json()["requestId"], "request-image-00001")
        for _ in range(2):
            self.assertEqual(self.receipt().status_code, 200)
        self.assertEqual(assistance_adjustment(self.state, 10)["deduction"], 0.5)
        self.assertEqual(len(self.state["imageAssistance"]), 1)
        self.assertEqual(
            self.reveal("request-image-refresh").json()["requestId"],
            "request-image-00001",
        )
        provider = SimpleNamespace(
            health=AsyncMock(
                return_value=SimpleNamespace(
                    state="unavailable",
                    safety_status="",
                    last_error_category="test-offline",
                    provider="test",
                    model="",
                )
            )
        )
        with patch(
            "medsim_backend.services.evaluation_service.get_local_llm_provider",
            return_value=provider,
        ):
            result = self.evaluate()
            self.assertEqual(result.status_code, 200)
        frozen = copy.deepcopy(result.json())
        self.assertEqual(frozen["image_assistance"]["deduction"], 0.5)
        evidence = copy.deepcopy(self.state["imageAssistance"])
        self.assertTrue(self.reveal("request-image-learning").json()["learningOnly"])
        self.assertEqual(self.state["imageAssistance"], evidence)
        self.assertEqual(self.state["evaluationResult"], frozen)

    def test_unopened_unloaded_cancel_and_ownership_cost_nothing(self):
        self.path = self.prefix + "/cxr"
        self.assertEqual(
            self.client.get(self.path + "/image", headers=self.headers).status_code, 404
        )
        order = self.order()
        self.assertEqual(self.reveal().status_code, 409)
        self.assertEqual(
            self.post(
                self.path + "/explanation",
                {"requestId": "request-image-cancel", "confirmed": False},
            ).status_code,
            422,
        )
        self.assertEqual(
            self.post(
                self.path + "/image-receipt",
                {"deliveryToken": order["image"]["deliveryToken"], "state": "ready"},
            ).status_code,
            409,
        )
        self.assertEqual(self.state["imageAssistance"], [])
        self.client.cookies.clear()
        self.assertEqual(
            self.client.get(self.path + "/image", headers=self.headers).status_code, 404
        )
        self.assertEqual(self.reveal().status_code, 404)

    def test_missing_corrupt_decode_and_accessibility_fallbacks_are_free(self):
        order = self.order()
        failed = self.post(
            self.path + "/image-receipt",
            {
                "deliveryToken": order["image"]["deliveryToken"],
                "state": "decode-failed",
            },
        )
        self.assertEqual(failed.status_code, 200)
        self.assertEqual(failed.json()["resultSnapshot"]["resultText"], self.report)
        self.assertEqual(self.reveal().status_code, 409)
        self.assertEqual(self.state["imageAssistance"], [])
        self.state["orders"][order["orderId"]].pop("imageFallback")
        (
            self.root / self.state["orders"][order["orderId"]]["image"]["file"]
        ).write_bytes(b"bad image")
        fallback = self.client.get(self.path, headers=self.headers).json()
        self.assertEqual(fallback["image"]["state"], "fallback")
        self.assertEqual(fallback["resultSnapshot"]["resultText"], self.report)
        self.assertEqual(self.state["imageAssistance"], [])

    def test_stale_mapping_and_unreviewed_mapping_never_release(self):
        row = next(iter(self.images.mappings.values()))
        for field, invalid in [
            ("caseVersion", "old"),
            ("reportSha256", "wrong"),
            ("clinicalRelease", "pending"),
        ]:
            value = row[field]
            row[field] = invalid
            if field == "caseVersion":
                # Registry keys alone must not lend approval to mismatched contents.
                self.assertIsNone(
                    self.images.resolve("im-005", "old", "cxr", self.report)
                )
            else:
                self.assertIsNone(
                    self.images.resolve(
                        "im-005", self.state["caseVersion"], "cxr", self.report
                    )
                )
            row[field] = value
        for case_id, target in [
            ("ent-004", "BPPV"),
            ("oph-001", "glaucoma"),
            ("allergy-001", "allergic rhinitis"),
        ]:
            version = server._INVESTIGATION_CASES[case_id]["caseVersion"]
            catalogue = self.post(
                "/api/attempts", {"caseId": case_id, "caseVersion": version}
            ).json()["investigations"]
            self.assertNotIn(target, json.dumps(catalogue))
        self.ready()
        row['clinicalRelease'] = 'revoked'
        fallback = self.client.get(self.path, headers=self.headers).json()
        self.assertEqual(fallback['image']['state'], 'fallback')
        self.assertEqual(self.state['imageAssistance'], [])

    def test_valid_presented_image_cannot_be_downgraded_to_a_free_report(self):
        order = self.ready()
        for state in ("load-failed", "decode-failed", "inaccessible"):
            response = self.post(
                self.path + "/image-receipt",
                {"deliveryToken": order["image"]["deliveryToken"], "state": state},
            )
            self.assertEqual(response.status_code, 409)
        self.assertNotIn(
            self.report,
            json.dumps(self.client.get(self.path, headers=self.headers).json()),
        )
        self.assertEqual(self.state["imageAssistance"], [])
        # An actual subsequent authorized loading attempt may genuinely fail.
        # This is a client assertion, not proof of browser rendering/perception.
        self.assertEqual(
            self.client.get(self.path + "/image", headers=self.headers).status_code, 200
        )
        retry_failure = self.post(
            self.path + "/image-receipt",
            {"deliveryToken": order["image"]["deliveryToken"], "state": "load-failed"},
        )
        self.assertEqual(retry_failure.status_code, 200)
        self.assertEqual(
            retry_failure.json()["resultSnapshot"]["resultText"], self.report
        )
        self.assertEqual(self.state["imageAssistance"], [])

    def test_aliases_share_order_and_evaluation_lock_denies_reveal(self):
        definition = next(
            item
            for item in self.state["investigationCase"]["investigations"]
            if item["testId"] == "cxr"
        )
        definition["aliases"] = ["chest-film"]
        self.ready()
        duplicate = self.post(
            self.prefix + "/orders", {"investigationId": "chest-film"}
        )
        self.assertEqual(duplicate.json()["orderId"], self.path.rsplit("/", 1)[1])
        self.state["evaluationActive"] = True
        self.assertEqual(self.reveal().status_code, 409)
        self.assertEqual(self.state["imageAssistance"], [])

    def test_ten_distinct_requests_shared_asset_and_multiple_views_charge_once_each(
        self,
    ):
        original = next(
            item
            for item in self.state["investigationCase"]["investigations"]
            if item["testId"] == "cxr"
        )
        mapping = next(iter(self.images.mappings.values()))
        for index in range(10):
            test_id = f"fixture-investigation-{index}"
            definition = {**copy.deepcopy(original), "testId": test_id}
            self.state["investigationCase"]["investigations"].append(definition)
            self.images.mappings[("im-005", self.state["caseVersion"], test_id)] = {
                **mapping,
                "investigationId": test_id,
            }
            order = self.post(
                self.prefix + "/orders",
                {"investigationId": test_id, "indication": "Fixture"},
            ).json()
            self.state["orders"][order["orderId"]]["availableAt"] = 0
            path = f"{self.prefix}/{order['orderId']}"
            order = self.client.get(path, headers=self.headers).json()
            for _ in range(2):
                self.assertEqual(
                    self.client.get(path + "/image", headers=self.headers).status_code,
                    200,
                )
            self.assertEqual(
                self.post(
                    path + "/image-receipt",
                    {
                        "deliveryToken": order["image"]["deliveryToken"],
                        "state": "ready",
                    },
                ).status_code,
                200,
            )
            request_id = f"fixture-request-{index:03}"
            self.assertEqual(
                self.post(
                    path + "/explanation", {"requestId": request_id, "confirmed": True}
                ).status_code,
                200,
            )
            for _ in range(2):
                self.assertEqual(
                    self.post(
                        path + "/explanation-receipt", {"requestId": request_id}
                    ).status_code,
                    200,
                )
            adjustment = assistance_adjustment(self.state, 1)
            self.assertEqual(adjustment["explanation_count"], index + 1)
            self.assertEqual(adjustment["deduction"], min(3, 0.5 * (index + 1)))
            self.assertGreaterEqual(adjustment["final_score"], 0)
        self.assertEqual(len(self.state["imageAssistance"]), 10)

    def test_server_asset_failure_resolves_pending_delivery_as_free_fallback(self):
        order = self.ready()
        self.assertEqual(self.reveal().status_code, 200)
        (self.root / self.state["orders"][order["orderId"]]["image"]["file"]).unlink()
        fallback = self.client.get(self.path, headers=self.headers).json()
        self.assertEqual(fallback["resultSnapshot"]["resultText"], self.report)
        self.assertEqual(self.state["imageAssistance"][0]["deliveryState"], "failed")
        self.assertEqual(self.receipt().status_code, 200)
        self.assertEqual(assistance_adjustment(self.state, 10)["deduction"], 0)
