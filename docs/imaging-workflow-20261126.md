# Workbook corrections and protected image investigation workflow

This records the initial implementation before the subsequent owner-confirmed review. Current approval, release counts and device checklist are in [the image review release addendum](image-review-release-20261126.md); the zero-release statements below describe the earlier state.

This iteration implements the owner-approved formative assistance policy and the prior workbook corrections on `fix/student-feedback-improvements`. It does not confer clinical approval or authorize a production deployment.

## Inputs and retained boundaries

The supplied correction workbook is 1,588,464 bytes with SHA-256 `aed3e58b9b8f7e5ae842879c852be9fcf9ba9c2498ea8565c4615b7925f2b011`. It has 37 sheets, including `Codex_Handoff` and `Review_Corrections`, but no `Image_Workflow`, `Image_Assets`, `Image_Requests`, `Image_Case_Coverage` or `Image_Gallery`. The ZIP's `CODEX_TASK.md`, README and machine-readable manifest supply the image specification and coverage. No missing workbook sheet was represented as having been read.

All 56 PNGs were extracted into the ignored private handoff directory, matched to their supplied SHA-256 and dimensions, and fully decoded with Pillow. Two contact sheets were inspected for orientation, blank placeholders and visible disclosure. No blank placeholders were observed. This technical inspection does not validate anatomy, laterality, intended findings, sequence/projection, age appropriateness, diagnostic usefulness or report consistency. MRI/CT montages and individual synthetic stills cannot establish a complete study or exclude disease throughout an organ. Shared normal illustrations need mapping-specific clinical review.

The originals remain in the supplied private ZIP and ignored `backend/data/imaging-handoff/originals/`, outside Git and frontend/public directories. The tracked authoring manifest preserves prompts, file hashes, original reports, owner-reported prototype approval and unknown qualified-review fields. No original image, reviewer identity, date or approval was invented or modified. None of the supplied images meets the complete qualified asset-and-mapping release gate. Therefore the actual release manifest contains **zero images** and current reports remain available free.

Coverage retains 52 proposed image-backed existing reports, 15 reportless unavailable records, one exact numerical DXA report, nine inactive draft visuals and all 72 case coverage records. No ECG, audiogram, visual-field, spirometry or calibrated measurement graphic was fabricated. The 407 history drafts and 30 result drafts remain inactive and non-scoreable. The 446 earlier supplemental approvals retain their exact original attestation metadata.

## Canonical corrections and versions

`src/clinical/review-corrections.json` is the canonical correction record, including CL-01–CL-16 evidence and the source workbook hash. The workbook remains an export. New current definitions are version 1.3.0; complete earlier definitions, investigation manifests and learner views are retained for recovery. Pending proposals are based on 1.3.0 and remain proposed 1.4.0, without activation.

| Correction | Implementation |
| --- | --- |
| CL-01–04 | Conditional BPPV CT, glaucoma CBC, rhinitis CBC and specialist hearing-loss MRI; immediate hearing-loss referral within 24 hours remains explicit. |
| CL-05 | Preserved childhood asthma observations and peak flow; qualified acute-severe narrative and immediate hospital assessment, without inferring life-threatening severity from these values alone. |
| CL-06–08 | Separated Ottawa decision rules from radiographic findings; retained troponin 12 ng/L with assay/serial limitations; retained legacy follicle observation with contemporary diagnostic limitations. |
| CL-09 | Removed automatic normal-result exclusion links across all current cases, including the identified glaucoma and coeliac differentials. The legacy builder remains available to reproduce historical definitions. |
| CL-10–12 | Distinct `nt-probnp`, `us-scrotum-doppler` and `mri-inflammatory-back-pain` IDs with case-version-bound legacy aliases. Earlier versions keep their original names/IDs. |
| CL-11,13,14 | Corrected torsion and thrombocytopenia triage displays and explicit torsion, unstable early-pregnancy and qualified ITP escalation summaries. Count units, diagnosis status and adult source applicability remain review items. |
| CL-15,16 | Corrected the existing renal baseline review request and retained COPD numerical draft with the missing percent-predicted limitation. |
| EXP-01–06 | Explicit vital units without measurement changes; separated formative assignment from qualified review; corrected empty-result flags; regenerated role/audit views; exported all 900 current history rows and their provenance; retained original rubric weights beside the effective 85-point view. |
| REF/DRAFT | Corrected bibliography, superseded CG146 with NG259 for current references, reconciled supported publication/update dates and removed unsupported access-year placeholders. Accessible ASH full text is separate from approval of fictional film/results or treatment. Added the workbook's four draft-result limitations without publishing those results. |

