import {createHash, randomUUID} from 'node:crypto';
import {rmSync} from 'node:fs';
import {cp, mkdtemp, readFile, rename, rm, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';
import {makeCancelSignal, renderMedia, selectComposition} from '@remotion/renderer';
import {writeAtomic} from './checkpoint.ts';
import type {Diagram} from './diagram.tsx';
import {resolveExportQuality} from './export-quality.ts';
import {mixAudio} from './mix-audio.ts';
import {projectSchema} from './project.ts';
import {subtitleText} from './subtitles.ts';

const compositionSources = [
  'diagram.tsx',
  'video.tsx',
  'composition.tsx',
  'audio-mix.ts',
  'branding.ts',
  'scene-layout.ts',
  'export-quality.ts',
  'caption-style.ts',
  'pronunciation.ts',
  'project.ts',
  'timing.ts',
  'kokoro-voices.ts',
];
let template: {signature: string; bundle: Promise<string>} | undefined;

async function projectBundle(assets: string) {
  const sources = await Promise.all(
    compositionSources.map((file) => readFile(new URL(file, import.meta.url))),
  );
  const hash = createHash('sha256');
  for (const source of sources) hash.update(source);
  const signature = hash.digest('hex');
  if (template?.signature !== signature) {
    const previous = template;
    const pending = (async () => {
      const directory = await mkdtemp(join(tmpdir(), 'short-studio-template-'));
      try {
        const serveUrl = await bundle({
          entryPoint: fileURLToPath(new URL('./video.tsx', import.meta.url)),
          outDir: directory,
          publicDir: join(directory, 'empty-public'),
        });
        process.once('exit', () => rmSync(directory, {recursive: true, force: true}));
        return serveUrl;
      } catch (error) {
        await rm(directory, {recursive: true, force: true});
        throw error;
      }
    })();
    template = {signature, bundle: pending};
    void pending.catch(() => {
      if (template?.bundle === pending) template = previous;
    });
  }
  const source = await template.bundle;
  const directory = await mkdtemp(join(tmpdir(), 'short-studio-render-'));
  try {
    await cp(source, directory, {recursive: true});
    await rm(join(directory, 'public'), {recursive: true, force: true});
    await symlink(resolve(assets), join(directory, 'public'), 'junction');
    return directory;
  } catch (error) {
    await rm(directory, {recursive: true, force: true});
    throw error;
  }
}

export async function renderShort(
  directory: string,
  reportProgress?: (progress: number) => void,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const project = projectSchema.parse(JSON.parse(await readFile(join(directory, 'project.json'), 'utf8')));
  const {scale, crf} = resolveExportQuality(project.aspectRatio, project.exportQuality);
  const mixedAudio = project.audioMix?.enabled ? `mix-${randomUUID()}.wav` : undefined;
  const inputProps = {...project, mixedAudio};
  const srt = subtitleText(inputProps.scenes, 'srt');
  const vtt = subtitleText(inputProps.scenes, 'vtt');
  const serveUrl = await projectBundle(join(directory, 'assets'));
  const output = join(directory, 'short.mp4');
  const temporaryOutput = join(directory, `short-${randomUUID()}.mp4`);

  const {cancel, cancelSignal} = makeCancelSignal();
  signal?.addEventListener('abort', cancel, {once: true});
  try {
    signal?.throwIfAborted();
    if (mixedAudio && project.audioMix) {
      const assets = join(directory, 'assets');
      await mixAudio(
        {
          scenes: project.scenes.map((scene) => ({frames: scene.frames, audio: join(assets, scene.audio)})),
          music: project.music ? join(assets, project.music) : undefined,
          musicVolume: project.musicVolume,
          audioMix: project.audioMix,
        },
        join(assets, mixedAudio),
        signal,
      );
    }
    const composition = await selectComposition({serveUrl, id: 'EducationalShort', inputProps});
    let lastProgress = -1;
    signal?.throwIfAborted();
    await renderMedia({
      cancelSignal,
      timeoutInMilliseconds: 60_000,
      composition,
      serveUrl,
      inputProps,
      codec: 'h264',
      scale,
      crf,
      offthreadVideoCacheSizeInBytes: 256 * 1024 * 1024,
      offthreadVideoThreads: 2,
      audioCodec: 'aac',
      pixelFormat: 'yuv420p',
      outputLocation: temporaryOutput,
      concurrency: 3,
      onProgress: ({progress}) => {
        reportProgress?.(progress);
        const milestone = Math.floor(progress * 4);
        if (milestone > lastProgress) {
          console.log(`Rendering ${milestone * 25}%`);
          lastProgress = milestone;
        }
      },
    });
    signal?.throwIfAborted();
    await writeAtomic(join(directory, 'short.srt'), srt);
    await writeAtomic(join(directory, 'short.vtt'), vtt);
    await rename(temporaryOutput, output);
    return output;
  } finally {
    signal?.removeEventListener('abort', cancel);
    await Promise.all([
      rm(temporaryOutput, {force: true}),
      rm(serveUrl, {recursive: true, force: true}),
      mixedAudio ? rm(join(directory, 'assets', mixedAudio), {force: true}) : undefined,
    ]);
  }
}

export async function renderDiagrams(
  directory: string,
  diagrams: Diagram[],
  signal?: AbortSignal,
  sceneIndexes = diagrams.map((_, index) => index + 1),
  onSceneComplete?: (sceneIndex: number, artifact: string) => Promise<void>,
) {
  if (sceneIndexes.length !== diagrams.length)
    throw new Error('Each diagram must have a matching scene index.');
  const serveUrl = await projectBundle(join(directory, 'assets'));
  const {cancel, cancelSignal} = makeCancelSignal();
  signal?.addEventListener('abort', cancel, {once: true});
  try {
    for (const [index, inputProps] of diagrams.entries()) {
      signal?.throwIfAborted();
      const sceneIndex = sceneIndexes[index];
      const output = join(directory, `diagram-${sceneIndex}.mp4`);
      const temporaryOutput = `${output}.${randomUUID()}.tmp.mp4`;
      const composition = await selectComposition({serveUrl, id: 'DiagramClip', inputProps});
      signal?.throwIfAborted();
      try {
        await renderMedia({
          serveUrl,
          composition,
          inputProps,
          cancelSignal,
          codec: 'h264',
          muted: true,
          concurrency: 3,
          outputLocation: temporaryOutput,
        });
        signal?.throwIfAborted();
        await rename(temporaryOutput, output);
        await onSceneComplete?.(sceneIndex, output);
      } finally {
        await rm(temporaryOutput, {force: true});
      }
    }
  } finally {
    signal?.removeEventListener('abort', cancel);
    await rm(serveUrl, {recursive: true, force: true});
  }
}
