"""Versioned formative adjustment; accepted text is not proof of reading."""
from __future__ import annotations

import copy
from typing import Any

POLICY = 'image-explanation-assistance-v1'


def pending_assistance(attempt: dict[str, Any]) -> list[str]:
    return [event['requestId'] for event in attempt.get('imageAssistance', [])
            if event['deliveryState'] == 'pending']


def assistance_adjustment(attempt: dict[str, Any], base: float) -> dict[str, Any] | None:
    if attempt.get('assistancePolicy') != POLICY:
        return None
    events = [copy.deepcopy(event) for event in attempt.get('imageAssistance', [])
              if event['deliveryState'] == 'accepted']
    keys = {(event['caseVersion'], event['investigationId']) for event in events if event['chargeable']}
    deduction = min(3.0, 0.5 * len(keys))
    return {'policy': POLICY, 'base_score': base, 'explanation_count': len(keys),
            'deduction': deduction, 'final_score': max(0.0, base - deduction),
            'maximum': 85, 'events': events}
