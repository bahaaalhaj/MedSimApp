# Patient content and investigation iteration — 26 November 2026

This iteration continues `fix/student-feedback-improvements` from verified HEAD `30633d5`. It repairs chronology retrieval, authors complete review drafts, and corrects three investigation selection rules. New fictional patient details and results remain blocked pending qualified review. The 168 archived cases, original 446 approved supplemental facts, diagnoses, rubric criteria/weights, critical-failure rules and 85-point assessment policy are preserved.

Implementation commit: `999b65e` (runtime, canonical authoring, generated artifacts, review queues and regressions). This report is a separate documentation follow-up.

The marital-status question came from direct student communication. The finite-probe matching defects were found during development. The investigation decisions and new fictional details were researched/authored during this task; they are not all attributed to survey responses. Raw survey files were not edited.

## Before and after

All 72 assignable cases across 24 specialties were reassessed. Their current `clinicalRegion` is `United Kingdom pilot`. Both audits were rerun, retaining the fixed 28 questions per case (2,016 probes).

| Measure | Before, `30633d5` | After |
| --- | ---: | ---: |
| Existing information flagged as failing matching | 18 | 0 |
| Probe resolved to the authored domain | 762 | 774 |
| Clarification or explicit inapplicability | 1 | 8 |
| Missing modeled domain in this probe set | 1,235 | 1,234 |
| Active case-investigation records | 422 | 422 |
| New synthetic history details active | 0 | 0 |
| New synthetic result drafts active | 0 | 0 |

These are technical coverage observations, not a clinical completeness or educational-effectiveness measure. The increase in clarification is intentional: an attack, illness course, separate event and patient's age must not share a clock merely to improve the count.

The [18-row repair register](development/content-completion/matching-gap-repairs.csv) records each question, original supporting excerpt, new focused representation and outcome. Sixteen answerable chronology gaps now return their focused authored facts: `card-002`, `card-003`, `ctv-009`, `derm-003`, `gi-004`, `im-005`, `neph-001`, `neph-008`, `nsg-002`, `oph-002`, `ortho-001`, `peds-001`, `peds-002`, `pmr-003`, `pmr-005`, and `uro-006`.

Two baseline flags require a narrower question. In `onc-001`, three months belongs to weight loss; it does not establish cough duration. In `pmr-001`, eight weeks is time since the stroke; it does not establish the duration of every residual symptom. Named questions reuse those facts, while a generic duration question requests clarification. No original matching flag remains without a recorded resolution.

Nineteen non-scoreable focused facts are active in 19 cases, including the overall heavy-period course in `obgyn-003`. Five original history rows now have explicit temporal subjects: individual chest-pain attacks (`card-001`), spinning attacks (`ent-004`), the convulsion (`peds-005`), memory changes (`nsg-006`, source ID `cognition`), and an individual menstrual period (`obgyn-003`). Together these revise history representation in 23 cases. No clinical timeline is newly invented in these active records.

## Authored drafts and clinical decisions

The canonical [content revisions](../src/clinical/content-revisions.json) contain 407 new synthetic history details across all 72 cases:

- 360 independently authored occupation/study, marital-status, partnership, living and support facts. These include caregiver/private-interview responses for the three young children and two 17-year-olds, rather than automatic inapplicability or an adult template.
- 30 focused chronology details, explicitly distinguished from existing dates and individual attacks.
- 16 separate sexual, contraception, pregnancy-possibility and obstetric facts for `endo-004`, `obgyn-002`, `obgyn-003` and `obgyn-006`.
- One explicit fictional gluten-exposure detail for `gi-004`; it is not inferred from the diagnosis or a serology result.

Every new personal value has `synthetic-scenario-detail` provenance, an authoring rationale, no fabricated reference for that value, no reviewer identity/date and no scoring eligibility. Existing positive conditions and uncertainties remain; missing fields are not converted into denials. The original 446 supplemental approvals apply only to their original records.

There are 30 fully authored investigation/result drafts in 28 cases. They include coeliac serology/conditional EMA, spirometry/FeNO, ABPI, coronary CT, dermoscopy, audiometry, endoscopy, OGTT, ferritin/B12, IGRA, ABPM, urine ACR, chest/axillary imaging, ophthalmic tests, knee MRI, respiratory polygraphy, RF, conditional joint aspiration, uroflow/PVR and CRP. The [change register](development/content-completion/content-change-register.csv) lists every case, ID, purpose, proposed role, conditions, exact result and limitations. Units and valid result shapes are explicit. No reference interval is guessed, another patient's result reused, or unrelated image presented as a patient finding.

For Ryan (`gi-004`), NICE NG20 was reread: recommendations 1.1.1 and 1.1.3–1.1.5 address applicability and gluten exposure; 1.2.2 specifies total IgA and IgA tTG first, with EMA for weakly positive tTG. The paired fictional panel and conditional EMA remain drafts. A locally authored weak-reactive tTG designation is not a universal assay threshold. Ryan's existing CBC narrative, `Microcytic anemia, Hgb 10.8.`, remains unchanged with no guessed haemoglobin unit. [NICE NG20 recommendations](https://www.nice.org.uk/guidance/ng20/chapter/Recommendations).

Three source-backed formative selection corrections are active and non-scoreable:

| Case/test | Current correction | Source |
| --- | --- | --- |
| `ent-003` / `strep-radt` | Conditional; a specific applicable local/specialist indication is required, rather than routine adoption | NICE NG84 1.1.3 and 1.1.5 |
| `neuro-001` / `ct-head` | Conditional on an atypical feature or other clinical indication after red-flag assessment | NICE CG150 1.1.1–1.1.2 and 1.3.3 |
| `neuro-001` / `mri-brain` | Same case-specific conditional boundary | NICE CG150, same sections |