Sources remain subject to the case review queue. For example, [BTS/SIGN acute childhood asthma guidance](https://www.brit-thoracic.org.uk/document-library/guidelines/asthma/btssign-asthma-guideline-quick-reference-guide-2019/), [NICE hearing-loss referral guidance](https://www.nice.org.uk/guidance/ng98/chapter/Recommendations), [AAO-HNS imaging advice](https://www.entnet.org/resource/aao32-2026/) and [ASH 2019 full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC6963252/) support the specified corrections, without approving the synthetic scenarios. Remaining source-access, laterality, protocol and adult-applicability questions were retained.

## Assistance and delivery contract

New attempts receive `image-explanation-assistance-v1` from the server. Each distinct canonical investigation explanation costs 0.5 raw points, capped at 3 per encounter. Aliases and multiple views share one key: attempt + assigned case version + canonical investigation ID. Shared illustrative files do not merge distinct investigations.

`deduction = min(3, 0.5 * accepted_unique_explanations)` and `final = max(0, base - deduction)`. The maximum stays 85. Category weights, examination exclusion, investigation credit limitations and critical failures are retained. Debrief and saved-history totals use the frozen final score; domain charts retain their base category scores. Older policies and saved results are not recalculated.

The server authorizes an ordered, completed, opened investigation before releasing opaque image bytes. Initial JSON/recovery and rendered DOM contain no protected interpretation, abnormality flag, diagnostic alt text, annotated explanation or diagnostic filename. The learner opens only that illustration, with visible synthetic disclosure, fit, rotation, pinch/pan, keyboard zoom, a native modal and close/Back behavior. Stale fetches are aborted and blob URLs revoked on unmount/encounter changes.

An accessible written alternative is chosen before accepting the image as accessible. Load/decode failures before that receipt use a free written fallback. Once a valid image is accepted as accessible, a direct fallback receipt cannot downgrade it. A subsequent authorized loading attempt can genuinely fail and receive a free report; confirmed server asset failure also returns the report free. Rendering/accessibility receipts are supported-client assertions, not cryptographic proof of perception. A dedicated accessibility declaration before viewing avoids treating ordinary explanation assistance as a free report button.

Explicit confirmation creates an owner-bound event with schema/policy version, request ID, case/version, canonical investigation ID, server timestamp and pending delivery state. The static authored explanation is returned, then accepted by a receipt before display. Pending delivery blocks evaluation and account-history saving. Lost responses/receipts use the same request and canonical event; they cannot redispatch inference, duplicate a fee or silently grade an unresolved encounter. Verified server image failure marks pending assistance failed and releases the free written fallback. At the cap, further accepted events remain recorded without further deduction.

Windows memory transactions and demo Redis transactions/fences serialize these short deterministic operations with evaluation. Redis expiry remains fixed at six hours. Frozen evaluations expose explanations freely for learning without modifying original assistance evidence or the stored grade. Account writes now obtain the frozen evaluation from the authorized server attempt before persisting in SQLite; client counts, verdicts and scores cannot replace it. Existing SQLite records and read/history formats remain available unchanged.

## Release and packaging

The private release generator requires both qualified asset review and approval of the exact case/version/investigation/report-hash/image-hash mapping, with actual reviewer identity, credentials, date and evidence. Existing formative case publication, source verification and owner-reported prototype approval cannot satisfy these separate gates. An approved original must be supplied at `docs/generated/private-images/<sha256>.png`; generation fails if its bytes change. Nothing is generated at runtime.

The API serves only owner-authorized order images with `private, no-store`, PNG content type, `nosniff` and a generic filename. Each read rechecks the current release mapping, so revocation fails closed even if another case still uses the same file. Development and production paths deny direct access to authoring JSON, review workbooks and private images. The Vercel default-deny exclusions are retained. Only the explicit server release manifest and validated released PNG directory were added to includes. `scripts/verify/image-packaging.ts` runs the real Vercel glob/override merge against a clean tracked checkout and rejects unexpected assets/files, missing releases and hash mismatches. It also enforces a conservative 200 MiB project source gate. This measures source packaging, not installed platform dependencies; actual Preview readiness remains a separate remote check.

Vercel documents a standard [500 MB Python function limit and 4.5 MB response limit](https://vercel.com/docs/functions/limitations). No paid service, large-function opt-in, cloud environment change, model/deadline change or production deployment was introduced. With no qualified releases, zero PNGs enter the actual function source package. The uncompressed source inventory is approximately 2.7 MB; the ZIP and full-resolution review material are excluded. A future release exceeding supported private function limits must remain blocked until a separately approved private delivery alternative exists.

## Verification and remaining acceptance

Tests cover the 0/1/2/6/10 policy boundaries, actual distinct requests sharing an asset, aliases, repeated views/receipts, floor/cap, old policies, cross-owner denial, stale mappings, release gates, missing/corrupt/decode failures, accessible fallback, prevention of post-display fallback bypass, unresolved delivery, evaluation locks, Redis cross-instance replay/fencing/TTL and frozen SQLite persistence. Source generation, portable workbook checks and both leakage scans remain required. The compact regenerated workbook has 42 sheets and indexes the private originals rather than embedding 113 MB of image data.

All 42 workbook sheets were reopened/rendered and checked for formula errors. Layout contact sheets and the image workflow/mapping views were inspected; new long-text review columns were widened and refitted. A renderer Vulkan initialization failure was recovered from the saved checkpoint without skipping portable or rendering checks. The configured offline Kokoro smoke produced exact transcript-matched 4.35-second audio: cold 138.723 seconds, warm 12.543 seconds under concurrent verification load. No live hosted or evaluator completion quota was used.

Browser/device acceptance remains **unverified**. Computer Use reported an unavailable browser access host; the only Chrome window titled MedSim was a ChatGPT conversation and was left untouched. Do not infer tablet/phone fit, real pinch/rotation, keyboard focus or Back/Forward acceptance from source tests, workbook renders or Preview build success. Clinical release of all 56 images and real-device acceptance remain separate outstanding gates.

Commit/push, exact-head CI and automatic Preview results are reported in the task handoff. No merge or production deployment is authorized by this iteration.
