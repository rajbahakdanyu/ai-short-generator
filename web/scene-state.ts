import {audioMixSchema} from '../src/audio-mix.ts';
import {exportBrandingSchema} from '../src/branding.ts';
import {defaultKokoroVoice} from '../src/kokoro-voices.ts';
import {
  captionIssue,
  FPS,
  maxCaptions,
  maxProjectFrames,
  maxSceneFrames,
  maxScenes,
  narrationText,
} from '../src/project.ts';
import {applyPronunciations, type Pronunciation, pronunciationsSchema} from '../src/pronunciation.ts';
import {type Asset, type Draft, type DraftScene, framesFor, freshScene} from './model.ts';

export function patchSceneWithInvalidation(scene: DraftScene, patch: Partial<DraftScene>): DraftScene {
  const narrationChanged = 'narration' in patch && patch.narration !== scene.narration;
  const sourcesChanged = 'sources' in patch && patch.sources !== scene.sources;
  const voiceChanged =
    'kokoroVoice' in patch &&
    (patch.kokoroVoice ?? defaultKokoroVoice) !== (scene.kokoroVoice ?? defaultKokoroVoice);
  const replacesVoice = Object.hasOwn(patch, 'voice') && patch.voice !== scene.voice;
  const updated = {
    ...scene,
    ...patch,
    sourceVerified:
      narrationChanged || sourcesChanged ? false : (patch.sourceVerified ?? scene.sourceVerified),
  };
  return scene.voice && !replacesVoice && patch.voiceOutdated !== false && (narrationChanged || voiceChanged)
    ? {...updated, voiceOutdated: true}
    : updated;
}

export function newRecording(voice: Asset, seconds: number): Partial<DraftScene> {
  return {
    voice,
    seconds,
    speechSeconds: seconds,
    frames: undefined,
    captions: undefined,
    voiceOutdated: false,
  };
}

export function newVisual(media: Asset): Partial<DraftScene> {
  return {
    media,
    videoStart: undefined,
    videoEnd: undefined,
    videoSpeed: undefined,
    videoPlayback: undefined,
    focalX: undefined,
    focalY: undefined,
    motion: undefined,
  };
}

export function exportSceneTiming(scene: DraftScene) {
  if (scene.voiceOutdated) return {};
  return {frames: scene.frames, captions: scene.voice ? scene.captions : undefined};
}

export function applySelectedRewrite(
  currentNarration: string,
  selection: {narration: string; start: number; end: number; selectedText: string},
  rewrite: string,
) {
  if (
    currentNarration !== selection.narration ||
    selection.start < 0 ||
    selection.end <= selection.start ||
    selection.end > currentNarration.length ||
    currentNarration.slice(selection.start, selection.end) !== selection.selectedText
  )
    throw new Error('Narration changed after selection. Select the text again before applying a rewrite.');
  return currentNarration.slice(0, selection.start) + rewrite + currentNarration.slice(selection.end);
}

export function durationBudgetStatus(
  scene: Pick<DraftScene, 'targetSeconds' | 'speechSeconds' | 'voiceOutdated' | 'voice'>,
) {
  if (
    !scene.voice ||
    scene.voiceOutdated ||
    scene.targetSeconds === undefined ||
    scene.speechSeconds === undefined
  )
    return;
  return {
    targetSeconds: scene.targetSeconds,
    measuredSeconds: scene.speechSeconds,
    differenceSeconds: scene.speechSeconds - scene.targetSeconds,
  };
}

export function restoreSceneVersion(current: DraftScene, version: DraftScene) {
  const restored = structuredClone(version);
  if (current.voiceOutdated && restored.voice) restored.voiceOutdated = true;
  return restored;
}

