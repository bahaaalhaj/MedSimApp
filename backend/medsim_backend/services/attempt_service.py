from __future__ import annotations

import asyncio
import copy
import secrets
import time
from typing import Any

from fastapi import HTTPException, Request

from local_ai import SAFE_UNKNOWN_RESPONSE, compose_patient_answer, opening_greeting, public_profile

from ..attempt_store import ATTEMPT_TTL_SECONDS, AttemptStore
from ..diagnostic_logging import log_event
from .investigation_service import InvestigationService
from ..grading_policy import EXAMINATION_EXCLUDED
from ..dialogue_delivery import pending_dialogue
from ..image_assistance import POLICY, pending_assistance
from ..schemas import (
    AttemptCompletionRequest,
    AttemptDiagnosisRequest,
    AttemptExaminationRequest,
    AttemptPrescriptionRequest,
    CreateClinicalAttemptRequest,
)


class AttemptService:
    """The existing in-memory attempt lifecycle and recorded action semantics."""

    examination_action_ids = {"general-observation", "record-vital-signs", "focused-examination"}

    def __init__(
        self,
        store: AttemptStore,
        investigation_cases: dict[str, dict[str, Any]],
        local_ai_cases: dict[str, dict[str, Any]],
        tts_settings: Any,
    ):
        self.store = store
        self.investigation_cases = investigation_cases
        self.local_ai_cases = local_ai_cases
        self.tts_settings = tts_settings
        self._tts_prepare_tasks: set[asyncio.Task[None]] = set()

    @staticmethod
    def safe_investigation(investigation: dict[str, Any]) -> dict[str, Any]:
        allowed = ("testId", "name", "category", "role", "availability", "reason", "turnaroundSec", "prerequisite")
        public = {key: investigation[key] for key in allowed if key in investigation}
        # Authoring rationales may name the target condition. Keep indications
        # and urgency visible without identifying the answer before assistance.
        replacements = (
            ('a typical BPPV presentation', 'the modeled brief positional symptoms'),
            ('inconsistent with BPPV', 'atypical for these symptoms'),
            ('A CBC does not diagnose glaucoma.', 'A CBC does not establish a diagnosis for this eye presentation.'),
            ('not confirmation of glaucoma', 'not to establish the diagnosis for this eye presentation'),
            ('typical seasonal allergic rhinitis', 'this seasonal symptom pattern'),
        )
        for field in ('reason', 'prerequisite'):
            if isinstance(public.get(field), str):
                for private, learner in replacements:
                    public[field] = public[field].replace(private, learner)
        return public

    def recover(self, attempt_id: str, request: Request) -> dict[str, Any]:
        """Owner-authorized learner view; never serialize an attempt/audit wholesale."""
        with self.store.transaction(request, attempt_id) as attempt:
            clinical_case = InvestigationService.case_for_attempt(attempt, self.investigation_cases)
            result = {key: copy.deepcopy(attempt.get(key)) for key in (
                'attemptId', 'caseId', 'caseVersion', 'variantSeed', 'clientAttemptId',
                'createdAt', 'expiresAt', 'patientProfile', 'examinations', 'prescriptions',
                'submittedDiagnosisId', 'completionChecks', 'evaluationActive', 'evaluationResult', 'encounterTiming',
            )}
            result['transcript'] = [{key: row.get(key) for key in ('role', 'content', 'timestampIso', 'questionSource')}
                                    for row in attempt['transcript']]
            if attempt.get('dialogueDeliveryVersion') == 1:
                for public, private in zip(result['transcript'], attempt['transcript']):
                    if private.get('requestId'):
                        public['requestId'] = private['requestId']
                result['pendingDialogueRequestIds'] = pending_dialogue(attempt)
            result['visibleAnswers'] = copy.deepcopy(attempt.get('visibleAnswers', {}))
            result['askedQuestionIds'] = list(result['visibleAnswers'])
            result['assistancePolicy'] = attempt.get('assistancePolicy')
            result['pendingAssistanceRequestIds'] = pending_assistance(attempt)
            result['imageAssistance'] = copy.deepcopy(attempt.get('imageAssistance', []))
            result['investigations'] = [self.safe_investigation(item) for item in clinical_case['investigations']]
            result['orders'] = [InvestigationService.public_order(order, include_result=order.get('releasedAt') is not None)
                                for order in attempt['orders'].values()]
            return result

    def history_payload(self, request: Request, payload: dict[str, Any]) -> dict[str, Any]:
        """Ordinary account writes persist the frozen server grade, never UI totals.

        Read/list of existing SQLite history is unchanged. Retained older active
        attempts keep their exact evaluation, including absence of new policy.
        """
        snapshot = payload.get('patientSnapshot', {})
        attempt_id = snapshot.get('investigationAttemptId')
        if not isinstance(attempt_id, str) or not attempt_id:
            raise HTTPException(409, 'A completed owner-bound server encounter is required to save history.')
        with self.store.transaction(request, attempt_id) as attempt:
            if payload.get('caseId') != attempt['caseId'] or snapshot.get('caseVersion', attempt['caseVersion']) != attempt['caseVersion']:
                raise HTTPException(409, 'Saved encounter provenance does not match the assigned case/version.')
            if not attempt.get('evaluationResult') or attempt.get('evaluationActive') or pending_assistance(attempt):
                raise HTTPException(409, 'Complete and reconcile the encounter before saving its review.')
            record = copy.deepcopy(payload)
            record['evaluation'] = copy.deepcopy(attempt['evaluationResult'])
            record['verdict'] = record['evaluation']['global_rating']
            profile = attempt['patientProfile']
            record.update(caseName=profile['displayName'], caseAge=profile['age'], caseGender=profile['gender'])
            diagnosis = record['evaluation'].get('post_submission', {}) or {}
            if diagnosis.get('correctDiagnosis'):
                record['diagnosisLabel'] = diagnosis['correctDiagnosis']['label']
            if attempt.get('assistancePolicy') == POLICY:
                record['patientSnapshot']['imageAssistance'] = copy.deepcopy(attempt.get('imageAssistance', []))
            return record

    async def prepare_case_audio(self, local_ai_case: dict[str, Any], profile: dict[str, Any]) -> None:
        if self.tts_settings.provider != "kokoro":
            return
        from tts import TTSRequest, get_tts_manager
        case_id = local_ai_case["caseId"]
        case_version = local_ai_case["caseVersion"]
        gender = str(profile.get("gender", "F"))
        is_parent = int(profile.get("age", 18)) < 14
        requests = [TTSRequest(
            text=opening_greeting(profile), case_id=case_id, case_version=case_version,
            gender=gender, is_pediatric=is_parent, is_opening_greeting=True, cacheable=True,
        ), TTSRequest(
            text=SAFE_UNKNOWN_RESPONSE, case_id=case_id, case_version=case_version,
            gender=gender, is_pediatric=is_parent, cacheable=True,
        )]
        for item in local_ai_case["patient"].get("history", [])[:3]:
            requests.append(TTSRequest(
                text=compose_patient_answer(item["answer"], item["question"], is_parent=is_parent),
                case_id=case_id, case_version=case_version, gender=gender,
                is_pediatric=is_parent, cacheable=True,
            ))
        await get_tts_manager().prepare(requests)

    def schedule_case_audio(self, local_ai_case: dict[str, Any], profile: dict[str, Any]) -> None:
        task = asyncio.create_task(self.prepare_case_audio(local_ai_case, profile))
        self._tts_prepare_tasks.add(task)
        def preparation_finished(completed: asyncio.Task[None]) -> None:
            self._tts_prepare_tasks.discard(completed)
            if not completed.cancelled():
                error = completed.exception()
                if error is not None:
                    log_event('tts-preparation-failed', category='tts-preparation-failed', error=error)
        task.add_done_callback(preparation_finished)

    async def create(self, payload: CreateClinicalAttemptRequest, request: Request) -> dict[str, Any]:
        if self.store.distributed:
            return await asyncio.to_thread(self._create, payload, request)
        return self._create(payload, request)

    def _create(self, payload: CreateClinicalAttemptRequest, request: Request) -> dict[str, Any]:
        clinical_case = self.investigation_cases.get(payload.caseId)
        if not clinical_case or clinical_case["caseVersion"] != payload.caseVersion:
            raise HTTPException(status_code=404, detail="assignable case/version not found")
        local_ai_case = self.local_ai_cases.get(payload.caseId)
        if not local_ai_case or local_ai_case["caseVersion"] != payload.caseVersion:
            raise HTTPException(status_code=404, detail="local AI case/version not found")
        try:
            profile = public_profile(local_ai_case, payload.patientProfile.model_dump() if payload.patientProfile else None)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if self.store.distributed and (payload.evidenceVersion != 2 or payload.dialogueDeliveryVersion != 1):
            raise HTTPException(422, "The demo requires server-owned evidence and dialogue receipts.")
        owner = self.store.owner(request)
        now = time.time()
        attempt_id = secrets.token_urlsafe(32)
        attempt = {
            "attemptId": attempt_id, "owner": owner, "caseId": payload.caseId,
            "caseVersion": payload.caseVersion, "createdAt": now,
            "expiresAt": now + ATTEMPT_TTL_SECONDS, "orders": {}, "orderByInvestigation": {},
            "localAiCase": copy.deepcopy(local_ai_case), "patientProfile": profile,
            "investigationCase": copy.deepcopy({key: value for key, value in clinical_case.items() if key != 'previousVersions'}),
            "patientMessages": [], "askedQuestionIds": [], "variantSeed": payload.variantSeed,
            "clientAttemptId": payload.clientAttemptId, "evidenceVersion": payload.evidenceVersion,
            "gradingPolicy": EXAMINATION_EXCLUDED,
            "assistancePolicy": POLICY, "imageAssistance": [],
            "dialogueDeliveryVersion": payload.dialogueDeliveryVersion,
            "patientRequestActive": False, "patientResponses": {},
            "transcript": [{"role": "patient", "content": opening_greeting(profile), "timestampIso": str(now), "questionSource": None}],
            "examinations": [], "treatments": [], "prescriptions": [],
            "submittedDiagnosisId": None, "completionChecks": None,
            "evaluationActive": False, "evaluationResult": None,
        }
        attempt = self.store.create(request, attempt)
        attempt_id = attempt["attemptId"]
        profile = attempt["patientProfile"]
        return {
            "attemptId": attempt_id, "caseId": payload.caseId, "caseVersion": payload.caseVersion,
            "investigations": [self.safe_investigation(item) for item in clinical_case["investigations"]],
            "openingGreeting": opening_greeting(profile), "evidenceVersion": attempt["evidenceVersion"],
        }

    def record_examination(self, attempt_id: str, payload: AttemptExaminationRequest, request: Request) -> dict[str, Any]:
        if payload.actionId not in self.examination_action_ids:
            raise HTTPException(status_code=422, detail="unknown examination action")
        with self.store.transaction(request, attempt_id) as attempt:
            self.store.assert_mutable(attempt)
            existing = next((item for item in attempt["examinations"] if item["actionId"] == payload.actionId), None)
            if existing:
                return copy.deepcopy(existing)
            item = {"actionId": payload.actionId, "performedAt": payload.performedAt, "attemptId": attempt_id}
            attempt["examinations"].append(item)
            return copy.deepcopy(item)

    def submit_diagnosis(self, attempt_id: str, payload: AttemptDiagnosisRequest, request: Request) -> dict[str, Any]:
        with self.store.transaction(request, attempt_id) as attempt:
            self.store.assert_mutable(attempt)
            case = attempt["localAiCase"]
            if payload.diagnosisId not in set(case["evaluation"].get("diagnosisOptionIds", [])):
                raise HTTPException(status_code=422, detail="diagnosis is not available for this case")
            existing = attempt.get("submittedDiagnosisId")
            if existing is not None and existing != payload.diagnosisId:
                raise HTTPException(status_code=409, detail="a diagnosis has already been submitted")
            if existing is None:
                attempt['diagnosisSubmittedAt'] = time.time()
            attempt["submittedDiagnosisId"] = payload.diagnosisId
            correct_id = case["evaluation"]["correctDiagnosisId"]
            return {"submittedDiagnosisId": payload.diagnosisId, "correctDiagnosisId": correct_id, "diagnosisWasCorrect": payload.diagnosisId == correct_id}

    def record_prescription(self, attempt_id: str, payload: AttemptPrescriptionRequest, request: Request) -> dict[str, Any]:
        with self.store.transaction(request, attempt_id) as attempt:
            self.store.assert_mutable(attempt)
            item = {"medicationId": payload.medicationId, "dose": payload.dose, "duration": payload.duration, "prescribedAt": payload.prescribedAt}
            if item not in attempt["prescriptions"]:
                if len(attempt["prescriptions"]) >= 64:
                    raise HTTPException(status_code=422, detail="prescription limit reached")
                attempt["prescriptions"].append(item)
            return copy.deepcopy(item)

    def record_completion(self, attempt_id: str, payload: AttemptCompletionRequest, request: Request) -> dict[str, Any]:
        with self.store.transaction(request, attempt_id) as attempt:
            self.store.assert_mutable(attempt)
            attempt["completionChecks"] = payload.model_dump()
            return copy.deepcopy(attempt["completionChecks"])
