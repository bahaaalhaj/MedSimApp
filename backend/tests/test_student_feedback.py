"""Offline regressions; technical fixtures are not authored clinical content."""
import copy
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
from local_ai import LOCAL_AI_CASES
from patient_memory import FactState, derive_memory, resolve_turn, retrieve
from medsim_backend.investigation_validation import valid_result
from medsim_backend.services.investigation_service import InvestigationService
from test_support import TestClient


class HistoryFeedbackTests(unittest.TestCase):
    def test_all_72_cases_general_paraphrases_select_the_actual_authored_domain(self):
        self.assertEqual(len(LOCAL_AI_CASES), 72)
        for case in LOCAL_AI_CASES.values():
            memory = derive_memory(case)
            for domain, questions in {
                'medication': ('What medications do you take?', 'Any meds?'),
                'smoking': ('Do you smoke?', 'Any tobacco use?'),
                'alcohol': ('Do you drink alcohol?',),
                'medical-history': ('What is your past medical history?',),
            }.items():
                sources = {f.fact_id for f in memory.facts if f.allowed_for_patient_dialogue and domain in f.domains and f.source_question_id}
                for question in questions:
                    with self.subTest(case=case['caseId'], question=question):
                        turn = resolve_turn(memory, question)
                        result = retrieve(memory, question)
                        selected = turn.facts if turn is not None else result.candidates if result.immediate else ()
                        self.assertTrue(selected, question)
                        self.assertTrue({f.fact_id for f in selected} <= sources)
            compound = resolve_turn(memory, 'Do you smoke and drink alcohol?')
            self.assertEqual({p.intent for p in compound.parts}, {'smoking', 'alcohol'})

    def test_assignable_marital_status_is_missing_not_inferred(self):
        for case in LOCAL_AI_CASES.values():
            memory = derive_memory(case)
            for question in ('Are you married?', 'What is your marital status?', 'Married?', 'Do you have a partner?'):
                turn = resolve_turn(memory, question)
                self.assertFalse(turn.facts, case['caseId'])
                self.assertIn('not documented in this scenario', turn.text)
                self.assertEqual(turn.parts[0].reason, 'scenario-fact-missing')

    def test_independent_relationship_facts_and_compound_requests(self):
        case = copy.deepcopy(LOCAL_AI_CASES['obgyn-002'])
        case['patient']['history'].extend([
            {'id': 'fixture-marital', 'question': 'Marital status?', 'answer': 'Divorced.'},
            {'id': 'fixture-partner', 'question': 'Do you have a partner?', 'answer': 'Yes, I have a partner.'},
            {'id': 'fixture-sexual', 'question': 'Sexual activity?', 'answer': 'Not documented.'},
        ])
        memory = derive_memory(case)
        for question in ('Are you married?', 'What is your marital status?', 'Married?'):
            turn = resolve_turn(memory, question)
            self.assertEqual([f.source_question_id for f in turn.facts], ['fixture-marital'])
            self.assertIn('Divorced', turn.text)
        turn = resolve_turn(memory, 'Are you married and do you have a partner?')
        self.assertEqual({f.source_question_id for f in turn.facts}, {'fixture-marital', 'fixture-partner'})
        self.assertNotIn('fixture-sexual', {f.source_question_id for f in turn.facts})
        self.assertFalse(resolve_turn(memory, 'When did that start?').facts, 'context-free follow-up must not choose an unrelated onset')

    def test_unknown_inapplicable_and_ambiguous_facts_remain_distinct(self):
        case = copy.deepcopy(LOCAL_AI_CASES['obgyn-002'])
        for answer, expected in [('Unknown', FactState.UNKNOWN.value), ('Not applicable', FactState.INAPPLICABLE.value)]:
            case['patient']['history'] = [{'id': 'fixture', 'question': 'Marital status?', 'answer': answer}]
            self.assertEqual(resolve_turn(derive_memory(case), 'Are you married?').parts[0].status, expected)
        case['patient']['history'].append({'id': 'fixture-2', 'question': 'Marital status?', 'answer': 'Single'})
        self.assertEqual(resolve_turn(derive_memory(case), 'Are you married?').parts[0].status, 'unresolved')


