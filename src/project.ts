import {z} from 'zod';
import {audioMixSchema} from './audio-mix.ts';
import {projectBrandingSchema, storyboardBrandingSchema} from './branding.ts';
import {captionStyleSchema} from './caption-style.ts';
import {diagramSchema} from './diagram.tsx';
import {exportQualitySchema} from './export-quality.ts';
import {kokoroVoices} from './kokoro-voices.ts';
import {pronunciationsSchema} from './pronunciation.ts';
import {aspectRatioSchema, defaultAspectRatio, totalFramesFor} from './scene-layout.ts';
import {FPS} from './timing.ts';

export {estimatedCaptions, FPS, narrationCaptions} from './timing.ts';
export const kokoroVoiceSchema = z.enum(Object.keys(kokoroVoices) as (keyof typeof kokoroVoices)[]);

export const maxSceneFrames = FPS * 120;
export const maxProjectFrames = FPS * 600;
export const maxScenes = 100;
export const maxCaptions = 200;
export const sceneName = z.string().trim().min(1).max(200).optional();
export const narrationText = z.string().trim().min(1).max(4000);
export const promptText = z.string().trim().min(1).max(4000);

export const captionSchema = z
  .object({
    text: z.string().trim().min(1).max(500),
    start: z.number().nonnegative(),
    end: z.number().positive(),
  })
  .refine(({start, end}) => end > start, 'Caption end must follow its start');

export function captionIssue(
  cues: {text: string; start: number; end: number}[],
  index: number,
  frames: number,
) {
  const cue = cues[index];
  if (!captionSchema.safeParse(cue).success) return 'Enter caption text and a valid time range.';
  if (cue.end > frames / FPS + 1e-8) return 'Caption ends after the scene.';
  if (index > 0 && cue.start < cues[index - 1].end) return 'Caption begins before the previous caption ends.';
}
export const artDirectionSchema = z.string().trim().max(500);
export const artDirectionOverrideSchema = artDirectionSchema.min(1);
export const sourceMaterialSchema = z.string().max(8000);
export const sceneMetadata = z.object({
  name: sceneName,
  narration: narrationText,
  kokoroVoice: kokoroVoiceSchema.optional(),
  imagePrompt: promptText.optional(),
  artDirectionOverride: artDirectionOverrideSchema.optional(),
  sources: z.string().max(4000).optional(),
  sourceVerified: z.boolean().optional(),
  mediaAttribution: z.string().trim().max(500).optional(),
  mediaLicense: z.string().trim().max(500).optional(),
  mediaTags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  targetSeconds: z.number().min(0.1).max(120).optional(),
  speechSeconds: z.number().positive().max(120).optional(),
});
export const videoPlaybackSchema = z.enum(['loop', 'freeze']);
const videoSettings = {
  videoStart: z.number().min(0).max(120).optional(),
  videoEnd: z.number().positive().max(120).optional(),
  videoSpeed: z.number().min(0.25).max(4).optional(),
  videoPlayback: videoPlaybackSchema.optional(),
};
const motionPointSchema = z.object({
  x: z.number().min(-20).max(20),
  y: z.number().min(-20).max(20),
  zoom: z.number().min(1).max(2),
});
export const cameraMotionSchema = z.discriminatedUnion('mode', [
  z.object({mode: z.literal('none')}),
  z.object({
    mode: z.literal('custom'),
    start: motionPointSchema,
    end: motionPointSchema,
    intensity: z.number().min(0).max(1),
  }),
]);
export type CameraMotion = z.infer<typeof cameraMotionSchema>;
export const sceneTransitionSchema = z.discriminatedUnion('type', [
  z.object({type: z.literal('cut')}),
  z.object({
    type: z.enum(['fade', 'crossfade']),
    durationFrames: z
      .number()
      .int()
      .positive()
      .max(FPS * 2),
  }),
]);
export type SceneTransition = z.infer<typeof sceneTransitionSchema>;
const sceneFraming = {
  focalX: z.number().min(0).max(100).optional(),
  focalY: z.number().min(0).max(100).optional(),
  motion: cameraMotionSchema.optional(),
  transition: sceneTransitionSchema.optional(),
};

function validateSceneFraming(
  scene: {
    image?: string;
    video?: string;
    focalX?: number;
    focalY?: number;
    motion?: CameraMotion;
  },
  ctx: z.RefinementCtx,
) {
  if (!scene.image && !scene.video && (scene.focalX !== undefined || scene.focalY !== undefined))
    ctx.addIssue({code: 'custom', path: ['focalX'], message: 'A focal point requires a visual.'});
  if (!scene.image && !scene.video && scene.motion)
    ctx.addIssue({code: 'custom', path: ['motion'], message: 'Camera motion requires a visual.'});
}

