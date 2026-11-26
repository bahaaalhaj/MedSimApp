import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import images from '../../src/clinical/image-assets.json' with { type: 'json' };
import { CLINICAL_CASES } from '../../src/clinical/cases.ts';
import { INVESTIGATION_ID_MIGRATIONS } from '../../src/clinical/review-corrections.ts';

export const IMAGE_POLICY = { policy: 'image-explanation-assistance-v1', pointsPerInvestigation: .5, maximumDeduction: 3, baseMaximum: 85, newAttemptsOnly: true };
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const OWNER_CONFIRMED = 'owner-confirmed-clinical-review-approved';
const draftReason = 'Image approved; separate clinical-content approval for the draft investigation/result remains pending.';
export function buildImageMappings() {
  return images.mappings.map((mapping) => {
    const current = CLINICAL_CASES.find((item) => item.caseId === mapping.case_id)!;
    const testId = INVESTIGATION_ID_MIGRATIONS[mapping.case_id]?.[mapping.investigation_id] ?? mapping.investigation_id;
    const investigation = current.investigations.find((item) => item.testId === testId);
    const asset = images.assets.find((item) => item.asset_id === mapping.asset_id);
    const approval = (mapping as unknown as { releaseApproval?: Record<string, string> }).releaseApproval;
    return { case_id: mapping.case_id, source_case_version: mapping.case_version, current_case_version: current.caseVersion,
      investigation_id: testId, legacy_investigation_id: mapping.investigation_id, asset_id: mapping.asset_id ?? null,
      image_sha256: asset?.sha256 ?? null, original_report: mapping.report ?? null,
      current_report_sha256: investigation?.result ? hash(investigation.result) : null,
      report_state: mapping.report_state, reason: mapping.reason && asset ? `Handoff note before image approval: ${mapping.reason}` : mapping.reason ?? null,
      release_state: !asset ? 'no-image-supplied' : mapping.report_state === 'inactive-draft-report' ? 'approved-image-inactive-content-pending' : approval ? 'released-exact-current-mapping' : 'blocked-pending-image-and-mapping-review',
      inactive_reason: mapping.report_state === 'inactive-draft-report' ? draftReason : null,
      reviewed_report_sha256: mapping.report ? hash(mapping.report) : null,
      image_review_id: asset?.image_review_id ?? null,
      reviewer_id: asset?.reviewer_id ?? null,
      report_changed_since_handoff: Boolean(investigation?.result && mapping.report && investigation.result !== mapping.report),
      source: mapping,
    };
  });
}

