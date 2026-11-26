from __future__ import annotations

import copy
import secrets
import time
from typing import Any

from fastapi import HTTPException, Request

from ..attempt_store import AttemptStore
from ..schemas import InvestigationOrderRequest
from ..investigation_validation import valid_result
from ..protected_images import ProtectedImages
from ..image_assistance import POLICY, assistance_adjustment
from ..schemas import ImageDeliveryReceipt, ImageExplanationRequest, DialogueAcknowledgement


class InvestigationService:
    """Existing order, availability, and safe result-release behavior."""

    def __init__(self, store: AttemptStore, investigation_cases: dict[str, dict[str, Any]]):
        self.store = store
        self.investigation_cases = investigation_cases
        self.images = ProtectedImages()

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
            if order.get('image'):
                result['image'] = {'state': 'fallback' if order.get('imageFallback') else 'released',
                    'deliveryToken': order['imageDeliveryToken'], 'deliveryState': order.get('imageDeliveryState'),
                    'explanationRevealed': bool(order.get('explanationAccepted')),
                    'pendingRequestId': order.get('explanationPendingRequestId'),
                    'explanationCount': order.get('imageAssistanceCount', 0), 'deduction': order.get('imageAssistanceDeduction', 0),
                    'disclosure': 'AI-generated educational illustration, not a real patient study.'}
                if not order.get('imageFallback') and not order.get('explanationAccepted'):
                    # Neither DOM, initial JSON, abnormality colour nor recovery may disclose the report.
                    result['resultSnapshot'] = {key: value for key, value in result['resultSnapshot'].items()
                        if key not in {'structuredResult', 'resultText', 'abnormal'}}
                    result['resultSnapshot'].update(resultText='', abnormal=None)
        return result

    def order(self, attempt_id: str, payload: InvestigationOrderRequest, request: Request) -> dict[str, Any]:
        with self.store.transaction(request, attempt_id) as attempt:
            clinical_case = self.case_for_attempt(attempt, self.investigation_cases)
            investigation = next((item for item in clinical_case['investigations'] if payload.investigationId == item['testId'] or payload.investigationId in item.get('aliases', [])), None)
            canonical_id = investigation['testId'] if investigation else payload.investigationId
            existing_id = attempt["orderByInvestigation"].get(canonical_id)
            if existing_id:
                return self.public_order(attempt["orders"][existing_id], include_result=False)
            self.store.assert_mutable(attempt)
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
                "orderId": secrets.token_urlsafe(24), "investigationId": canonical_id, "indication": payload.indication[:500],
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
            image = self.images.resolve(attempt['caseId'], attempt['caseVersion'], canonical_id, investigation.get('result', '')) if orderable and attempt.get('assistancePolicy') == POLICY else None
            if image:
                order.update(image=image, imageDeliveryToken=secrets.token_urlsafe(24))
                summary = assistance_adjustment(attempt, 0)
                order.update(imageAssistanceCount=summary['explanation_count'], imageAssistanceDeduction=summary['deduction'])
            attempt["orders"][order["orderId"]] = order
            attempt["orderByInvestigation"][canonical_id] = order["orderId"]
            return self.public_order(order, include_result=False)

    def list_orders(self, attempt_id: str, request: Request) -> list[dict[str, Any]]:
        with self.store.transaction(request, attempt_id) as attempt:
            return [self.public_order(order, include_result=False) for order in attempt["orders"].values()]

    def result(self, attempt_id: str, order_id: str, request: Request) -> dict[str, Any]:
        with self.store.transaction(request, attempt_id) as attempt:
            order = attempt["orders"].get(order_id)
            if not order:
                raise HTTPException(status_code=404, detail="investigation order not found")
            if order.get('image') and not order.get('imageFallback'):
                try:
                    self.images.read(order['image'])
                except (OSError, ValueError):
                    order['imageFallback'] = 'protected-image-unavailable'
                    self.fail_pending_image(attempt, order)
            result = self.public_order(order, include_result=True)
            if order["status"] == "available" and result.get("resultSnapshot") is not None and order.get("releasedAt") is None:
                self.store.assert_mutable(attempt)
                order["releasedAt"] = time.time()
            return result

    @staticmethod
    def fail_pending_image(attempt: dict[str, Any], order: dict[str, Any]) -> None:
        """Confirmed server-side asset failure resolves undelivered assistance free."""
        for event in attempt.get('imageAssistance', []):
            if event['requestId'] == order.get('explanationPendingRequestId') and event['deliveryState'] == 'pending':
                event.update(deliveryState='failed', chargeable=False, failureReason='protected-image-unavailable')
                order.pop('explanationPendingRequestId', None)

    @staticmethod
    def ready_order(attempt: dict[str, Any], order_id: str) -> dict[str, Any]:
        order = attempt['orders'].get(order_id)
        if not order or not order.get('image') or not order.get('releasedAt') or order['availableAt'] > time.time():
            raise HTTPException(404, 'No released image for this completed, opened investigation.')
        return order

    def image_bytes(self, attempt_id: str, order_id: str, request: Request) -> tuple[bytes, int]:
        with self.store.transaction(request, attempt_id) as attempt:
            order = self.ready_order(attempt, order_id)
            try:
                data = self.images.read(order['image'])
            except (OSError, ValueError):
                order['imageFallback'] = 'protected-image-unavailable'
                self.fail_pending_image(attempt, order)
                return b'', 410
            order['imageServedToken'] = order['imageDeliveryToken']
            if not attempt.get('evaluationResult') and not order.get('explanationPendingRequestId') and not order.get('explanationAccepted'):
                order['imageDeliveryState'] = 'loading'
            return data, 200

    def image_receipt(self, attempt_id: str, order_id: str, payload: ImageDeliveryReceipt, request: Request) -> dict[str, Any]:
        with self.store.transaction(request, attempt_id) as attempt:
            order = self.ready_order(attempt, order_id)
            if payload.deliveryToken != order.get('imageDeliveryToken') or (payload.state == 'ready' and payload.deliveryToken != order.get('imageServedToken')):
                raise HTTPException(409, 'Load the authorized image before acknowledging its presentation.')
            if not attempt.get('evaluationResult') and order.get('imageDeliveryState') == 'ready' and not order.get('imageFallback') and payload.state != 'ready':
                raise HTTPException(409, 'This image was already accepted as accessible. A written explanation requires the assistance workflow.')
            if order.get('explanationPendingRequestId') and payload.state != 'ready':
                raise HTTPException(409, 'Reconcile the pending explanation before changing image presentation.')
            if attempt.get('evaluationResult') and payload.state != 'ready':
                learning_order = copy.deepcopy(order)
                learning_order['imageFallback'] = payload.state
                return self.public_order(learning_order, include_result=True)
            if not attempt.get('evaluationResult'):
                if attempt.get('evaluationActive'):
                    raise HTTPException(409, 'Evaluation is in progress.')
                order['imageDeliveryState'] = payload.state
                if payload.state != 'ready':
                    order['imageFallback'] = payload.state
            return self.public_order(order, include_result=True)

    def explanation(self, attempt_id: str, order_id: str, payload: ImageExplanationRequest, request: Request) -> dict[str, Any]:
        with self.store.transaction(request, attempt_id) as attempt:
            order = self.ready_order(attempt, order_id)
            if attempt.get('evaluationResult'):
                return {'requestId': payload.requestId, 'explanation': order['resultSnapshot']['resultText'], 'learningOnly': True}
            if attempt.get('evaluationActive'):
                raise HTTPException(409, 'Evaluation is in progress.')
            try:
                self.images.read(order['image'])
            except (OSError, ValueError):
                order['imageFallback'] = 'protected-image-unavailable'
                self.fail_pending_image(attempt, order)
                return {'requestId': payload.requestId, 'explanation': order['resultSnapshot']['resultText'], 'learningOnly': True}
            if order.get('imageFallback') or order.get('imageDeliveryState') != 'ready':
                raise HTTPException(409, 'Image assistance requires a successfully loaded, accessible image. Written fallback is free.')
            events = attempt.setdefault('imageAssistance', [])
            existing_request = next((event for event in events if event['requestId'] == payload.requestId), None)
            if existing_request and existing_request['investigationId'] != order['investigationId']:
                raise HTTPException(409, 'Explanation request ID belongs to another investigation.')
            event = next((event for event in events if event['investigationId'] == order['investigationId'] and event['caseVersion'] == attempt['caseVersion']), None)
            if event is None:
                event = {'schemaVersion': '1.0.0', 'policy': POLICY, 'requestId': payload.requestId,
                         'caseId': attempt['caseId'], 'caseVersion': attempt['caseVersion'],
                         'investigationId': order['investigationId'], 'requestedAt': time.time(),
                         'deliveryState': 'pending', 'acceptedAt': None, 'chargeable': True}
                events.append(event)
                order['explanationPendingRequestId'] = event['requestId']
            return {'requestId': event['requestId'], 'explanation': order['resultSnapshot']['resultText'], 'learningOnly': False}

    def explanation_receipt(self, attempt_id: str, order_id: str, payload: DialogueAcknowledgement, request: Request) -> dict[str, Any]:
        with self.store.transaction(request, attempt_id) as attempt:
            order = self.ready_order(attempt, order_id)
            event = next((event for event in attempt.get('imageAssistance', []) if event['requestId'] == payload.requestId and event['investigationId'] == order['investigationId']), None)
            if not event:
                raise HTTPException(404, 'Explanation delivery not found.')
            if event['deliveryState'] == 'failed':
                return self.public_order(order, include_result=True)
            if event['deliveryState'] != 'accepted':
                if attempt.get('evaluationActive') or attempt.get('evaluationResult'):
                    raise HTTPException(409, 'Evaluation has frozen this encounter.')
                try:
                    self.images.read(order['image'])
                except (OSError, ValueError):
                    order['imageFallback'] = 'protected-image-unavailable'
                    self.fail_pending_image(attempt, order)
                    return self.public_order(order, include_result=True)
                event.update(deliveryState='accepted', acceptedAt=time.time())
                order['explanationAccepted'] = True
                order.pop('explanationPendingRequestId', None)
                summary = assistance_adjustment(attempt, 0)
                for item in attempt['orders'].values():
                    if item.get('image'):
                        item.update(imageAssistanceCount=summary['explanation_count'], imageAssistanceDeduction=summary['deduction'])
            return self.public_order(order, include_result=True)