export function exportStoryboard(draft: Draft) {
  return {
    title: draft.title,
    artDirection: draft.artDirection,
    sourceMaterial: draft.sourceMaterial,
    aspectRatio: draft.aspectRatio,
    exportQuality: draft.exportQuality,
    musicVolume: draft.musicVolume,
    showCaptions: draft.showCaptions,
    captionStyle: draft.captionStyle,
    audioMix: draft.audioMix,
    branding: draft.branding
      ? exportBrandingSchema.parse({
          name: draft.branding.name,
          palette: draft.branding.palette,
          titleCard: draft.branding.titleCard,
          endCard: draft.branding.endCard,
        })
      : undefined,
    pronunciations: draft.pronunciations,
    scenes: draft.scenes.map((scene) => ({
      name: scene.name,
      sources: scene.sources,
      sourceVerified: scene.sourceVerified,
      mediaAttribution: scene.media?.attribution,
      mediaLicense: scene.media?.license,
      mediaTags: scene.media?.tags,
      narration: scene.narration,
      artDirectionOverride: scene.artDirectionOverride,
      kokoroVoice: scene.kokoroVoice,
      targetSeconds: scene.targetSeconds,
      speechSeconds: scene.voiceOutdated ? undefined : scene.speechSeconds,
      videoStart: scene.videoStart,
      videoEnd: scene.videoEnd,
      videoSpeed: scene.videoSpeed,
      videoPlayback: scene.videoPlayback,
      focalX: scene.focalX,
      focalY: scene.focalY,
      motion: scene.motion,
      transition: scene.transition,
      kind: scene.media?.kind,
      ...exportSceneTiming(scene),
      imagePrompt: scene.imagePrompt,
    })),
  };
}

export function applyBrandKit(
  draft: Draft,
  branding: Draft['branding'],
  captionStyle: Draft['captionStyle'],
): Draft {
  return {...draft, branding: branding ? {...branding} : undefined, captionStyle};
}

export function withPronunciations(draft: Draft, pronunciations: Pronunciation[]): Draft {
  return {
    ...draft,
    pronunciations: pronunciations.length ? pronunciations : undefined,
    scenes: draft.scenes.map((scene) =>
      applyPronunciations(scene.narration, draft.pronunciations) ===
      applyPronunciations(scene.narration, pronunciations)
        ? scene
        : {...scene, voiceOutdated: scene.voiceOutdated || !!scene.voice},
    ),
  };
}

export function scriptScenes(script: string): DraftScene[] {
  const paragraphs = script
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (paragraphs.length > maxScenes || paragraphs.some((part) => part.length > 4000))
    throw new Error('Scripts support 100 scenes and 4,000 narration characters per scene.');
  return paragraphs.map((part, i) => ({...freshScene(part), name: `Scene ${i + 1}`}));
}

export function exportIssue(draft: Draft) {
  if (
    draft.branding &&
    !exportBrandingSchema.safeParse({
      name: draft.branding.name,
      palette: draft.branding.palette,
      titleCard: draft.branding.titleCard,
      endCard: draft.branding.endCard,
    }).success
  )
    return 'Fix invalid brand-kit settings';
  if (!audioMixSchema.optional().safeParse(draft.audioMix).success) return 'Fix invalid audio-mix settings';
  if (!pronunciationsSchema.safeParse(draft.pronunciations ?? []).success)
    return 'Fix invalid pronunciation dictionary entries';
  if (
    draft.scenes.some(
      (scene) =>
        scene.narration.trim() &&
        !narrationText.safeParse(applyPronunciations(scene.narration, draft.pronunciations)).success,
    )
  )
    return 'Spoken narration must fit 4,000 characters per scene, including pronunciation overrides';
  const invalidCaptions = draft.scenes.some((scene) => {
    const {captions} = exportSceneTiming(scene);
    return (
      captions &&
      (captions.length > maxCaptions ||
        captions.some((_, index) => captionIssue(captions, index, framesFor(scene))))
    );
  });
  if (invalidCaptions) return 'Fix empty captions or invalid caption times';
  const frames = draft.scenes.map(framesFor);
  const invalidVideoSettings = draft.scenes.some((scene) => {
    const hasSettings =
      scene.videoStart !== undefined ||
      scene.videoEnd !== undefined ||
      scene.videoSpeed !== undefined ||
      scene.videoPlayback !== undefined;
    if (scene.media?.kind !== 'video') return hasSettings;
    return (
      (scene.videoEnd !== undefined && scene.videoEnd - (scene.videoStart ?? 0) < 1 / FPS) ||
      (scene.videoSpeed !== undefined && (scene.videoSpeed < 0.25 || scene.videoSpeed > 4))
    );
  });
  if (invalidVideoSettings) return 'Fix video clip trim and playback settings';
  if (
    draft.scenes.length > maxScenes ||
    frames.some((count) => count > maxSceneFrames) ||
    frames.reduce((sum, count) => sum + count, 0) > maxProjectFrames
  )
    return 'Projects support 100 scenes, two minutes per scene and ten minutes total';
  if (!draft.title.trim() || draft.scenes.some((scene) => !scene.narration.trim() || !scene.media))
    return 'Add a title, narration and visual to each scene';
}
