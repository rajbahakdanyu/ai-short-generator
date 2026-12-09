import {z} from 'zod';

export const maxPronunciations = 50;
export const maxPronunciationText = 80;
export const maxPronunciationAlias = 200;
const escapePattern = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const pronunciationSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Enter the written text.')
    .max(maxPronunciationText)
    .regex(/^[^\r\n]+$/, 'Written text must fit on one line.'),
  sayAs: z
    .string()
    .trim()
    .min(1, 'Enter a spoken alias.')
    .max(maxPronunciationAlias)
    .regex(/^[^\r\n]+$/, 'Spoken aliases must fit on one line.'),
});
export type Pronunciation = z.infer<typeof pronunciationSchema>;
export const pronunciationsSchema = z
  .array(pronunciationSchema)
  .max(maxPronunciations)
  .superRefine((entries, context) => {
    entries.forEach((entry, index) => {
      const sameText = new RegExp(`^${escapePattern(entry.text)}$`, 'iu');
      if (entries.slice(0, index).some((previous) => sameText.test(previous.text)))
        context.addIssue({
          code: 'custom',
          path: [index, 'text'],
          message: `Written text "${entry.text}" already has a pronunciation.`,
        });
    });
  });

export function applyPronunciations(narration: string, entries: readonly Pronunciation[] = []) {
  // Match original text only: aliases must not cascade into other dictionary rules.
  const matches = entries.flatMap(({text, sayAs}) => {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{M}\\p{N}_])${escapePattern(text)}(?![\\p{L}\\p{M}\\p{N}_])`,
      'giu',
    );
    return Array.from(narration.matchAll(pattern), (match) => ({
      start: match.index,
      end: match.index + match[0].length,
      sayAs,
    }));
  });
  matches.sort((a, b) => a.start - b.start || b.end - a.end);
  let position = 0;
  let spoken = '';
  for (const match of matches) {
    if (match.start < position) continue;
    spoken += narration.slice(position, match.start) + match.sayAs;
    position = match.end;
  }
  return spoken + narration.slice(position);
}