function validateVideoSettings(
  scene: {
    video?: string;
    videoStart?: number;
    videoEnd?: number;
    videoSpeed?: number;
    videoPlayback?: string;
  },
  ctx: z.RefinementCtx,
) {
  const hasSettings =
    scene.videoStart !== undefined ||
    scene.videoEnd !== undefined ||
    scene.videoSpeed !== undefined ||
    scene.videoPlayback !== undefined;
  if (!scene.video && hasSettings)
    ctx.addIssue({code: 'custom', path: ['video'], message: 'Video settings require a video clip.'});
  if (scene.video && scene.videoEnd !== undefined && scene.videoEnd - (scene.videoStart ?? 0) < 1 / FPS)
    ctx.addIssue({code: 'custom', path: ['videoEnd'], message: 'Clip out point must follow its in point.'});
}
const localPath = z.string().trim().min(1);
export const projectTitle = z.string().trim().min(1).max(200);
export const projectVersion = z.literal(1).default(1);
export const sceneFrames = z.number().int().positive().max(maxSceneFrames);
export const sceneCaptions = z.array(captionSchema).max(maxCaptions);
export const audioFilename = z.string().regex(/^scene-\d+\.wav$/);
export const storyboardSchema = z.object({
  version: projectVersion,
  title: projectTitle,
  artDirection: artDirectionSchema.optional(),
  sourceMaterial: sourceMaterialSchema.optional(),
  aspectRatio: aspectRatioSchema.default(defaultAspectRatio),
  exportQuality: exportQualitySchema.optional(),
  showCaptions: z.boolean().optional(),
  captionStyle: captionStyleSchema.optional(),
  audioMix: audioMixSchema.optional(),
  branding: storyboardBrandingSchema.optional(),
  pronunciations: pronunciationsSchema.optional(),
  scenes: z
    .array(
      sceneMetadata
        .extend({
          image: localPath.optional(),
          video: localPath.optional(),
          ...videoSettings,
          ...sceneFraming,
          audio: audioFilename.optional(),
          frames: sceneFrames.optional(),
          captions: sceneCaptions.optional(),
        })
        .superRefine((scene, ctx) => {
          if (scene.image && scene.video)
            ctx.addIssue({code: 'custom', path: ['video'], message: 'Choose one visual.'});
          validateVideoSettings(scene, ctx);
          validateSceneFraming(scene, ctx);
        }),
    )
    .min(1)
    .max(maxScenes),
  music: localPath.optional(),
  musicVolume: z.number().min(0).max(1).optional(),
});

export const projectSchema = z
  .object({
    version: projectVersion,
    title: projectTitle,
    artDirection: artDirectionSchema.optional(),
    sourceMaterial: sourceMaterialSchema.optional(),
    aspectRatio: aspectRatioSchema.default(defaultAspectRatio),
    exportQuality: exportQualitySchema.optional(),
    showCaptions: z.boolean().optional(),
    captionStyle: captionStyleSchema.optional(),
    audioMix: audioMixSchema.optional(),
    branding: projectBrandingSchema.optional(),
    pronunciations: pronunciationsSchema.optional(),
    scenes: z
      .array(
        sceneMetadata
          .extend({
            image: z
              .string()
              .regex(/^scene-\d+\.jpg$/)
              .optional(),
            video: z
              .string()
              .regex(/^scene-\d+\.mp4$/)
              .optional(),
            ...videoSettings,
            ...sceneFraming,
            diagram: diagramSchema.optional(),
            audio: audioFilename,
            frames: sceneFrames,
            captions: sceneCaptions,
          })
          .superRefine((scene, ctx) => {
            if (scene.image && scene.video)
              ctx.addIssue({code: 'custom', path: ['video'], message: 'Choose one visual.'});
            validateVideoSettings(scene, ctx);
            validateSceneFraming(scene, ctx);
            scene.captions.forEach((_, index) => {
              const message = captionIssue(scene.captions, index, scene.frames);
              if (message) ctx.addIssue({code: 'custom', path: ['captions', index], message});
            });
          }),
      )
      .min(1)
      .max(maxScenes),
    music: z.literal('music.wav').optional(),
    musicVolume: z.number().min(0).max(1).optional(),
  })
  .refine(({scenes}) => totalFramesFor(scenes) <= maxProjectFrames, 'Projects support up to ten minutes.');

export type Project = z.input<typeof projectSchema>;
export type Scene = Project['scenes'][number];
