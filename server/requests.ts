import {z} from 'zod';
import {audioMixSchema} from '../src/audio-mix.ts';
import {exportBrandingSchema} from '../src/branding.ts';
import {captionStyleSchema} from '../src/caption-style.ts';
import {exportQualitySchema} from '../src/export-quality.ts';
import {localSettings} from '../src/local-settings.ts';
import {localTopic} from '../src/local-topic.ts';
import {paidBoardSchema} from '../src/paid.ts';
import {
  artDirectionOverrideSchema,
  artDirectionSchema,
  cameraMotionSchema,
  kokoroVoiceSchema,
  maxProjectFrames,
  maxScenes,
  projectTitle,
  sceneCaptions,
  sceneFrames,
  sceneMetadata,
  sceneTransitionSchema,
  sourceMaterialSchema,
  videoPlaybackSchema,
} from '../src/project.ts';
import {pronunciationsSchema} from '../src/pronunciation.ts';
import {aspectRatioSchema, defaultAspectRatio} from '../src/scene-layout.ts';
import {storyBeatsSchema, storyTemplateSchema} from '../src/story-templates.ts';
import {idPattern} from './jobs.ts';

export const exportRequest = z.object({
  title: projectTitle,
  artDirection: artDirectionSchema.optional(),
  sourceMaterial: sourceMaterialSchema.optional(),
  aspectRatio: aspectRatioSchema.default(defaultAspectRatio),
  exportQuality: exportQualitySchema.optional(),
  musicVolume: z.number().min(0).max(1).optional(),
  showCaptions: z.boolean().optional(),
  captionStyle: captionStyleSchema.optional(),
  audioMix: audioMixSchema.optional(),
  branding: exportBrandingSchema.optional(),
  pronunciations: pronunciationsSchema.optional(),
  scenes: z
    .array(
      sceneMetadata.extend({
        kind: z.enum(['image', 'video']),
        captions: sceneCaptions.optional(),
        frames: sceneFrames.optional(),
        videoStart: z.number().min(0).max(120).optional(),
        videoEnd: z.number().positive().max(120).optional(),
        videoSpeed: z.number().min(0.25).max(4).optional(),
        videoPlayback: videoPlaybackSchema.optional(),
        focalX: z.number().min(0).max(100).optional(),
        focalY: z.number().min(0).max(100).optional(),
        motion: cameraMotionSchema.optional(),
        transition: sceneTransitionSchema.optional(),
      }),
    )
    .min(1)
    .max(maxScenes),
});

const providerPick = z.object({
  provider: z.string().trim().min(1).max(50).optional(),
  model: z.string().trim().min(1).max(300).optional(),
  apiKey: z.string().trim().min(1).max(1500).optional(),
  baseUrl: z.string().trim().min(1).max(1000).optional(),
});

export const paidRequest = z.object({
  topic: z.string().trim().max(4000).default(''),
  storyTemplate: storyTemplateSchema,
  storyBeats: storyBeatsSchema.optional(),
  artDirection: artDirectionSchema.optional(),
  sourceMaterial: sourceMaterialSchema.optional(),
  targetDurationSeconds: z.number().int().min(15).max(180).default(45),
  board: paidBoardSchema.optional(),
  video: z.boolean().default(false),
  videoKey: z.string().trim().min(1).max(1500).optional(),
  resumeLimit: z.number().nonnegative().optional(),
  estimate: z
    .object({
      script: z.number().nonnegative(),
      visual: z.number().nonnegative(),
      voice: z.number().nonnegative(),
      limit: z.number().nonnegative(),
    })
    .optional(),
  mode: z.enum(['plan', 'prepare', 'export']),
  selection: z
    .object({
      script: providerPick.optional(),
      image: providerPick
        .extend({
          size: z.string().trim().min(1).max(50).optional(),
          aspectRatio: z.string().trim().min(1).max(30).optional(),
          options: z.string().trim().min(1).max(5000).optional(),
        })
        .optional(),
      voice: providerPick
        .extend({
          voice: z.string().trim().min(1).max(200).optional(),
          format: z.enum(['wav', 'mp3', 'flac', 'aac', 'opus', 'pcm']).optional(),
        })
        .optional(),
    })
    .optional(),
});
export type PaidRequest = z.infer<typeof paidRequest>;