These corrections do not create a simulated result or change grading. [NICE NG84](https://www.nice.org.uk/guidance/ng84/chapter/Recommendations), [NICE CG150](https://www.nice.org.uk/guidance/cg150/chapter/Recommendations).

## Sources and remaining review

The [source map](development/content-completion/source-map.csv) gives recommendation-level mappings for all 33 clinical selection/result proposals and corrections. The [reference registry](../src/clinical/content-sources.json) supplies organization, title, publication/update metadata, access date, URL, population and applicability notes. It has 68 provenance records: 65 source-verified and three explicitly unverified. Source verification records reading/provenance, not clinical approval. NICE CG138 1.1.1, 1.1.3, 1.1.5 and 1.1.7 support asking about circumstances and support; they do not establish any fictional personal answer. [NICE CG138](https://www.nice.org.uk/guidance/cg138/chapter/Recommendations).

The [72-case clinical review queue](development/content-completion/clinical-review-queue.md) records a separate pathway comparison and concrete action for each case. Important unresolved items include:

- Obtain the full ASH diagnostic recommendations for the `heme-001` blood-film draft. The current ASH index distinguishes 2026 therapy updates from retained diagnosis guidance; inaccessible full text is not marked read.
- Obtain the applicable UK Bell's palsy recommendations (`neuro-003`) and full updated BESS shoulder pathway (`ortho-001`). Access failures and unknown CKS publication dates remain explicit.
- Reconcile the legacy osteoporosis CG146 reference with NG259 (July 2026), including actual glucocorticoid exposure in `pmr-005`; inhaled steroid use does not establish systemic exposure.
- Correct/reconcile the legacy NPH citation target against the actual 2021 third-edition paper, DOI `10.2176/nmc.st.2020-0292`, and review UK/invasive-test applicability (`nsg-006`).
- Reconcile UK BASK practice before approving the AAOS acute-isolated-meniscus MRI draft (`ortho-004`); verify the acute isolated population. Reconcile the paediatric EAU torsion chapter with the 19-year-old case (`uro-006`), and obtain the appropriate acute-childhood-asthma pathway (`peds-002`).
- Review the right-shoulder complaint versus left-sided chest imaging in `onc-001`; confirm that the authored reports and clinical teaching intent are coherent before adding another result.

Remaining missing probes are triaged, not declared clinically unnecessary: 253 targeted clinical/context probes, 575 contextual probes with pending drafts, eight specialty-priority probes and 398 with conditional applicability or outside the current modeled scope. Counts represent repeated probes, not unique required facts. The [applicability matrix](development/content-completion/remaining-probe-applicability.csv) ties every row to its case-specific review action. Absence does not mean negative, irrelevant, healthy or inapplicable. No claim of minimum clinical completeness is made before qualified review.

## Runtime, versioning and verification

Twenty-five runtime cases move from 1.1.0 to 1.2.0. Their complete prior clinical/investigation definitions and learner-safe public definitions are retained. New attempts snapshot investigation definitions and patient context; old distributed attempts without the new snapshot resolve their retained version. Recovery fails explicitly for an unavailable version. It never silently substitutes a newer case. Saved evaluations are not regraded.

Dialogue now distinguishes missing scenario information, documented uncertainty, explicit inapplicability, ambiguous referents and provider errors. Natural timeline paraphrases use case-local subjects. Context from family/medication/another case cannot supply a symptom clock. Pending synthetic records are excluded by the generator and rejected defensively by patient-memory derivation. Private authoring/review paths are denied by the Vite development server.

Owner access, Redis leases/fencing, fixed six-hour expiry, request replay, dialogue receipts, evaluation ordering, SQLite, Kokoro, hosted model/deadlines, retry restrictions and demo text-only packaging remain intact. No active pilot restart, public tunnel, production setting change or merge was performed.

| Local verification | Actual result |
| --- | --- |
| Full backend discovery | 331 passed, 0 failed/skipped, 249.826 s; real disposable loopback Redis, including cross-instance version/snapshot recovery |
| Full frontend tests | 181 passed, 0 failed/skipped, 28.534 s; includes real Store recovery, packaging and immutable baseline contracts |
| Type-check, ESLint, formatting contract and Ruff over tracked Python | Passed |
| Repository verification and complete Vercel configuration | All checks passed |
| Clinical validation, curation, investigations, references and audits | Passed; 72 assignable, 168 archived, 422 runtime investigations, no approved-formative whole cases |
| Generation and reproducibility | Passed; 35 workbook sheets reopened/checked, changed views rendered and inspected; read-only generated/coverage checks passed |
| Ordinary and demo production builds | Passed to separate `dist` and `dist-demo`; existing large-chunk advisory remains |
| Both production leakage scans | 0 of 311 server-only clinical truth strings exposed |
| Tracked-file secret/runtime-artifact scan and diff integrity | Passed |

Configured offline Kokoro synthesized the repaired Ryan answer with the exact transcript: cold 138.336 seconds, warm 3.694 seconds, 4.35-second WAV. No hosted model completions or evaluator calls were made. Final commit and remote CI/Preview identifiers are in the delivery message; local checks do not predict a future remote result.

Browser acceptance could not be completed: the browser access host was unavailable. Automated route/Store and HTTP tests are technical evidence, not a substitute for the [student checklist](development/content-completion/student-acceptance.md), real-device acceptance or clinical review. The existing tablet/photo and debrief work was not reopened.
