"""Fixed-probe deterministic coverage, not clinical model accuracy; run from root."""
import csv
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'backend'))
from patient_memory import FactState, derive_memory, resolve_turn, retrieve  # noqa: E402

PROBES = {
    'onset': ['When did it start?'], 'duration': ['How long have you had these symptoms?'],
    'progression': ['Is it getting worse?'], 'associated': ['Any other symptoms?'],
    'medical-history': ['What is your past medical history?'], 'surgery': ['Have you had surgery?'],
    'medication': ['What medications do you take?', 'Any meds?'],
    'allergies': ['Do you have any allergies?', 'Any drug allergies?'], 'family': ['Any family history?'],
    'smoking': ['Do you smoke?', 'Any tobacco use?'], 'alcohol': ['Do you drink alcohol?'],
    'occupation': ['What is your occupation?'], 'living-circumstances': ['Do you live alone?'],
    'social-support': ['Do you have support at home?'],
    'marital-status': ['Are you married?', 'What is your marital status?', 'Married?'],
    'partnership-status': ['Do you have a partner?', 'Are you in a relationship?'],
    'sexual': ['What is your sexual history?'], 'menstrual': ['When was your last period?'],
    'obstetric': ['Have you been pregnant?'], 'pediatric': ['What is the birth history?'],
    'exposure': ['Any sick contacts?'], 'concerns': ['What are you worried about?'],
}


def rows_for(case):
    memory = derive_memory(case)
    for domain, questions in PROBES.items():
        facts = [f for f in memory.facts if f.source_question_id and domain in f.domains and f.allowed_for_patient_dialogue]
        # Chronology can exist in the authored opening/profile even when no
        # history row carries that intent. Flag it for matching/content review.
        source_hints = []
        patterns = {'onset': r'\b(?:started|began|since)\b',
                    'duration': r'\b(?:\d+|a|one|two|three|four|six)\s+(?:days?|weeks?|months?|years?|hours?)\b',
                    'progression': r'\b(?:progressive|worsening|getting worse)\b'}
        if domain in patterns:
            for field in ('chiefComplaint', 'arrivalBlurb'):
                if re.search(patterns[domain], case['patient'].get(field, ''), re.I):
                    source_hints.append('patient.' + field)
        for question in questions:
            resolved = resolve_turn(memory, question, is_parent=case['patient']['age'] < 14)
            retrieval = retrieve(memory, question)
            selected = resolved.facts if resolved is not None else retrieval.candidates if retrieval.immediate else ()
            if facts and all(f.status == FactState.INAPPLICABLE for f in facts):
                status = 'clarification-or-not-applicable'
            elif not facts and source_hints:
                status = 'exists-matching-fails'
            elif not facts:
                status = 'missing'
            elif selected and all(domain in f.domains for f in selected):
                status = 'exists-understood'
            elif len(facts) > 1 or (resolved and any(p.status == 'unresolved' for p in resolved.parts)):
                status = 'clarification-or-not-applicable'
            else:
                status = 'exists-matching-fails'
            yield {'caseId': case['caseId'], 'domain': domain, 'question': question,
                   'status': status, 'sourceFactIds': '|'.join(f.fact_id for f in facts),
                   'selectedFactIds': '|'.join(f.fact_id for f in selected),
                   'profileSourceHints': '|'.join(source_hints),
                   'sourceReviewStatus': '|'.join(sorted({f.review_status for f in facts})),
                   'scope': 'deterministic-fixed-probe; clinical applicability not inferred from age/sex'}


def main():
    cases = json.loads((ROOT / 'docs/generated/local-ai-manifest.server.json').read_text(encoding='utf-8'))['cases']
    assert len(cases) == 72
    rows = [row for case in cases for row in rows_for(case)]
    output = ROOT / 'docs/development/student-feedback/history-coverage.csv'
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open('w', newline='', encoding='utf-8') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    print(json.dumps({'cases': len(cases), 'probesPerCase': sum(map(len, PROBES.values())),
                      'rows': len(rows), 'statuses': dict(Counter(row['status'] for row in rows))}))


if __name__ == '__main__':
    main()