class InvestigationFeedbackTests(unittest.TestCase):
    def test_invalid_required_numeric_values_are_rejected(self):
        for value in (None, float('nan'), float('inf'), -float('inf'), '10.8.', 'NaN', ' NaN ', ' Infinity ', ' 10.8. ', True):
            self.assertFalse(valid_result({'kind': 'numeric', 'value': value, 'unit': 'g/L', 'abnormality': 'indeterminate'}))
            self.assertFalse(valid_result({'kind': 'panel', 'components': [{'analyteId': 'hb', 'label': 'Hb', 'unit': 'g/L', 'value': value, 'abnormality': 'indeterminate'}]}))

    def test_malformed_historical_snapshot_does_not_break_recovery_or_rewrite_it(self):
        order = {'status': 'available', 'orderId': 'fixture', 'investigationId': 'cbc', 'orderedAt': 0,
                 'availableAt': 0, 'indication': '', 'resultSnapshot': {'structuredResult': {'kind': 'panel', 'components': None}}}
        before = copy.deepcopy(order)
        result = InvestigationService.public_order(order, include_result=True)
        self.assertEqual(result['statusReason'], 'technical-failure')
        self.assertNotIn('resultSnapshot', result)
        self.assertEqual(order, before)

    def test_ryan_states_pending_report_idempotency_and_source_rejection(self):
        with TestClient(server.app) as client:
            headers = {'Origin': 'http://localhost:5173', 'User-Agent': 'student-feedback-offline'}
            attempt = client.post('/api/attempts', headers=headers, json={'caseId': 'gi-004', 'caseVersion': LOCAL_AI_CASES['gi-004']['caseVersion']}).json()
            attempt_id = attempt['attemptId']
            base = f'/api/attempts/{attempt_id}/investigations'
            for test_id, indication, reason in [('glucose', '', 'not-modeled'), ('ana', '', 'not-indicated'), ('lft', '', 'indication-required')]:
                response = client.post(base + '/orders', headers=headers, json={'investigationId': test_id, 'indication': indication})
                self.assertEqual(response.status_code, 201, response.text)
                self.assertEqual(response.json()['statusReason'], reason)
                self.assertNotIn('resultSnapshot', response.json())
            cbc = client.post(base + '/orders', headers=headers, json={'investigationId': 'cbc'}).json()
            self.assertEqual(cbc['statusReason'], 'pending')
            order = server._INVESTIGATION_ATTEMPTS[attempt_id]['orders'][cbc['orderId']]
            order['availableAt'] = 0
            response = client.get(base + '/' + cbc['orderId'], headers=headers)
            self.assertEqual(response.status_code, 200)
            self.assertIn('Microcytic anemia, Hgb 10.8.', response.json()['resultSnapshot']['resultText'])
            duplicate = client.post(base + '/orders', headers=headers, json={'investigationId': 'cbc'}).json()
            self.assertEqual(duplicate['orderId'], cbc['orderId'])
            source = copy.deepcopy(server._INVESTIGATION_CASES['gi-004'])
            source['investigations'][1]['structuredResult'] = {'kind': 'numeric', 'value': None, 'unit': 'g/L'}
            with patch.dict(server._INVESTIGATION_CASES, {'gi-004': source}):
                # Existing attempts retain the immutable definition they received.
                preserved = client.post(base + '/orders', headers=headers, json={'investigationId': 'bmp'})
                self.assertEqual(preserved.status_code, 201)
                fresh = client.post('/api/attempts', headers=headers, json={'caseId': 'gi-004', 'caseVersion': source['caseVersion']}).json()
                invalid = client.post(f"/api/attempts/{fresh['attemptId']}/investigations/orders", headers=headers, json={'investigationId': 'bmp'})
            self.assertEqual(invalid.status_code, 503)

    def test_generated_manifest_results_have_no_invalid_values(self):
        path = Path(__file__).resolve().parents[2] / 'docs/generated/investigation-manifest.server.json'
        cases = json.loads(path.read_text(encoding='utf-8'))['cases']
        for case in cases:
            for investigation in case['investigations']:
                result = investigation.get('structuredResult')
                if result is not None:
                    self.assertTrue(valid_result(result), (case['caseId'], investigation['testId']))
