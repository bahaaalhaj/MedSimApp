"""Content/gating regressions. Review fixtures do not confer clinical approval."""
import copy
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fastapi import HTTPException
from local_ai import LOCAL_AI_CASES
from patient_memory import derive_memory, resolve_turn, retrieve, normalize, FactState, compose_fact
from medsim_backend.investigation_validation import valid_result
from medsim_backend.services.investigation_service import InvestigationService

ROOT = Path(__file__).resolve().parents[2]
CONTENT = json.loads((ROOT / 'src/clinical/content-revisions.json').read_text(encoding='utf8'))
INVESTIGATIONS = {c['caseId']: c for c in json.loads((ROOT / 'docs/generated/investigation-manifest.server.json').read_text(encoding='utf8'))['cases']}


def selected(memory, question, context=None):
    turn = resolve_turn(memory, question, context)
    result = retrieve(memory, question)
    return turn.facts if turn else result.candidates if result.immediate else ()


class ContentCompletionTests(unittest.TestCase):
    def test_natural_paraphrases_select_the_same_specific_authored_timeline(self):
        questions = {
            'card-002': 'How long did the palpitations last?',
            'card-003': 'Has the breathlessness been worsening?',
            'ctv-009': 'Has your calf pain been worsening?',
            'derm-003': 'How long have your facial breakouts been present?',
            'gi-004': 'How long have you had diarrhoea?',
            'im-005': 'How long has the cough been present?',
            'neph-001': 'Has your kidney function deteriorated?',
            'neph-008': 'How long have you had vomiting?',
            'nsg-002': 'Has the neck pain been worsening?',
            'onc-001': 'How long has the weight loss been going on?',
            'oph-002': 'How long have you had blurred vision?',
            'ortho-001': 'Has the shoulder stiffness been worsening?',
            'peds-001': 'How long has the fever been present?',
            'peds-002': 'When did the wheeze start?',
            'pmr-001': 'How long has it been since the stroke?',
            'pmr-003': 'Has your walking limitation been worsening?',
            'pmr-005': 'How long have you had mid-back pain?',
            'uro-006': 'How long has your testicular pain been present?',
            'obgyn-003': 'How long have you had heavy periods?',
        }
        for row in CONTENT['history']:
            memory = derive_memory(LOCAL_AI_CASES[row['caseId']])
            with self.subTest(case=row['caseId'], question=questions[row['caseId']]):
                self.assertEqual([fact.source_question_id for fact in selected(memory, questions[row['caseId']])], [row['id']])

    def test_every_reused_timeline_has_an_actual_authored_source_and_paraphrase(self):
        self.assertEqual(len(CONTENT['history']), 19)
        for row in CONTENT['history']:
            case = LOCAL_AI_CASES[row['caseId']]
            field = row['sourceField'].removeprefix('patient.')
            source = next(h['answer'] for h in case['patient']['history'] if h['id'] == 'onset') if field.startswith('history[') else case['patient'][field]
            with self.subTest(case=row['caseId']):
                self.assertIn(normalize(row['sourceExcerpt']), normalize(source))
                memory = derive_memory(case)
                for question in (row['question'], row['question'].lower().rstrip('?')):
                    facts = selected(memory, question)
                    self.assertEqual([f.source_question_id for f in facts], [row['id']])
                    self.assertEqual(facts[0].authored_value, row['answer'])
                generic = {'onset': 'When did it start?', 'duration': 'How long have you had these symptoms?', 'progression': 'Is it getting worse?'}[row['domain']]
                if row.get('requiresSubject') or row['caseId'] == 'obgyn-003':
                    self.assertFalse(selected(memory, generic))
                else:
                    self.assertEqual([f.source_question_id for f in selected(memory, generic)], [row['id']])

    def test_separate_events_never_borrow_a_symptom_clock_or_the_patients_age(self):
        for cid, question, expected in [('peds-005', 'How long did the convulsion last?', 'duration'),
                                        ('nsg-006', 'How long have the memory changes been present?', 'cognition'),
                                        ('onc-001', 'Over how long have you lost weight?', 'timeline-weight-loss-duration'),
                                        ('pmr-001', 'How long ago was the stroke?', 'timeline-stroke-interval')]:
            memory = derive_memory(LOCAL_AI_CASES[cid])
            self.assertEqual([f.source_question_id for f in selected(memory, question)], [expected])
            self.assertFalse(selected(memory, 'How long have you had these symptoms?'))
            self.assertFalse(selected(memory, 'How long has your mother had symptoms?'))
            self.assertFalse(any(f.fact_id == 'profile:age' for f in selected(memory, question)))
        memory = derive_memory(LOCAL_AI_CASES['onc-001'])
        self.assertFalse(selected(memory, 'How long have you had the cough?'))
        self.assertFalse(selected(memory, 'How long have you had cough and weight loss?'))

    def test_followup_keeps_subject_and_never_uses_another_case_or_family_context(self):
        memory = derive_memory(LOCAL_AI_CASES['onc-001'])
        weight = next(f for f in memory.facts if f.source_question_id == 'timeline-weight-loss-duration')
        context = {'caseId': memory.case_id, 'caseVersion': memory.case_version, 'factIds': [weight.fact_id]}
        self.assertEqual(selected(memory, 'How long have you had it?', context), (weight,))
        family = next(f for f in memory.facts if 'family' in f.domains and f.source_question_id)
        context['factIds'] = [family.fact_id]
        self.assertFalse(selected(memory, 'How long have you had it?', context))

    def test_exact_deictic_question_cannot_override_an_explicit_family_or_identity_context(self):
        case = copy.deepcopy(LOCAL_AI_CASES['im-005'])
        case['patient']['history'].append({'id': 'fixture-family', 'question': 'Family history?', 'answer': 'My father has headaches.'})
        memory = derive_memory(case)
        onset = next(f for f in memory.facts if f.source_question_id == 'onset')
        self.assertEqual(onset.question, 'When did it start?')
        for previous_id in ('history:fixture-family', 'profile:age'):
            context = {'caseId': memory.case_id, 'caseVersion': memory.case_version, 'factIds': [previous_id]}
            turn = resolve_turn(memory, onset.question, context)
            self.assertFalse(turn.facts)
            self.assertEqual(turn.text, 'Which symptom or event do you mean?')
        context['caseId'] = 'gi-004'
        self.assertFalse(selected(memory, 'How long have you had it?', context))

    def test_unambiguous_presenting_concern_supplies_a_referent_but_a_broad_multitimeline_concern_does_not(self):
        memory = derive_memory(LOCAL_AI_CASES['peds-002'])
        context = {'caseId': memory.case_id, 'caseVersion': memory.case_version, 'factIds': ['profile:chiefComplaint']}
        self.assertEqual([f.source_question_id for f in selected(memory, 'When did this start?', context)], ['timeline-wheeze-onset'])
        memory = derive_memory(LOCAL_AI_CASES['onc-001'])
        context = {'caseId': memory.case_id, 'caseVersion': memory.case_version, 'factIds': ['profile:chiefComplaint']}
        self.assertFalse(selected(memory, 'How long have you had it?', context))

    def test_all_new_synthetic_histories_are_complete_review_records_and_not_runtime_facts(self):
        self.assertEqual(len(CONTENT['draftCases']), 72)
        self.assertEqual(sum(len(c['history']) for c in CONTENT['draftCases']), 407)
        for draft in CONTENT['draftCases']:
            self.assertIsNone(draft['reviewerId'])
            self.assertIsNone(draft['reviewedAt'])
            self.assertEqual(draft['runtimeEligibility'], 'blocked-pending-qualified-review')
            case = copy.deepcopy(LOCAL_AI_CASES[draft['caseId']])
            original = derive_memory(case)
            for row in draft['history']:
                self.assertFalse(row['scoreable'])
                self.assertEqual(row['referenceIds'], [])
                self.assertNotIn(row['id'], [f.source_question_id for f in original.facts])
                case['patient']['history'].append({**row, 'intentDomains': [row['domain']]})
            self.assertEqual(derive_memory(case), original, 'Even injected pending rows must fail closed')

    def test_review_preview_relationship_domains_and_reproductive_domains_are_independent(self):
        for draft in CONTENT['draftCases']:
            case = copy.deepcopy(LOCAL_AI_CASES[draft['caseId']])
            # Disposable test view of the proposed content, never runtime approval.
            rows = [{**r, 'origin': 'test-review-preview', 'intentDomains': [r['domain']]} for r in draft['history']]
            case['patient']['history'].extend(rows)
            memory = derive_memory(case)
            for domain, question in [('marital-status', 'Are you married?'), ('partnership-status', 'Do you have a partner?'),
                                     ('living-circumstances', 'Who do you live with?')]:
                facts = selected(memory, question)
                self.assertEqual([f.source_question_id for f in facts], ['completion-' + domain], draft['caseId'])
                self.assertEqual(selected(memory, question), facts, 'Repeated answers remain stable')
            for row in rows:
                if row['domain'] in {'sexual', 'contraception', 'pregnancy-possibility', 'obstetric'}:
                    self.assertEqual([f.source_question_id for f in selected(memory, row['question'])], [row['id']])
            compound = resolve_turn(memory, 'Are you married and do you have a partner?')
            self.assertEqual({f.core_history_domain or f.category for f in compound.facts}, {'marital-status', 'partnership-status'})
            self.assertNotIn('sexual', {f.category for f in selected(memory, 'Are you not married?')})

    def test_missing_documented_uncertainty_and_inapplicability_are_distinct(self):
        case = copy.deepcopy(LOCAL_AI_CASES['allergy-001'])
        answers = []
        for value, state in [('Not documented', FactState.UNDOCUMENTED), ('Unknown', FactState.UNKNOWN), ('Not applicable', FactState.INAPPLICABLE)]:
            case['patient']['history'] = [{'id': 'fixture', 'question': 'Occupation?', 'answer': value}]
            fact = next(f for f in derive_memory(case).facts if f.source_question_id == 'fixture')
            self.assertEqual(fact.status, state)
            answers.append(compose_fact(fact, 'Occupation?'))
        self.assertEqual(len(set(answers)), 3)
        self.assertIn('not documented', answers[0])

    def test_drafted_investigations_are_valid_non_scoreable_and_absent_from_runtime(self):
        self.assertEqual(sum(len(c['investigationDrafts']) for c in CONTENT['draftCases']), 30)
        for case in CONTENT['draftCases']:
            for row in case['investigationDrafts']:
                self.assertTrue(valid_result(row['structuredResult']), (case['caseId'], row['testId']))
                self.assertFalse(row['scoreable'])
                self.assertEqual(row['rubricCriterionIds'], [])
                self.assertEqual(row['resultProvenance'], 'synthetic-scenario-detail')
                self.assertNotIn(row['testId'], [r['testId'] for r in INVESTIGATIONS[case['caseId']]['investigations']])

    def test_old_versions_resolve_and_snapshots_win_without_silent_reassignment(self):
        for cid in ('ent-003', 'neuro-001', 'gi-004'):
            current = INVESTIGATIONS[cid]
            old = InvestigationService.case_for_attempt({'caseId': cid, 'caseVersion': '1.1.0'}, INVESTIGATIONS)
            self.assertEqual(old, current['previousVersions']['1.1.0'])
            snapshot = copy.deepcopy(old)
            attempt = {'caseId': cid, 'caseVersion': '1.1.0', 'investigationCase': snapshot}
            self.assertIs(InvestigationService.case_for_attempt(attempt, {}), snapshot)
        with self.assertRaises(HTTPException) as error:
            InvestigationService.case_for_attempt({'caseId': 'gi-004', 'caseVersion': 'missing'}, INVESTIGATIONS)
        self.assertEqual(error.exception.status_code, 409)


if __name__ == '__main__':
    unittest.main()
