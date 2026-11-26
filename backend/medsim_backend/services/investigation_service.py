from __future__ import annotations

import copy
import secrets
import time
from typing import Any

from fastapi import HTTPException, Request

from ..attempt_store import AttemptStore
from ..schemas import InvestigationOrderRequest
from ..investigation_validation import valid_result


class InvestigationService:
    """Existing order, availability, and safe result-release behavior."""

    def __init__(self, store: AttemptStore, investigation_cases: dict[str, dict[str, Any]]):
        self.store = store
        self.investigation_cases = investigation_cases

    @staticmethod
    def case_for_attempt(attempt: dict[str, Any], cases: dict[str, dict[str, Any]]) -> dict[str, Any]:
        snapshot = attempt.get('investigationCase')
        current = cases.get(attempt['caseId'])
        selected = snapshot or (current if current and current['caseVersion'] == attempt['caseVersion']
                                else (current or {}).get('previousVersions', {}).get(attempt['caseVersion']))
        if not selected or (selected['caseId'], selected['caseVersion']) != (attempt['caseId'], attempt['caseVersion']):
            raise HTTPException(409, 'The assigned case version is no longer available.')
        return selected

    @staticmethod
    def public_order(order: dict[str, Any], include_result: bool) -> dict[str, Any]:
        if order["status"] == "pending" and order["availableAt"] <= time.time():
            order["status"] = "available"
        result = {
            "orderId": order["orderId"], "investigationId": order["investigationId"],
            "orderedAt": order["orderedAt"], "availableAt": order["availableAt"], "status": order["status"],
            "indication": order["indication"], "statusDetail": order.get("statusDetail"),
            "statusReason": "pending" if order["status"] == "pending" else order.get("statusReason") if order["status"] == "unavailable" else None,
        }
        if include_result and order["status"] == "available":
            snapshot = order.get("resultSnapshot")
            if not isinstance(snapshot, dict) or not valid_result(snapshot.get("structuredResult")):
                result.update(status="error", statusReason="technical-failure",
                              statusDetail="Report data is invalid or incomplete. Retry loading; your encounter is preserved.")
                return result
            result["resultSnapshot"] = copy.deepcopy(order["resultSnapshot"])
            result["statusReason"] = None
        return result

    def order(self, attempt_id: str, payload: InvestigationOrderRequest, request: Request) -> dict[str, Any]:
        with self.store.transaction(request, attempt_id) as attempt:
            existing_id = attempt["orderByInvestigation"].get(payload.investigationId)
            if existing_id:
                return self.public_order(attempt["orders"][existing_id], include_result=False)
            self.store.assert_mutable(attempt)
            clinical_case = self.case_for_attempt(attempt, self.investigation_cases)
            investigation = next((item for item in clinical_case["investigations"] if item["testId"] == payload.investigationId), None)
            if not investigation:
                raise HTTPException(status_code=404, detail="investigation is not available for this case")
            now = time.time()
            orderable = investigation["availability"] in {"available-if-ordered", "result-available"} or (
                investigation["availability"] == "conditional" and bool(payload.indication.strip()) and investigation.get("structuredResult") is not None
            )
            if orderable and not valid_result(investigation.get("structuredResult")):
                raise HTTPException(503, "Investigation report data is invalid or incomplete. No result was generated.")
            reason = (None if orderable else 'indication-required'
                      if investigation['availability'] == 'conditional' and not payload.indication.strip()
                      else 'not-indicated' if investigation['availability'] == 'not-indicated'
                      else 'not-modeled')
            order = {
                "orderId": secrets.token_urlsafe(24), "investigationId": payload.investigationId, "indication": payload.indication[:500],
                "orderedAt": now,
                "availableAt": now + min(2.0, max(0.05, float(investigation.get("turnaroundSec", 30)) / 100.0)) if orderable else now,
                "status": "pending" if orderable else "unavailable",
                "resultSnapshot": copy.deepcopy({
                    "investigationId": investigation["testId"], "name": investigation["name"], "category": investigation["category"],
                    "structuredResult": investigation.get("structuredResult"), "resultText": investigation.get("result", ""),
                    "abnormal": investigation.get("abnormal"), "verificationStatus": investigation.get("verificationStatus"),
                    "scoreable": investigation.get("scoreable", False),
                }) if orderable else None,
                "releasedAt": None,
                "statusReason": "pending" if orderable else reason,
                "statusDetail": {
                    'indication-required': 'A documented indication is required for this conditional investigation.',
                    'not-indicated': 'This investigation is not indicated within the defined scenario; no result was generated.',
                    'not-modeled': 'No result is modeled in this case version. This is a content limitation, not a clinical judgment.',
                }.get(reason),
            }
            attempt["orders"][order["orderId"]] = order
            attempt["orderByInvestigation"][payload.investigationId] = order["orderId"]
            return self.public_order(order, include_result=False)

    def list_orders(self, attempt_id: str, request: Request) -> list[dict[str, Any]]:
        with self.store.transaction(request, attempt_id) as attempt:
            return [self.public_order(order, include_result=False) for order in attempt["orders"].values()]

    def result(self, attempt_id: str, order_id: str, request: Request) -> dict[str, Any]:
        with self.store.transaction(request, attempt_id) as attempt:
            order = attempt["orders"].get(order_id)
            if not order:
                raise HTTPException(status_code=404, detail="investigation order not found")
            result = self.public_order(order, include_result=True)
            if order["status"] == "available" and result.get("resultSnapshot") is not None and order.get("releasedAt") is None:
                self.store.assert_mutable(attempt)
                order["releasedAt"] = time.time()
            return result
