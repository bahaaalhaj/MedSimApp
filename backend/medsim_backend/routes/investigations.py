from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.responses import Response

from ..schemas import InvestigationOrderRequest, ImageDeliveryReceipt, ImageExplanationRequest, DialogueAcknowledgement
from ..services.investigation_service import InvestigationService


def register_investigation_routes(app: FastAPI, service: InvestigationService) -> None:
    @app.post("/api/attempts/{attempt_id}/investigations/orders", status_code=201)
    def order_investigation(attempt_id: str, payload: InvestigationOrderRequest, request: Request):
        return service.order(attempt_id, payload, request)

    @app.get("/api/attempts/{attempt_id}/investigations")
    def list_investigation_orders(attempt_id: str, request: Request):
        return service.list_orders(attempt_id, request)

    @app.get("/api/attempts/{attempt_id}/investigations/{order_id}")
    def get_investigation_result(attempt_id: str, order_id: str, request: Request):
        return service.result(attempt_id, order_id, request)

    @app.get('/api/attempts/{attempt_id}/investigations/{order_id}/image')
    def get_image(attempt_id: str, order_id: str, request: Request):
        data, status = service.image_bytes(attempt_id, order_id, request)
        return Response(data, status_code=status, media_type='image/png', headers={
            'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
            'Content-Disposition': 'inline; filename="illustration.png"',
        })

    @app.post('/api/attempts/{attempt_id}/investigations/{order_id}/image-receipt')
    def image_receipt(attempt_id: str, order_id: str, payload: ImageDeliveryReceipt, request: Request):
        return service.image_receipt(attempt_id, order_id, payload, request)

    @app.post('/api/attempts/{attempt_id}/investigations/{order_id}/explanation')
    def explanation(attempt_id: str, order_id: str, payload: ImageExplanationRequest, request: Request):
        return service.explanation(attempt_id, order_id, payload, request)

    @app.post('/api/attempts/{attempt_id}/investigations/{order_id}/explanation-receipt')
    def explanation_receipt(attempt_id: str, order_id: str, payload: DialogueAcknowledgement, request: Request):
        return service.explanation_receipt(attempt_id, order_id, payload, request)
