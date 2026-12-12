import {access, copyFile, readFile, rm, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {defaultKokoroVoice, type KokoroVoice} from './kokoro-voices.ts';
import {audioFrames, normalizeLogo, normalizeSpeech, normalizeVideo, run, toJpeg} from './media.ts';
import {
  FPS,
  narrationCaptions,
  narrationText,
  type Project,
  type Scene,
  storyboardSchema,
} from './project.ts';
import {applyPronunciations} from './pronunciation.ts';

export async function readStoryboard(path: string) {
  const board = storyboardSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  const scenes = board.scenes.map((scene, index) => {
    if (scene.video) return {...scene, image: undefined, video: resolve(dirname(path), scene.video)};
    if (scene.image) return {...scene, image: resolve(dirname(path), scene.image), video: undefined};
    throw new Error(`Scene ${index + 1} needs an image or video.`);
  });
  const branding = board.branding
    ? {
        ...board.branding,
        logo: board.branding.logo ? resolve(dirname(path), board.branding.logo) : undefined,
      }
    : undefined;
  for (const [index, scene] of scenes.entries()) {
    const visual = scene.video ?? scene.image;
    try {
      await access(visual);
    } catch {
      throw new Error(`Scene ${index + 1} visual could not be opened: ${visual}`);
    }
  }
  if (branding?.logo) {
    try {
      await access(branding.logo);
    } catch {
      throw new Error(`Brand logo could not be opened: ${branding.logo}`);
    }
  }
  return {...board, branding, scenes};
}

type SpeechWeights = {model: string; voices: string};

export async function kokoroRuntime(weights?: SpeechWeights) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const python = join(root, '.kokoro/venv/bin/python');
  const model = weights?.model ?? join(root, '.kokoro/kokoro-v1.0.onnx');
  const voices = weights?.voices ?? join(root, '.kokoro/voices-v1.0.bin');
  try {
    await Promise.all([access(python), access(model), access(voices)]);
  } catch {
    throw new Error('Kokoro is missing. Run pnpm setup:voice from the project directory.');
  }

  return {python, root, model, voices};
}

export async function generateNarration(
  scenes: {
    index: number;
    narration: string;
    kokoroVoice?: KokoroVoice;
    recoveryFingerprint?: string;
  }[],
  directory: string,
  assets: string,
  label = 'batch',
  signal?: AbortSignal,
  weights?: SpeechWeights,
  onSceneReady?: (index: number) => Promise<void>,
) {
  if (!scenes.length) return;
  const {python, root, model, voices} = await kokoroRuntime(weights);
  const input = join(directory, `narration-input-${label}.json`);
  await writeFile(
    input,
    JSON.stringify({
      scenes: scenes.map((scene) => ({...scene, kokoroVoice: scene.kokoroVoice ?? defaultKokoroVoice})),
    }),
  );
  try {
    console.log('Generating narration locally with Kokoro');
    await run(python, [join(root, 'scripts/narrate.py'), input, assets, model, voices], signal);
    for (const {index} of scenes) {
      signal?.throwIfAborted();
      const speech = join(assets, `speech-${index}.wav`);
      await normalizeSpeech(speech, join(assets, `scene-${index}.wav`), signal);
      await onSceneReady?.(index);
      await rm(speech);
    }
  } finally {
    await rm(input, {force: true});
  }
}

