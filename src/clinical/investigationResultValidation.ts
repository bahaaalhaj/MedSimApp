import { z } from 'zod';

const finite = z.number().finite();
const text = z.string().trim().min(1);
const abnormality = z.enum(['low', 'normal', 'high', 'positive', 'negative', 'indeterminate', 'abnormal']);
const range = z.object({ low: finite.optional(), high: finite.optional(), text: text.optional() });
const component = z.object({
  analyteId: text, label: text,
  value: z.union([finite, text.refine((value) => !/^(?:[+-]?(?:nan|inf(?:inity)?)|[\d.,+\-eE]+)$/i.test(value), 'Use a finite number for numeric values')]),
  unit: text.optional(), referenceRange: range.optional(), abnormality,
}).refine((row) => typeof row.value !== 'number' || Boolean(row.unit), 'Numeric panel components require explicit units');

/** Validate before JSON serialization: JSON would silently turn NaN into null. */
export const investigationResultSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('numeric'), value: finite, unit: text, referenceRange: range.optional(), abnormality }),
  z.object({ kind: z.literal('panel'), components: z.array(component).min(1), summary: text.optional() }),
  z.object({ kind: z.literal('report'), report: text, impression: text.optional(), abnormality }),
  z.object({ kind: z.literal('score'), score: finite, scale: text, interpretation: text, abnormality }),
  z.object({ kind: z.literal('image'), report: text, assetId: text.optional(), caption: text.optional(), license: text.optional(), abnormality }),
]);

export function validInvestigationResult(value: unknown): boolean {
  return investigationResultSchema.safeParse(value).success;
}
