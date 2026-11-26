import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { buildContentReviewRows } from './content-review-model.ts';

const folder = 'docs/development/content-completion';
function csv(rows: Array<Record<string, unknown>>): string {
  const headers = Object.keys(rows[0]);
  const cell = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  return [headers.map(cell).join(','), ...rows.map((row) => headers.map((key) => cell(row[key])).join(','))].join('\n') + '\n';
}
export function contentReviewArtifacts(): Record<string, string> {
  const { changes, sourceMap, queue } = buildContentReviewRows();
  return {
    [`${folder}/content-change-register.csv`]: csv(changes),
    [`${folder}/source-map.csv`]: csv(sourceMap),
    [`${folder}/case-review-queue.csv`]: csv(queue),
    [`${folder}/clinical-review-queue.md`]: '# Clinical review queue\n\n'
      + 'All 407 new history details and 30 results are fictional drafts blocked from runtime. No reviewer or approval date has been assigned. Review the complete record in the register and canonical JSON before approving a case revision. Original approvals cover only the original 446 supplemental facts.\n\n'
      + 'Each row combines the case-specific pathway decision with its next qualified review action. The register retains individual values and conditions; the source map supports test selection, never fictional values. CG138 1.1.1, 1.1.3, 1.1.5 and 1.1.7 support asking about circumstances and support without inferring answers.\n\n'
      + queue.map((row) => `- **${row.case_id}** (${row.history_drafts} history / ${row.investigation_drafts} result drafts): ${row.pathway_comparison} **Action:** ${row.required_action} Source: ${row.reference_ids}, ${row.source_section}.`).join('\n') + '\n',
  };
}
export async function exportContentReview(check = false): Promise<string[]> {
  const stale: string[] = [];
  if (!check) await mkdir(folder, { recursive: true });
  for (const [path, expected] of Object.entries(contentReviewArtifacts())) {
    if (!check) await writeFile(path, expected, 'utf8');
    else if (await readFile(path, 'utf8').catch(() => '') !== expected) stale.push(path);
  }
  return stale;
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const stale = await exportContentReview(process.argv.includes('--check'));
  if (stale.length) throw new Error(`Stale content review artifacts: ${stale.join(', ')}`);
  console.log('PASS  content register, source map and 72-case review queue');
}
