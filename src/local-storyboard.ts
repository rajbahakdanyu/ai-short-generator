import {z} from 'zod';
import {type Diagram, diagramSchema} from './diagram.tsx';
import type {localSettings} from './local-settings.ts';
import {artDirectionOverrideSchema, artDirectionSchema, sourceMaterialSchema} from './project.ts';
import {type Pronunciation, pronunciationsSchema} from './pronunciation.ts';

const narration = z.string().trim().min(1).max(4000);
const sceneNotes = z.object({
  sources: z.string().max(4000).optional(),
  sourceVerified: z.boolean().optional(),
  artDirectionOverride: artDirectionOverrideSchema.optional(),
  targetSeconds: z.number().min(0.1).max(120).optional(),
  speechSeconds: z.number().positive().max(120).optional(),
});
const illustratedScene = z
  .object({narration, imagePrompt: z.string().trim().min(1).max(4000)})
  .extend(sceneNotes.shape);
const animatedScene = z.object({narration, diagram: diagramSchema}).extend(sceneNotes.shape);

export type LocalStoryboard = {
  title: string;
  artDirection?: string;
  sourceMaterial?: string;
  pronunciations?: Pronunciation[];
  scenes: (
    | {
        narration: string;
        imagePrompt: string;
        sources?: string;
        sourceVerified?: boolean;
        artDirectionOverride?: string;
        targetSeconds?: number;
        speechSeconds?: number;
      }
    | {
        narration: string;
        diagram: Diagram;
        sources?: string;
        sourceVerified?: boolean;
        artDirectionOverride?: string;
        targetSeconds?: number;
        speechSeconds?: number;
      }
  )[];
};

export function replaceStoryboardOpening(board: LocalStoryboard, narration: string): LocalStoryboard {
  const [opening, ...scenes] = board.scenes;
  if (!opening) throw new Error('The storyboard has no opening scene.');
  return {...board, scenes: [{...opening, narration}, ...scenes]};
}

export function upgradeQuickDraftStoryboard(board: LocalStoryboard, artDirection: string): LocalStoryboard {
  return {
    ...board,
    artDirection: artDirection.trim() || board.artDirection,
    scenes: board.scenes.map((scene, index) => {
      if (!('diagram' in scene)) throw new Error(`Quick-draft scene ${index + 1} has no diagram to upgrade.`);
      const {diagram, ...metadata} = scene;
      return {
        ...metadata,
        imagePrompt: `${diagram.heading}: show ${diagram.labels.join(', ')} in a ${diagram.layout.replace('-', ' ')} composition. Clean editorial illustration, no text.`,
      };
    }),
  };
}

export function localStoryboardSchema(settings: Pick<z.infer<typeof localSettings>, 'format' | 'scenes'>) {
  return z.object({
    title: z.string().trim().min(1).max(200),
    artDirection: artDirectionSchema.optional(),
    sourceMaterial: sourceMaterialSchema.optional(),
    pronunciations: pronunciationsSchema.optional(),
    scenes: z
      .array(settings.format === 'animated' ? animatedScene : illustratedScene)
      .length(settings.scenes),
  });
}
