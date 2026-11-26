# Content authoring and review artifacts

Canonical sources are `src/clinical/content-revisions.json` and `src/clinical/content-sources.json`. Do not hand-edit their generated register, source map, queue, manifests or workbook. Draft values are fictional and are never inferred from citations. New drafts have no clinical approval and are not served.

`npm run clinical:generate` rebuilds manifests, the 35-sheet review workbook, the 464-row change register, the 33-row field source map and the 72-case review queue. `npm run clinical:verify-generated` checks reproducibility, including these review artifacts. The workbook adds `Content_Changes`, `Content_Source_Map` and `Content_Review_Queue`; its original sheets retain their structure.

The before snapshot `history-coverage.before-30633d5.csv` is frozen evidence from the task's reproduced baseline. After generating content, run:

```text
backend/.venv/Scripts/python.exe scripts/clinical/audit-student-history.py
node scripts/clinical/audit-student-investigations.ts
backend/.venv/Scripts/python.exe scripts/clinical/export-content-coverage.py
backend/.venv/Scripts/python.exe scripts/clinical/export-content-coverage.py --check
```

Use `python` in CI/non-Windows environments. The final command is read-only. It checks the before/after summary, exact 18 matching resolutions and remaining-probe triage against the current canonical records and audited CSV.

Qualified reviewers should reconcile the specific case action, personal context, result values, units, population, source limitations and clinical safety before recording genuine review evidence. Preserve null identity/date fields until evidence exists. Do not flip a status to activate a draft automatically. Approval/promotion must be a separate reviewed, versioned change through the authoring/generation pipeline, preserving old definitions and original approvals. New draft facts/results have no additional rubric credit; any grading proposal requires separate review of the affected criteria.

These files contain synthetic clinical truth and are development-only. They are not learner assets or demo endpoints. The generated workbook/JSON contain full review values; do not publish them in the browser bundle.
