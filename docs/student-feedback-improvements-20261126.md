# Student feedback iteration — 26 November 2026

The project owner confirmed **21 post-use survey responses, 18–26 November 2026**, and separate direct communications from medical students. Raw responses, item-level counts and individual channel attribution were not supplied; this report does not attribute every reported issue to the survey or invent frequencies. The marriage question is a reported student encounter example. Local audio predates this survey.

Work starts at `37d168e7a1aaf83b0b0ca9083de88286b65274a4`, the tip of `feat/vercel-guest-demo`, on `fix/student-feedback-improvements`. Main is older. GitHub's baseline commit status records successful Vercel deployment [8vcqrDdnsib29aaftG8JheYaRRKE](https://vercel.com/bahaa25/medsim-student-demo/8vcqrDdnsib29aaftG8JheYaRRKE). This identifies deployed code, not the URL/version used by every respondent. No production settings or environment secrets were changed. Untracked `.codex`, GitHub instruction files and diagrams were preserved.

| Feedback / evidence | Established or unresolved cause | Change | Evidence / remaining work |
| --- | --- | --- | --- |
| Reported tablet landscape white area | Fixed `100vh - 67px` assumes a bar height that may differ when the bar wraps or the browser viewport changes. The subsequently supplied `pic1.jpg` confirms a pale band along the bottom of the landscape display, with the dark desk foreground immediately above it. The photo alone cannot identify the canvas boundary or distinguish a DOM gap, browser surface or rendered foreground. Floor, ceiling, desk, camera sizing and floating/docked panels were reviewed in source; geometry was not altered. | Flex allocation uses the actual bar height; visible-viewport resize/scroll events and dynamic viewport fallback; safe-area padding; controls occupy their own wrapping row. Overlay/dock share a responsive layout rather than overlapping fixed panels. | The supplied photo documents the reported symptom, not acceptance of the repaired Preview. Capture URL/commit, device/browser, visible-viewport and canvas/container dimensions on reproduction. Actual browser/rotation/keyboard/device acceptance remains **unverified**; no comparable before/after screenshots were captured. |
| Student example: “Are you married?” → “I don't know” | No explicit marital-status fact exists in the 72 assignable manifests. The old domain model also lacked separate marriage/partnership intents. | Separate intents and focused deterministic paraphrases; missing scenario information is explicit; ambiguity, unknown and authored inapplicability remain distinct. Partnership and sexual activity cannot supply marital status. Added living/support domains; repaired focused onset/progression matching. | Offline all-case paraphrases and technical fixtures. No marital facts were invented. Content gaps require authoring and review. |
| Crowded debrief (reported feedback, channel not specified) | Domain rings, criteria and diagnostics preceded actionable learning priorities. | Diagnosis/points/stored maximum/percentage, visible safety warning, up to three missed/partial criteria, strengths, expandable evidence/actions/references/support. Priorities cite stored evidence and criterion purpose; no new clinical advice. | Pure-score immutability and rendered-markup tests, including historical 100-point maximum. Browser usability and contrast acceptance remain unverified. |
| Ryan's CBC / confirmed source-conversion defect | Reproduced **17 null numeric components in 15 cases** at baseline. Punctuation was parsed as part of numeric tokens; converter guessed units from magnitude and applied whole-panel abnormality to components. | Strict decimal/grouping parsing, explicit-source-unit conversion only; otherwise preserve authored report. Retain panel narrative; component abnormality stays indeterminate without specific evidence. Validate before export and at service/client result boundaries. | All 422 case-investigation records audited; generated numeric fields validate. Ryan retains “Microcytic anemia, Hgb 10.8.” as narrative because its source lacks a unit. |
| “Not indicated” versus “not modeled” | Service used one combined message. | Structured `statusReason` distinguishes not-modeled, not-indicated, indication-required, pending and technical-failure. Clinical reasons appear after ordering; essential/useful answer-key badges are removed from the ordering UI. | API regressions cover Ryan's glucose/ANA/LFT/CBC; grading unchanged. Existing generated availability/classification rules still require clinical review. |
| Blank page after an unknown investigation | The historical trigger is unknown. Independently reproduced a formatter exception for `panel.components=null`; invalid source numbers alone do not prove that historical exception. | Invalid responses fail validation; defensive historical rendering, unknown-ID display, results-only Error Boundary, explicit error and manual result retry. A known order ID survives failure; interrupted POST recovery uses the existing idempotent order map. | Offline shape/state, interrupted GET/retry and duplicate-evidence tests. Actual historic blank-page reproduction and browser navigation acceptance remain open. |

