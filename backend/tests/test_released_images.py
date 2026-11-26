"""Real deployed originals: exact mapping integrity, response size and owner privacy."""
from __future__ import annotations

import hashlib
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_support import TestClient
import server
from medsim_backend.protected_images import ProtectedImages, ROOT


class ReleasedImageTests(unittest.TestCase):
    def test_all_released_originals_match_current_reports_and_response_size_gate(self):
        images = ProtectedImages()
        self.assertEqual(len(images.mappings), 52)
        unique = set()
        for (case_id, version, test_id), mapping in images.mappings.items():
            case = server._INVESTIGATION_CASES[case_id]
            self.assertEqual(case['caseVersion'], version)
            investigation = next(row for row in case['investigations'] if row['testId'] == test_id)
            self.assertIn(investigation['availability'], {'available-if-ordered', 'result-available', 'conditional'})
            self.assertIsNotNone(investigation['structuredResult'])
            resolved = images.resolve(case_id, version, test_id, investigation['result'])
            self.assertEqual(resolved, mapping)
            data = images.read(resolved)
            self.assertEqual(hashlib.sha256(data).hexdigest(), mapping['sha256'])
            self.assertEqual(len(data), mapping['bytes'])
            self.assertLessEqual(4 * ((len(data) + 2) // 3), 4_000_000)
            self.assertEqual(mapping['clinicalRelease'], 'owner-confirmed-clinical-review-approved')
            self.assertEqual(mapping['evidenceType'], 'project-owner-conversation-confirmation')
            unique.add(mapping['sha256'])
        self.assertEqual(len(unique), 47)
        packaged = {path.stem for path in (ROOT / 'docs/generated/private-images').glob('*.png')}
        self.assertEqual(packaged, unique)
        authoring = json.loads((ROOT / 'src/clinical/image-assets.json').read_text(encoding='utf-8'))
        drafts = [row for row in authoring['mappings'] if row['report_state'] == 'inactive-draft-report']
        self.assertEqual(len(drafts), 9)
        for row in drafts:
            self.assertEqual(row['imageReviewApproval']['decision'], 'approved')
            self.assertNotIn(row['image_sha256'], unique)
            self.assertNotIn('releaseApproval', row)

    def test_actual_image_route_is_private_redacted_and_owner_bound(self):
        headers = {'Origin': 'http://localhost:5173', 'User-Agent': 'released-image-owner-test'}
        with TestClient(server.app) as client:
            version = server._INVESTIGATION_CASES['im-005']['caseVersion']
            attempt = client.post('/api/attempts', headers=headers, json={'caseId': 'im-005', 'caseVersion': version}).json()
            prefix = f"/api/attempts/{attempt['attemptId']}/investigations"
            response = client.post(prefix + '/orders', headers=headers, json={'investigationId': 'cxr'})
            self.assertEqual(response.status_code, 201)
            order_id = response.json()['orderId']
            path = f'{prefix}/{order_id}'
            self.assertEqual(client.get(path + '/image', headers=headers).status_code, 404)
            server._INVESTIGATION_ATTEMPTS[attempt['attemptId']]['orders'][order_id]['availableAt'] = 0
            order = client.get(path, headers=headers).json()
            self.assertEqual(order['resultSnapshot']['resultText'], '')
            self.assertIsNone(order['resultSnapshot']['abnormal'])
            self.assertNotIn('structuredResult', order['resultSnapshot'])
            image = client.get(path + '/image', headers=headers)
            self.assertEqual(image.status_code, 200)
            self.assertTrue(image.content.startswith(b'\x89PNG\r\n\x1a\n'))
            self.assertEqual(image.headers['cache-control'], 'private, no-store')
            self.assertEqual(image.headers['x-content-type-options'], 'nosniff')
            self.assertEqual(image.headers['content-disposition'], 'inline; filename="illustration.png"')
            self.assertLessEqual(4 * ((len(image.content) + 2) // 3), 4_000_000)
            for private in ['/docs/generated/image-release-manifest.server.json', '/docs/generated/private-images/' + next(iter(ProtectedImages().mappings.values()))['file'], '/src/clinical/image-assets.json']:
                self.assertEqual(client.get(private, headers=headers).status_code, 404)
            client.cookies.clear()
            self.assertEqual(client.get(path + '/image', headers=headers).status_code, 404)


if __name__ == '__main__':
    unittest.main()