export const paidPreflightRequest = z
  .object({
    mode: z.enum(['plan', 'prepare', 'export']),
    video: z.boolean().default(false),
    sceneCount: z.number().int().min(1).max(8),
    videoKey: z.string().trim().min(1).max(1500).optional(),
    selection: paidRequest.shape.selection,
  })
  .refine(
    ({mode, video}) => mode !== 'plan' || !video,
    'Storyboard-only preflight cannot include video generation.',
  );

export const localTimingRequest = z.object({
  mode: z.enum(['direct', 'plan']),
  settings: localSettings,
  forceRegenerate: z.boolean().default(false),
});

export const cacheClearRequest = z.object({
  expectedBytes: z.number().int().nonnegative(),
});

export const modelInstallRequest = z.object({
  licenseAccepted: z.literal(true),
});

export const modelRemovalRequest = z.object({
  settings: localSettings,
  confirmUsage: z.boolean().default(false),
});

export const localMode = z.object({mode: z.enum(['direct', 'plan', 'prepare'])});
export const localGenerationRequest = localSettings.extend({
  topic: localTopic,
  sourceMaterial: sourceMaterialSchema.optional(),
  mode: z.enum(['direct', 'plan']),
  forceRegenerate: z.boolean().default(false),
  quickDraft: z.boolean().default(false),
});
export const localPrepareRequest = z.object({
  mode: z.literal('prepare'),
  planId: z.string().regex(idPattern),
  board: z.unknown(),
  upgradeQuickDraft: z.boolean().default(false),
});

export const voiceRequest = z.object({
  narration: z.string().trim().min(1).max(4000),
  kokoroVoice: kokoroVoiceSchema.optional(),
  pronunciations: pronunciationsSchema.optional(),
});

export const rewriteRequest = z.object({
  selectedText: z
    .string()
    .min(1)
    .max(4000)
    .refine((value) => value.trim().length > 0),
  instruction: z.string().trim().max(1000).default(''),
  scriptModel: localSettings.shape.scriptModel,
});

export const hookAlternativesRequest = z.object({
  narrations: z
    .array(z.string().trim().min(1).max(4000))
    .min(1)
    .max(6)
    .refine(
      (narrations) => narrations.reduce((length, narration) => length + narration.length, 0) <= 8000,
      'Story context is limited to 8000 characters.',
    ),
  scriptModel: localSettings.shape.scriptModel,
});

export const sceneVisualRequest = z
  .object({
    consent: z.literal(true),
    kind: z.enum(['image', 'video']),
    candidateCount: z.number().int().min(1).max(3).default(1),
    prompt: z.string().trim().min(1).max(4000),
    sharedArtDirection: artDirectionSchema.optional(),
    artDirectionOverride: artDirectionOverrideSchema.optional(),
    selection: z
      .object({
        provider: z.string().trim().min(1).max(50).optional(),
        model: z.string().trim().min(1).max(300).optional(),
        apiKey: z.string().trim().min(1).max(1500).optional(),
        baseUrl: z.string().trim().min(1).max(1000).optional(),
        size: z.string().trim().min(1).max(50).optional(),
        aspectRatio: z.string().trim().min(1).max(30).optional(),
        options: z.string().trim().min(1).max(5000).optional(),
      })
      .optional(),
    videoKey: z.string().trim().min(1).max(1500).optional(),
  })
  .refine(
    ({kind, candidateCount}) => kind === 'image' || candidateCount === 1,
    'Video regeneration supports one candidate.',
  );

export const audioMixRequest = z
  .object({
    audioMix: audioMixSchema.extend({enabled: z.literal(true)}),
    musicVolume: z.number().min(0).max(1).optional(),
    scenes: z
      .array(z.object({frames: sceneFrames}))
      .min(1)
      .max(maxScenes),
  })
  .refine(
    ({scenes}) => scenes.reduce((sum, scene) => sum + scene.frames, 0) <= maxProjectFrames,
    'Projects support up to ten minutes.',
  );
