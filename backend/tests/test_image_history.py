from __future__ import annotations

import copy
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fastapi import FastAPI
from slowapi import Limiter
from slowapi.util import get_remote_address
from test_support import TestClient
from auth_system import AuthApi, AuthRepository, AuthSettings, build_auth_router
from medsim_backend.attempt_store import AttemptStore
from medsim_backend.image_assistance import POLICY, assistance_adjustment
from medsim_backend.services.attempt_service import AttemptService


class FrozenImageHistoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.database = Path(self.temp.name) / "history.sqlite3"
        self.auth = AuthApi(AuthSettings(self.database, False, "lax", None, 24, 30))
        self.user = self.auth.service.create_user(
            "Test Learner",
            "image-history@example.test",
            "Synthetic-fixture-password-123",
        )
        token, _ = self.auth.service.issue_session(self.user["id"], False)
        self.store = AttemptStore(self.auth)
        self.service = AttemptService(
            self.store, {}, {}, SimpleNamespace(provider="disabled")
        )
        app = FastAPI()
        app.include_router(
            build_auth_router(
                self.auth,
                Limiter(key_func=get_remote_address),
                encounter_authority=self.service.history_payload,
            )
        )
        self.client = TestClient(app)
        self.client.cookies.set(self.auth.SESSION_COOKIE, token)
        self.client.cookies.set(self.auth.CSRF_COOKIE, "fixture-csrf")
        self.headers = {"x-csrf-token": "fixture-csrf"}
        self.attempt_id = "fixture-image-history-attempt-0001"
        event = {
            "schemaVersion": "1.0.0",
            "policy": POLICY,
            "requestId": "history-explanation-0001",
            "caseId": "fixture",
            "caseVersion": "1.3.0",
            "investigationId": "cxr",
            "requestedAt": 1,
            "deliveryState": "accepted",
            "acceptedAt": 2,
            "chargeable": True,
        }
        self.state = {
            "attemptId": self.attempt_id,
            "owner": "user:" + self.user["id"],
            "caseId": "fixture",
            "caseVersion": "1.3.0",
            "createdAt": time.time(),
            "expiresAt": time.time() + 21600,
            "patientProfile": {
                "displayName": "Assigned Synthetic Patient",
                "age": 47,
                "gender": "F",
            },
            "assistancePolicy": POLICY,
            "imageAssistance": [event],
            "evaluationActive": False,
        }
        self.state["evaluationResult"] = {
            "global_rating": "good",
            "domain_scores": {
                "data_gathering": {"raw": 30, "max": 50},
                "clinical_management": {"raw": 30, "max": 35},
                "interpersonal": {"raw": 0, "max": 0},
            },
            "image_assistance": assistance_adjustment(self.state, 60),
        }
        self.store.attempts[self.attempt_id] = self.state
        self.payload = {
            "caseId": "fixture",
            "caseName": "Client replacement",
            "caseAge": 12,
            "caseGender": "M",
            "diagnosisLabel": "Synthetic fixture",
            "verdict": "excellent",
            "evaluation": {"forged": True},
            "patientSnapshot": {
                "caseVersion": "1.3.0",
                "investigationAttemptId": self.attempt_id,
                "imageAssistance": [],
            },
        }

    def tearDown(self):
        self.client.close()
        self.temp.cleanup()

    def save(self, payload=None):
        return self.client.post(
            "/api/progress/encounters",
            headers=self.headers,
            json=payload or self.payload,
        )

    def test_sqlite_round_trip_uses_frozen_owner_evaluation_and_original_assistance(
        self,
    ):
        frozen = copy.deepcopy(self.state["evaluationResult"])
        response = self.save()
        self.assertEqual(response.status_code, 201, response.text)
        saved = response.json()
        self.assertEqual(saved["evaluation"], frozen)
        self.assertEqual(saved["verdict"], "good")
        self.assertEqual(saved["caseName"], "Assigned Synthetic Patient")
        self.assertEqual(
            saved["patientSnapshot"]["imageAssistance"], self.state["imageAssistance"]
        )
        repository = AuthRepository(self.database)
        self.assertEqual(repository.get_encounter(self.user["id"], saved["id"]), saved)
        self.payload["evaluation"] = {
            "image_assistance": {"deduction": 0, "final_score": 85}
        }
        self.assertEqual(self.save().json(), saved)
        self.assertEqual(self.state["evaluationResult"], frozen)

    def test_owner_version_missing_attempt_and_unresolved_delivery_fail_closed(self):
        self.state["owner"] = "user:another-owner"
        self.assertEqual(self.save().status_code, 404)
        self.state["owner"] = "user:" + self.user["id"]
        wrong = copy.deepcopy(self.payload)
        wrong["patientSnapshot"]["caseVersion"] = "1.1.0"
        self.assertEqual(self.save(wrong).status_code, 409)
        missing = copy.deepcopy(self.payload)
        missing["patientSnapshot"].pop("investigationAttemptId")
        self.assertEqual(self.save(missing).status_code, 409)
        self.state["imageAssistance"][0]["deliveryState"] = "pending"
        self.assertEqual(self.save().status_code, 409)
        self.assertEqual(
            self.auth.service.repository.list_encounters(self.user["id"]), []
        )

    def test_earlier_policy_is_saved_exactly_and_existing_history_survives_expiry(self):
        self.state.pop("assistancePolicy")
        original = {
            "global_rating": "satisfactory",
            "domain_scores": {
                "data_gathering": {"raw": 40, "max": 65},
                "clinical_management": {"raw": 30, "max": 35},
                "interpersonal": {"raw": 0, "max": 0},
            },
        }
        self.state["evaluationResult"] = original
        response = self.save()
        self.assertEqual(response.status_code, 201)
        saved = response.json()
        self.assertEqual(saved["evaluation"], original)
        self.state["expiresAt"] = 0
        loaded = self.client.get("/api/progress/encounters/" + saved["id"])
        self.assertEqual(loaded.json()["evaluation"], original)
