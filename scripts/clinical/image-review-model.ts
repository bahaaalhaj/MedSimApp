import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import images from '../../src/clinical/image-assets.json' with { type: 'json' };
import { CLINICAL_CASES } from '../../src/clinical/cases.ts';
import { INVESTIGATION_ID_MIGRATIONS } from '../../src/clinical/review-corrections.ts';

export const IMAGE_POLICY = { policy: 'image-explanation-assistance-v1', pointsPerInvestigation: .5, maximumDeduction: 3, baseMaximum: 85, newAttemptsOnly: true };
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export function buildImageMappings() {
  return images.mappings.map((mapping) => {
    const current = CLINICAL_CASES.find((item) => item.caseId === mapping.case_id)!;
    const testId = INVESTIGATION_ID_MIGRATIONS[mapping.case_id]?.[mapping.investigation_id] ?? mapping.investigation_id;
    const investigation = current.investigations.find((item) => item.testId === testId);
    const asset = images.assets.find((item) => item.asset_id === mapping.asset_id);
    return { case_id: mapping.case_id, source_case_version: mapping.case_version, current_case_version: current.caseVersion,
      investigation_id: testId, legacy_investigation_id: mapping.investigation_id, asset_id: mapping.asset_id ?? null,
      image_sha256: asset?.sha256 ?? null, original_report: mapping.report ?? null,
      current_report_sha256: investigation?.result ? hash(investigation.result) : null,
      report_state: mapping.report_state, reason: mapping.reason ?? null,
      release_state: 'blocked-pending-qualified-image-and-mapping-review',
      report_changed_since_handoff: Boolean(investigation?.result && mapping.report && investigation.result !== mapping.report),
      source: mapping,
    };
  });
}

/** Approval must cover the exact mapping, not just an attractive shared asset. */
export function buildImageReleasePayload() {
  const mappings = buildImageMappings().flatMap((mapping) => {
    const approval = (mapping.source as unknown as { releaseApproval?: Record<string, string> }).releaseApproval;
    const asset = images.assets.find((item) => item.asset_id === mapping.asset_id);
    if (!approval || !asset || !asset.runtime_eligible || asset.review_status !== 'qualified-review-approved'
      || approval.decision !== 'approved' || asset.clinical_release_decision !== 'approved'
      || ![asset.reviewer_name, asset.reviewer_credentials, asset.clinical_review_date, asset.review_evidence].every(Boolean)
      || ![approval.reviewerId, approval.reviewerName, approval.reviewerCredentials, approval.reviewedAt, approval.evidence].every(Boolean)) return [];
    if (!mapping.current_report_sha256 || mapping.report_state !== 'existing-formative-report' || approval.caseVersion !== mapping.current_case_version
      || approval.investigationId !== mapping.investigation_id || approval.reportSha256 !== mapping.current_report_sha256
      || approval.imageSha256 !== asset.sha256) throw new Error('Image release approval does not match the exact case/report/image version');
    const file = `${asset.sha256}.png`;
    const path = `docs/generated/private-images/${file}`;
    if (!existsSync(path) || hash(readFileSync(path)) !== asset.sha256) throw new Error('Approved protected image is missing or has changed');
    return [{ caseId: mapping.case_id, caseVersion: mapping.current_case_version, investigationId: mapping.investigation_id,
      reportSha256: mapping.current_report_sha256, sha256: asset.sha256, file, clinicalRelease: 'qualified-review-approved' }];
  });
  return { schemaVersion: '1.0.0', intendedUse: 'server-only-protected-image-release', policy: IMAGE_POLICY, mappings };
}

export function buildImageReviewSheets() {
  return {
    Image_Workflow: Object.entries({
      policy: JSON.stringify(IMAGE_POLICY), scope: 'New attempts only. Prior policies and frozen evaluations are retained.',
      delivery: 'Explicit confirmation, authorized image receipt, request-ID explanation replay and accepted-text receipt. Unresolved delivery blocks grading.',
      uniqueness: 'Attempt + canonical case version + canonical investigation ID, including aliases; multiple views cost once.',
      fallback: 'Unreleased, unavailable, failed or inaccessible images use written reports free. No invented results.',
      privacy: 'Protected owner-bound lazy image route; no interpretation in initial JSON, DOM, alt text or asset filename.',
      governance: 'All 437 new content drafts remain gated; owner-reported prototype approval is provenance and does not replace qualified image/mapping review.',
      input: images.inputWorkbookImageSheets, originals: `Original ZIP sha256 ${images.zipSha256}. Original PNG hashes retained; originals remain in the private handoff, outside Git.`,
      limits: 'Accepted bytes/text do not prove browser rendering, reading or hearing. Client rendering-failure receipts are observable assertions, not cryptographic evidence.',
    }).map(([field, value]) => ({ field, value })),
    Image_Assets: images.assets.map((asset) => ({ asset_id: asset.asset_id, sha256: asset.sha256, bytes: asset.bytes,
      width: asset.width_px, height: asset.height_px, source_scope: asset.source_scope, review_status: asset.review_status,
      owner_reported_approval: asset.owner_release_approval, reviewer_name: asset.reviewer_name, reviewer_credentials: asset.reviewer_credentials,
      clinical_release_decision: asset.clinical_release_decision, technical_check: JSON.stringify(asset.technicalCheck), clinical_limit: asset.clinical_review_limit })),
    Image_Requests: buildImageMappings().map(({ source: _source, ...mapping }) => mapping),
    Image_Case_Coverage: images.case_coverage.map((row) => ({ ...row })),
    Image_Gallery: images.assets.map((asset) => ({ asset_id: asset.asset_id, private_original: asset.relative_path, sha256: asset.sha256,
      disclosure: asset.caption, review_state: 'Compact provenance index. View full-resolution originals in the private ZIP; no clinical release implied.' })),
  };
}