/** Approval covers the exact mapping. Owner confirmation is never described as credential verification. */
export function buildImageReleasePayload() {
  const mappings = buildImageMappings().flatMap((mapping) => {
    const approval = (mapping.source as unknown as { releaseApproval?: Record<string, string> }).releaseApproval;
    const asset = images.assets.find((item) => item.asset_id === mapping.asset_id);
    if (!approval || !asset || !asset.runtime_eligible || approval.decision !== 'approved' || asset.clinical_release_decision !== 'approved') return [];
    const review = images.imageReview;
    const ownerConfirmed = asset.review_status === OWNER_CONFIRMED && review.decision === 'approved'
      && review.evidenceType === 'project-owner-conversation-confirmation' && review.independentlyVerified === false
      && approval.reviewId === review.reviewId && asset.image_review_id === review.reviewId
      && approval.reviewerId === review.reviewerId && asset.reviewer_id === review.reviewerId
      && approval.reviewerName === review.reviewerName && asset.reviewer_name === review.reviewerName
      && approval.reviewedAt === review.reviewedAt && asset.clinical_review_date === review.reviewedAt
      && approval.evidence === review.evidence && asset.review_evidence === review.evidence;
    const qualified = asset.review_status === 'qualified-review-approved'
      && [asset.reviewer_name, asset.reviewer_credentials, asset.clinical_review_date, asset.review_evidence,
        approval.reviewerId, approval.reviewerName, approval.reviewerCredentials, approval.reviewedAt, approval.evidence].every(Boolean);
    if (!ownerConfirmed && !qualified) throw new Error('Image approval provenance is incomplete or inconsistent');
    const investigation = CLINICAL_CASES.find((item) => item.caseId === mapping.case_id)!.investigations.find((item) => item.testId === mapping.investigation_id);
    if (!mapping.current_report_sha256 || mapping.report_state !== 'existing-formative-report' || approval.caseVersion !== mapping.current_case_version
      || approval.investigationId !== mapping.investigation_id || approval.reportSha256 !== mapping.current_report_sha256
      || approval.imageSha256 !== asset.sha256 || mapping.source.image_sha256 !== asset.sha256
      || !investigation?.structuredResult || !['available-if-ordered', 'result-available', 'conditional'].includes(investigation.availability)) throw new Error('Image release approval does not match the exact case/report/image version');
    const reviewed = (mapping.source as unknown as { imageReviewApproval?: Record<string, string> }).imageReviewApproval;
    if (ownerConfirmed && (!reviewed || reviewed.reviewId !== review.reviewId || reviewed.sourceReportSha256 !== mapping.reviewed_report_sha256
      || reviewed.imageSha256 !== asset.sha256 || mapping.report_changed_since_handoff)) throw new Error('Changed handoff report needs explicit revised-report correspondence approval');
    const file = `${asset.sha256}.png`;
    const path = `docs/generated/private-images/${file}`;
    if (!existsSync(path) || hash(readFileSync(path)) !== asset.sha256) throw new Error('Approved protected image is missing or has changed');
    const bytes = readFileSync(path);
    if (bytes.length !== asset.bytes || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
      || bytes.readUInt32BE(16) !== asset.width_px || bytes.readUInt32BE(20) !== asset.height_px) throw new Error('Approved image byte count, PNG format or dimensions changed');
    // Reserve response overhead below the platform limit, including binary-to-base64 expansion.
    if (4 * Math.ceil(bytes.length / 3) > 4_000_000) throw new Error('Protected image exceeds the conservative response-size gate');
    return [{ caseId: mapping.case_id, caseVersion: mapping.current_case_version, investigationId: mapping.investigation_id,
      reportSha256: mapping.current_report_sha256, sha256: asset.sha256, file, bytes: bytes.length,
      clinicalRelease: ownerConfirmed ? OWNER_CONFIRMED : 'qualified-review-approved', reviewId: approval.reviewId,
      evidenceType: ownerConfirmed ? review.evidenceType : 'qualified-review-record' }];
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
      governance: 'All 407 history drafts and 30 result drafts remain gated. Approval of all 56 images and their handoff correspondence does not activate draft investigations/results.',
      review: JSON.stringify(images.imageReview), release: JSON.stringify(images.currentRelease),
      input: images.inputWorkbookImageSheets, originals: `Original ZIP sha256 ${images.zipSha256}. 47 exact original PNGs are tracked only in the protected function package. Nine approved draft PNGs remain private/inactive.`,
      limits: 'Accepted bytes/text do not prove browser rendering, reading or hearing. Client rendering-failure receipts are observable assertions, not cryptographic evidence.',
    }).map(([field, value]) => ({ field, value })),
    Image_Assets: images.assets.map((asset) => ({ asset_id: asset.asset_id, sha256: asset.sha256, bytes: asset.bytes,
      width: asset.width_px, height: asset.height_px, source_scope: asset.source_scope, review_status: asset.review_status,
      owner_reported_approval: asset.owner_release_approval, reviewer_name: asset.reviewer_name, reviewer_credentials: asset.reviewer_credentials,
      clinical_release_decision: asset.clinical_release_decision, technical_check: JSON.stringify(asset.technicalCheck), clinical_limit: asset.clinical_review_limit,
      reviewer_id: asset.reviewer_id, reviewer_identifier_type: images.imageReview.reviewerIdentifierType,
      review_date: asset.clinical_review_date, review_evidence: asset.review_evidence,
      reviewer_specialty: images.imageReview.reviewerSpecialty, licence_number: images.imageReview.licenceNumber,
      signed_documentation: images.imageReview.directSignedDocumentation, independently_verified: images.imageReview.independentlyVerified,
      runtime_eligible: asset.runtime_eligible, inactive_reason: asset.runtime_ineligibility_reason })),
    Image_Requests: buildImageMappings().map(({ source: _source, ...mapping }) => mapping),
    Image_Case_Coverage: images.case_coverage.map((row) => ({ ...row })),
    Image_Gallery: images.assets.map((asset) => ({ asset_id: asset.asset_id, private_original: asset.relative_path, sha256: asset.sha256,
      disclosure: asset.caption, review_state: asset.runtime_eligible ? 'Owner-confirmed image/report review; deployed through owner-bound protected route only.' : draftReason })),
  };
}
