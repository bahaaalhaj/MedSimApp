"""Released assets only. Authoring metadata and unreleased originals stay private."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = ROOT / 'docs/generated/image-release-manifest.server.json'
ASSET_ROOT = ROOT / 'docs/generated/private-images'
APPROVED_RELEASES = {'qualified-review-approved', 'owner-confirmed-clinical-review-approved'}


class ProtectedImages:
    def __init__(self, manifest: Path = MANIFEST, root: Path = ASSET_ROOT):
        self.root = root.resolve()
        # Missing releases fail closed without breaking ordinary written reports.
        data = json.loads(manifest.read_text(encoding='utf-8')) if manifest.is_file() else {'mappings': []}
        self.mappings = {(row['caseId'], row['caseVersion'], row['investigationId']): row for row in data['mappings']}

    def resolve(self, case_id: str, version: str, test_id: str, report: str) -> dict[str, Any] | None:
        row = self.mappings.get((case_id, version, test_id))
        if not row or (row.get('caseId'), row.get('caseVersion'), row.get('investigationId')) != (case_id, version, test_id) or row.get('clinicalRelease') not in APPROVED_RELEASES or row.get('reportSha256') != hashlib.sha256(report.encode()).hexdigest():
            return None
        return row.copy()

    def read(self, row: dict[str, Any]) -> bytes:
        current = self.mappings.get((row.get('caseId'), row.get('caseVersion'), row.get('investigationId')))
        if not current or current.get('clinicalRelease') not in APPROVED_RELEASES or any(current.get(field) != row.get(field) for field in ('sha256', 'reportSha256', 'file', 'clinicalRelease', 'reviewId')):
            raise ValueError('Protected image release is no longer available')
        name = row.get('file', '')
        if not re.fullmatch(r'[a-f0-9]{64}\.png', name):
            raise ValueError('Invalid protected asset path')
        path = (self.root / name).resolve()
        if path.parent != self.root:
            raise ValueError('Invalid protected asset path')
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != row['sha256'] or not data.startswith(b'\x89PNG\r\n\x1a\n'):
            raise ValueError('Protected image integrity failure')
        return data