export async function buildStoryboard(
  board: Awaited<ReturnType<typeof readStoryboard>>,
  directory: string,
  prepared: {voice?: string; captions?: Scene['captions']; frames?: number}[] = [],
  onScene?: (index: number) => void,
  signal?: AbortSignal,
  weights?: SpeechWeights,
): Promise<Project> {
  const assets = join(directory, 'assets');
  await writeFile(join(directory, 'storyboard.json'), `${JSON.stringify(board, null, 2)}\n`);
  await generateNarration(
    board.scenes.flatMap(({narration, kokoroVoice}, index) =>
      prepared[index]?.voice
        ? []
        : [
            {
              narration: narrationText.parse(applyPronunciations(narration, board.pronunciations)),
              kokoroVoice,
              index: index + 1,
            },
          ],
    ),
    directory,
    assets,
    'batch',
    signal,
    weights,
  );
  const scenes: Project['scenes'] = [];
  for (const [index, scene] of board.scenes.entries()) {
    signal?.throwIfAborted();
    onScene?.(index);
    const id = `scene-${index + 1}`;
    const audio = `${id}.wav`;
    const output = join(assets, audio);
    const timing = prepared[index];
    if (timing?.voice) await copyFile(timing.voice, output);
    const speechFrames = await audioFrames(output, signal);
    const recordedFrames = timing?.voice && timing.frames !== undefined ? timing.frames : speechFrames;
    // A duration supplied without a recording can extend generated speech but must never truncate it.
    const frames = Math.max(recordedFrames, timing?.frames ?? 0);
    const captions =
      (timing?.voice ? timing.captions : undefined) ?? narrationCaptions(scene.narration, frames);
    if (scene.video !== undefined) {
      const video = `${id}.mp4`;
      const duration = await normalizeVideo(scene.video, join(assets, video), signal);
      const videoStart = scene.videoStart ?? 0;
      const videoEnd = scene.videoEnd ?? duration;
      if (videoStart >= duration || videoEnd > duration + 1 / FPS)
        throw new Error(
          `Scene ${index + 1} clip trim is outside its ${duration.toFixed(2)} second duration.`,
        );
      scenes.push({
        name: scene.name,
        sources: scene.sources,
        sourceVerified: scene.sourceVerified,
        mediaAttribution: scene.mediaAttribution,
        mediaLicense: scene.mediaLicense,
        mediaTags: scene.mediaTags,
        artDirectionOverride: scene.artDirectionOverride,
        narration: scene.narration,
        kokoroVoice: scene.kokoroVoice,
        imagePrompt: scene.imagePrompt,
        targetSeconds: scene.targetSeconds,
        speechSeconds: speechFrames / FPS,
        video,
        videoStart,
        videoEnd: Math.min(videoEnd, duration),
        videoSpeed: scene.videoSpeed ?? 1,
        videoPlayback: scene.videoPlayback ?? 'loop',
        focalX: scene.focalX,
        focalY: scene.focalY,
        motion: scene.motion,
        transition: scene.transition,
        audio,
        frames,
        captions,
      });
    } else {
      const image = `${id}.jpg`;
      await toJpeg(scene.image, join(assets, image), signal);
      scenes.push({
        name: scene.name,
        sources: scene.sources,
        sourceVerified: scene.sourceVerified,
        mediaAttribution: scene.mediaAttribution,
        mediaLicense: scene.mediaLicense,
        mediaTags: scene.mediaTags,
        artDirectionOverride: scene.artDirectionOverride,
        narration: scene.narration,
        kokoroVoice: scene.kokoroVoice,
        imagePrompt: scene.imagePrompt,
        targetSeconds: scene.targetSeconds,
        speechSeconds: speechFrames / FPS,
        image,
        focalX: scene.focalX,
        focalY: scene.focalY,
        motion: scene.motion,
        transition: scene.transition,
        audio,
        frames,
        captions,
      });
    }
  }
  const branding = board.branding
    ? {
        ...board.branding,
        logo: board.branding.logo ? ('brand-logo.png' as const) : undefined,
      }
    : undefined;
  if (branding?.logo && board.branding?.logo)
    await normalizeLogo(board.branding.logo, join(assets, branding.logo), signal);
  return {
    title: board.title,
    artDirection: board.artDirection,
    sourceMaterial: board.sourceMaterial,
    aspectRatio: board.aspectRatio,
    exportQuality: board.exportQuality,
    scenes,
    showCaptions: board.showCaptions,
    captionStyle: board.captionStyle,
    audioMix: board.audioMix,
    branding,
    musicVolume: board.musicVolume,
    pronunciations: board.pronunciations,
  };
}
