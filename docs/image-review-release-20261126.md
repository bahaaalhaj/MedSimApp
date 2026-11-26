# Owner-confirmed image review and protected release

The project owner explicitly confirmed in this conversation that **الدكتور محمد الأحمد** reviewed all 56 supplied images and their correspondence to handoff case reports on **2026-11-26**, including the nine draft-investigation images. This is the evidence source. It is not an independently verified or directly signed review. Specialty, licence number, other credentials and signed documentation were not supplied and remain null. `internal-image-reviewer-001` is a generated internal identifier, **not a professional registration number**.

`src/clinical/image-assets.json` records the review, its scope/limits and each exact asset/mapping approval. The original prototype attestation and handoff coverage counts remain source provenance, separate from the current release. No clinical guideline, full case, history draft, result draft, rubric or saved evaluation was approved or revised by this image approval.

## Release inventory and exact correspondence

- **56 unique images approved**, covering 61 image/report mappings in the supplied handoff.
- **47 unique original PNGs released across 52 currently available investigation mappings**, covering 41 cases. Files are tracked at `docs/generated/private-images/<sha256>.png`, outside public/build assets, and explicitly included in the protected Python function package.
- **Nine approved images remain inactive** because their separate underlying clinical-content investigation/result approval remains pending. These nine originals are excluded from the deployed package. All 407 history drafts and 30 result drafts remain inactive/non-scoreable.
- Fifteen reportless records remain unavailable, and the one numerical DXA report remains text-only. No image or new report was fabricated.

Every original was SHA-256/byte-count checked and fully decoded; PNG dimensions matched the handoff. All 52 active reports are byte-for-byte identical to the reviewed handoff text. **No revised report was silently approved.** Current case versions are 1.3.0; canonical IDs are resolved from the current registry, including `us-scrotum-doppler` and `mri-inflammatory-back-pain` migrations. Mapping approvals bind the exact current case/version/test ID and report/image hashes, and retain the reviewed source version/report hash. Future report or asset changes fail generation until explicitly reconciled; they do not inherit this approval.

| Approved but inactive image | Investigation | Exact blocking reason |
| --- | --- | --- |
| `card-001--draft-ct-coronary` | `ct-coronary` | Underlying draft investigation/result has separate clinical-content approval pending. |
| `derm-008--draft-dermoscopy` | `dermoscopy` | Underlying draft investigation/result has separate clinical-content approval pending. |
| `gi-003--draft-upper-gi-endoscopy` | `upper-gi-endoscopy` | Underlying draft investigation/result has separate clinical-content approval pending. |
| `heme-001--draft-blood-film` | `blood-film` | Underlying draft investigation/result has separate clinical-content approval pending. |
| `onc-001--draft-ct-chest` | `ct-chest` | Underlying draft investigation/result has separate clinical-content approval pending. |
| `onc-007--draft-axillary-ultrasound` | `axillary-ultrasound` | Underlying draft investigation/result has separate clinical-content approval pending. |
| `oph-003--draft-oct` | `oct` | Underlying draft investigation/result has separate clinical-content approval pending. |
| `ortho-004--draft-mri-knee` | `mri-knee` | Underlying draft investigation/result has separate clinical-content approval pending. |
| `rheum-003--draft-joint-aspirate` | `joint-aspirate` | Underlying draft investigation/result has separate clinical-content approval pending. |

## Delivery, grading and size

Initial order/result JSON retains no protected report, structured interpretation or abnormality flag. Images require the owning attempt and a completed/opened order. Direct private paths are denied. Responses use `image/png`, `private, no-store`, `nosniff` and the generic filename `illustration.png`. Missing/corrupt/revoked/inaccessible images retain the free written fallback. Owner-confirmed clinical review is a separate explicit release status; it is never relabelled as qualified credentials or independent verification.

These controls protect application delivery, not repository-source confidentiality. GitHub reports this repository as public. The approved synthetic originals committed for function packaging can therefore be obtained by repository readers, as can the existing source-authored reports. No secret-bearing/private external storage or repository-permission change was introduced. Secrecy from source readers would require a separately authorized delivery/storage or repository-access change.

The existing server-owned assistance policy is unchanged: 0.5 raw point per distinct canonical investigation explanation, capped at 3, after the base score (maximum 85). Confirmation and accepted delivery receipts remain required. Failed/cancelled explanations and post-evaluation learning remain free. Historical versions, cached/frozen results and saved grades retain their original rules.

Released PNGs total **103,671,938 bytes**. The largest is **2,802,744 bytes**, or **3,736,992 bytes** with base64 expansion. Generation and actual Vercel source packaging enforce a 4,000,000-byte base64 response budget and the existing 200 MiB source budget. These stay below Vercel's documented [4.5 MB response and 500 MB Python function limits](https://vercel.com/docs/functions/limitations). Preview readiness is checked separately because installed dependencies/platform files also count. No paid storage, large-function opt-in, model/deadline change or cloud-environment change is introduced.

The 42-sheet compact review workbook is regenerated from canonical metadata, including review provenance, unknown credentials, active mapping bindings and exact inactive reasons. It indexes originals instead of embedding them.

Portable workbook verification now compares every saved data cell with the canonical export model, including investigation/image identities and booleans, in addition to structure, table metadata and cached checksums. A regression test rejects changed/mispaired data even with an intact cached checksum. This caught and resolved row-order differences introduced by the new image metadata; runtime release bindings were unaffected.

## Manual phone/tablet acceptance checklist

Run against the exact-commit Preview in an authorized session on a phone (portrait/landscape) and tablet (portrait/landscape). Do not treat CI, HTTP tests or screenshots as physical-device acceptance.

- [ ] Start a fresh attempt; order/open `im-005` chest radiograph. Confirm image-first presentation, visible synthetic disclosure, no report/abnormality before assistance, and no bulk image downloads at login/case selection.
- [ ] Check fit, scrolling and readable controls; rotate device and image; pinch zoom, pan and reset without distortion, accidental page zoom or lost controls. Test modal close, Escape/focus return with a keyboard, and browser Back/Forward.
- [ ] Cancel explanation confirmation: no text/fee. Confirm once: report appears and debrief shows base, count 1, deduction 0.5, final. Refresh/reopen/use a second tab: one event/fee only. Verify the 3-point cap using a case with sufficient distinct released investigations, or the automated cap fixture if no such case is available; multiple views of one image must not increase the count.
- [ ] Interrupt explanation delivery; recovery must reconcile the same request ID and block evaluation while unresolved. Confirm frozen review explanations are free and saved scores unchanged.
- [ ] Use the written accessibility alternative before accepting the image, and simulate an image load/decode failure: free written report, no assistance fee. A valid displayed image must not offer a post-display free-report bypass.
- [ ] Open an image URL in a different guest/private session and request direct private paths: denied. Log out/change encounter during loading: stale image removed. Confirm text and existing voice/controls remain usable.
- [ ] Confirm all nine approved draft visuals/results stay absent, reportless investigations stay unavailable, and historical saved grades remain unchanged.

Physical phone/tablet checks remain pending until performed on those devices. Exact-commit CI/Preview evidence and any browser-access limitations are reported in the handoff. No merge or production deployment is authorized.