## Content and coverage

**No authored clinical facts, investigation results, rubric weights, diagnoses, or review approvals were added or changed.** Conversion output and generated artifacts changed. Existing supplemental history review metadata and frozen scoring/history hashes remain unchanged. New tests use clearly synthetic technical fixtures, not new assignable patient facts.

All investigations remain unresolved and non-scoreable under their existing policy. Existing role/availability generation uses source ordering and placeholders; this iteration does not endorse that clinical classification. No penalties were added for unavailable content or loading failures. Existing source corrections are retained.

Reproduce the audits after `npm run clinical:generate`:

```text
backend/.venv/Scripts/python.exe scripts/clinical/audit-student-history.py
node scripts/clinical/audit-student-investigations.ts
```

The [history matrix](development/student-feedback/history-coverage.csv) contains 28 fixed probes × 72 cases = 2,016 rows. It separates understood authored facts, existing information requiring matching repair, missing information, and clarification/inapplicability. It records source IDs/review states and profile chronology hints. The measurement concerns deterministic retrieval of this explicit test set; no live semantic-model accuracy was measured. Absence of a labeled fact does not establish a negative clinical history or clinical inapplicability. Specialized questions outside this finite set still need faculty review and additional tests.

Current fixed-probe counts are 762 understood, 18 existing-information/matching failures, 1,235 missing and 1 clarification/inapplicability. The 18 remaining failures concern chronology found in profile/opening text without a focused history fact; they remain an explicit repair/review queue. These counts are not model accuracy or clinical completeness.

The [server-only investigation matrix](development/student-feedback/investigation-audit.server.json) inventories every modeled/unmodeled/conditional record, source narrative, structured components/units and unresolved review status. It lists master-catalogue items not represented in each case **without recommending that they all be added**. Empty proposal lists do not imply complete clinical coverage. Vite denies access to this audit directory; it is not imported by the application.

The 15 cases with baseline invalid components are `card-001`, `card-002`, `card-003`, `gi-004`, `im-005`, `neph-002`, `neph-008`, `neuro-003`, `neuro-005`, `nsg-002`, `obgyn-002`, `obgyn-003`, `peds-002`, `rheum-001`, `uro-001` (CBC/BMP). Other unit-guessing conversions also revert to authored narrative where necessary; the audit records each current result. Historical snapshots and saved evaluations are not rewritten.

In total, conversion representation changes affect 57 records in 42 cases: CBC 32, BMP 16, glucose 4, ABG 2, HIV 1, hepatitis B 1 and hepatitis C 1. The last three fix `non-reactive` being mistaken for `reactive`; source text is unchanged. Each record's `representationChanged` flag makes the broader conversion impact explicit.

Clinical review queue:

