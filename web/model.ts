import type {AudioMix} from '../src/audio-mix.ts';
import type {ProjectBranding} from '../src/branding.ts';
import type {CaptionStyle} from '../src/caption-style.ts';
import type {ExportQuality} from '../src/export-quality.ts';
import type {KokoroVoice} from '../src/kokoro-voices.ts';
import type {CameraMotion, Scene, SceneTransition} from '../src/project.ts';
import type {Pronunciation} from '../src/pronunciation.ts';
import type {PaidSelection} from '../src/providers/catalog.ts';
import type {AspectRatio} from '../src/scene-layout.ts';
import type {StoryTemplate} from '../src/story-templates.ts';
import {FPS, narrationCaptions} from '../src/timing.ts';

export type Asset = {
  name: string;
  kind: 'image' | 'video' | 'audio';
  source: string | Blob;
  tags?: string[];
  attribution?: string;
  license?: string;
};
export type DraftBranding = Omit<ProjectBranding, 'logo'> & {logo?: Asset};
export type DraftScene = {
  id: string;
  name: string;
  narration: string;
  media?: Asset;
  voice?: Asset;
  kokoroVoice?: KokoroVoice;
  seconds?: number;
  targetSeconds?: number;
  speechSeconds?: number;
  frames?: number;
  imagePrompt?: string;
  artDirectionOverride?: string;
  videoStart?: number;
  videoEnd?: number;
  videoSpeed?: number;
  videoPlayback?: 'loop' | 'freeze';
  focalX?: number;
  focalY?: number;
  motion?: CameraMotion;
  transition?: SceneTransition;
  sources?: string;
  sourceVerified?: boolean;
  voiceOutdated?: boolean;
  captions?: Scene['captions'];
};
export type Draft = {
  title: string;
  artDirection?: string;
  sourceMaterial?: string;
  aspectRatio?: AspectRatio;
  exportQuality?: ExportQuality;
  scenes: DraftScene[];
  music?: Asset;
  musicVolume?: number;
  showCaptions?: boolean;
  captionStyle?: CaptionStyle;
  audioMix?: AudioMix;
  branding?: DraftBranding;
  pronunciations?: Pronunciation[];
};
export type Job = {
  phase:
    | 'Uploading media'
    | 'Queued'
    | 'Preparing scenes'
    | 'Rendering video'
    | 'Complete'
    | 'Failed'
    | 'Cancelled';
  progress: number;
  error?: string;
  id?: string;
  hasDraft?: boolean;
  hasVideo?: boolean;
  hasCaptions?: boolean;
  hasStoryboard?: boolean;
  quickDraft?: boolean;
  upgradingDraft?: boolean;
  localMode?: 'direct' | 'plan' | 'prepare';
  detail?: string;
  startedAt?: number;
  finishedAt?: number;
  durationMs?: number;
  stageTimings?: {
    id: string;
    stage: 'script' | 'media' | 'render';
    model: string;
    durationMs: number;
    outcome: 'succeeded' | 'failed';
  }[];
  resumable?: boolean;
  resumeNeedsProviders?: boolean;
  queuePosition?: number;
  requiresCredentials?: boolean;
  forceRegenerate?: boolean;
  usage?: {script: number; visual: number; voice: number};
  providerReportedUsage?: {
    stage: 'script' | 'visual' | 'voice';
    provider: string;
    model: string;
    responses: number;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  }[];
  providerActivity?: {
    id: string;
    timestamp: number;
    stage: 'script' | 'visual' | 'voice';
    provider: string;
    model: string;
    outcome: 'started' | 'succeeded' | 'failed';
    durationMs?: number;
  }[];
  spendingLimit?: number;
  estimatedSpend?: number;
  estimatedRates?: {script: number; visual: number; voice: number};
  confirmedSpend?: null;
};
export type JobSummary = {
  id: string;
  target: string;
  startedAt: number;
  phase: string;
  bytes: number;
  finalBytes: number;
  intermediateBytes: number;
};
export type StorageReport = {
  models: {
    name: string;
    location: string;
    bytes: number;
    status: 'ready' | 'missing' | 'symlink' | 'too-large';
  }[];
  caches: {name: string; location: string; bytes: number}[];
  jobs: JobSummary[];
  totals: {
    modelsBytes: number;
    cacheBytes: number;
    intermediateBytes: number;
    finalOutputBytes: number;
  };
};
export type StudioDialog =
  | 'local'
  | 'local-review'
  | 'script'
  | 'new'
  | 'sample'
  | 'export'
  | 'diagnostics'
  | 'model-manager'
  | 'paid'
  | 'brand-kits'
  | 'import'
  | 'library'
  | 'outputs'
  | 'queue';
export type PaidInput = {
  topic: string;
  storyTemplate?: StoryTemplate;
  storyBeats?: string;
  artDirection?: string;
  sourceMaterial?: string;
  targetDurationSeconds?: number;
  mode: 'plan' | 'prepare' | 'export';
  selection: PaidSelection;
  video?: boolean;
  videoKey?: string;
  board?: {
    title: string;
    artDirection?: string;
    sourceMaterial?: string;
    pronunciations?: Pronunciation[];
    scenes: Pick<
      DraftScene,
      | 'name'
      | 'narration'
      | 'imagePrompt'
      | 'artDirectionOverride'
      | 'sources'
      | 'sourceVerified'
      | 'targetSeconds'
      | 'speechSeconds'
    >[];
  };
  resumeLimit?: number;
  estimate?: {script: number; visual: number; voice: number; limit: number};
};

export const secondsFor = (scene: DraftScene) =>
  (scene.voiceOutdated ? undefined : scene.seconds) ??
  Math.max(2, scene.narration.trim().split(/\s+/).filter(Boolean).length / 2.5);
export const framesFor = (scene: DraftScene) =>
  (scene.voiceOutdated ? undefined : scene.frames) ?? Math.ceil(secondsFor(scene) * FPS) + 3;
export const captionsFor = (scene: DraftScene) =>
  (scene.voiceOutdated ? undefined : scene.captions) ??
  (scene.narration.trim() ? narrationCaptions(scene.narration.trim(), framesFor(scene)) : []);

export function freshScene(narration = ''): DraftScene {
  return {id: crypto.randomUUID(), name: 'Untitled scene', narration};
}

export function formatTime(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export const sceneNumber = (index: number) => String(index + 1).padStart(2, '0');
