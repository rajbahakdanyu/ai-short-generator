import {z} from 'zod';

export const storyTemplateSchema = z.enum(['question', 'myth', 'case-study', 'process']).default('question');
export type StoryTemplate = z.infer<typeof storyTemplateSchema>;
export const storyBeatsSchema = z.string().trim().min(1).max(1000);

export const storyTemplateOptions = [
  {value: 'question', label: 'Question to explanation'},
  {value: 'myth', label: 'Myth to evidence'},
  {value: 'case-study', label: 'Example to lesson'},
  {value: 'process', label: 'Process in sequence'},
];

const templates: Record<StoryTemplate, string> = {
  question:
    'Open with a concrete question or surprising observation, give the essential context, explain how it works, and close with a useful takeaway.',
  myth: 'State a common misconception, explain why it sounds plausible, contrast it with reliable evidence, and end with the accurate takeaway.',
  'case-study':
    'Introduce one specific example, show the problem or change, explain what happened and why, then draw a lesson without overgeneralizing.',
  process:
    'Establish the starting state, explain the important stages in order, show the result, and connect the process to a practical takeaway.',
};

export function storyTemplateInstruction(template: StoryTemplate, customBeats?: string) {
  const beats = customBeats?.trim();
  return beats
    ? `Use this selected structure as a starting point: ${templates[template]} Adapt it to follow these user-edited beats in order: ${storyBeatsSchema.parse(beats)}`
    : templates[template];
}