- Review case-specific missing history, particularly marriage/partnership, occupation/living/support and specialty timelines. Obtain actual author/reviewer identity and approval evidence before adding facts. No earlier supplemental-history approval covers these future additions.
- Review all existing synthetic investigation units, results, names, roles and applicability. No generic normal panels should be generated.
- For `gi-004`, assess total IgA and IgA tTG serology against [NICE NG20 recommendation 1.2.2](https://www.nice.org.uk/guidance/ng20/chapter/recommendations#serological-testing-for-coeliac-disease), accessed 26 November 2026. The source describes first-line serology for suspected coeliac disease. Applying it to Ryan is a proposed clinical-content decision, not an approved addition. A reviewer must address gluten exposure, local pathway, catalogue IDs and case-consistent results. No new test or score was added.
- Faculty should review the debrief's criterion-derived learning language. Technical tests do not establish educational or clinical validity.

## Verification record

Local verification results are recorded below. Remote CI/Preview observations and commit identifiers are reported with delivery after pushing the repair branch. No hosted patient/evaluator requests were used. Offline provider fixtures do not verify live configured dialogue.

The implementation was pushed in commits `1510770`, `138a703` and `dc75b2c`. [GitHub Actions run 45837152225](https://github.com/bahaaalhaj/MedSimApp/actions/runs/45837152225) completed successfully for implementation HEAD `dc75b2c98a0cd9e1556bd7fc131e0314d2ab3bac`. Its automatic [Vercel Preview deployment](https://vercel.com/bahaa25/medsim-student-demo/FznSAWq17GQYzBf9Mg6fu9WBji3J) also reported success. Deployment success does not establish browser, device or clinical acceptance.

- Frontend: all 175 Node tests passed, including actual Vercel glob/include packaging, interrupted-request ordering/recovery and score/history contracts. The 10 feedback regressions also passed after adding explicit non-reactive report assertions.
- TypeScript, ESLint and the repository formatting contract passed. Ruff passed for changed files and a tracked-source export using the repository configuration; ignored local archives were excluded from the export rather than modified.
- Repository verification: 4/4 checks; full pinned Vercel schema; 72 canonical cases, 72 assignable/168 archived; 422 investigation records; generated JSON and all 32 workbook sheets verified through official generation/check commands.
- Ordinary and demo production builds passed, with the existing large-chunk warning. Leakage scans each found 0 of 292 server-only truth strings. The staged/tracked secret/runtime-artifact scan passed for 421 paths; diff integrity passed.
- Real disposable loopback Redis 6.0.16: all 17 demo tests passed, including cross-instance status distinctions, malformed historical snapshot recovery, unchanged transcript and preserved stored snapshot. Existing ownership, fencing, leases, idempotency and evaluation ordering tests are included. CI uses Redis 7.4 separately.
- Full backend confirmation: all 319 tests passed with the disposable Redis configured (229.996 s, no skipped tests). The eight feedback backend regressions were also rerun successfully after tightening whitespace handling in numeric-string validation. One new Redis test initially assumed an empty transcript; its corrected assertion verifies the original opening greeting is preserved, and the final full run passed.

Computer Use enumerated Chrome but then blocked access because it could not establish the current URL with sufficient confidence. No alternate browser-control method was used. Consequently all browser and real-device checks below are **unverified**, including the representative viewport emulations. There is no claim of real tablet testing.

Photo follow-up: the owner supplied `pic1.jpg` after the implementation delivery. It was inspected locally and was not copied into the repository. Treat it as evidence of the original reported issue; its capture URL/commit, browser and viewport measurements are unknown. Do not attribute the pale area to CSS or scene geometry, or mark the height repair accepted, solely from this photograph.

The configured local Kokoro smoke test passed offline on CPU: model load 226.742 s, synthesis 5.367 s, audio duration 3.125 s, real-time factor 1.717. This confirms pre-existing local synthesis in this environment, not end-to-end browser playback. Ordinary audio/SQLite and guest-only/text-only demo boundaries are preserved.

## Follow-up student acceptance — do not mark complete without testing

Tablet student:

- [ ] Record device, browser, OS, URL/commit and whether this is real hardware or emulation.
- [ ] Check 768×1024, 820×1180, 1024×768 and 1180×820 where supported; rotate during the same encounter. Record canvas/container/bar dimensions and photograph any remaining white area.
- [ ] Open Examine and Chat; show/hide the keyboard. Reach patient controls, Examine and End consultation without overlap. Scroll long chat, results, criteria and references.
- [ ] Order a valid test, conditional test and unavailable test. Interrupt a result load, retry, leave/return, use Back/Forward and refresh. Confirm no blank page, duplicate order/evidence or lost conversation.
- [ ] Finish once, review points/maximum and visible safety warning, expand evidence, retry failed saving if needed, and reopen saved review without regrading.

Phone student:

- [ ] Record real hardware versus emulation; check 390×844 and 844×390, keyboard visible and increased text size. Confirm no horizontal clipping and reachable controls.
- [ ] Use the chat/dock/overlay, long lists and diagnosis/Rx/end controls; rotate and navigate Back/Forward/refresh without losing the encounter.
- [ ] Check missing marital information is explicit; do not infer marriage, partnership, sexual activity or pregnancy. Record the exact case/question/reply for relevance failures.
- [ ] Read the debrief's priorities, safety warning, historical maximum and detailed evidence. Record confusing language rather than assuming acceptance.

Laptop acceptance also remains open at 1366×768 and 1440×900. Keyboard focus, native disclosure controls, zoom, contrast and visible-viewport behavior require browser inspection. Preview must be tested before releasing to students; passing CI is not that acceptance.
