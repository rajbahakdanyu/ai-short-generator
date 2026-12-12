import {createHash, randomUUID} from 'node:crypto';
import {copyFile, mkdir, rm, stat, writeFile} from 'node:fs/promises';
import {basename, join} from 'node:path';
import type {z} from 'zod';
import {writeJson} from '../src/checkpoint.ts';
import {localSettings} from '../src/local-settings.ts';
import type {LocalStoryboard} from '../src/local-storyboard.ts';
import {planLocalTopic, prepareLocalStoryboard} from '../src/local-topic.ts';
import {normalizeLogo, run, toWav} from '../src/media.ts';
import {buildPaidShort, type PaidStage, type paidBoardSchema} from '../src/paid.ts';
import {projectSchema} from '../src/project.ts';
import type {ProviderActivityInput} from '../src/providers/activity.ts';
import type {PaidProviders} from '../src/providers/config.ts';
import type {ProviderTokenUsage} from '../src/providers/usage.ts';
import {renderShort} from '../src/render.ts';
import type {StoryTemplate} from '../src/story-templates.ts';
import {buildStoryboard, readStoryboard} from '../src/storyboard.ts';
import {
  appendProviderActivity,
  estimatedSpend,
  type Job,
  jobDirectory,
  type ProviderReportedUsage,
  saveJob,
} from './jobs.ts';
import {exportRequest} from './requests.ts';
import {type Upload, uploadPart} from './uploads.ts';

type LocalSettings = z.input<typeof localSettings>;

const reporter = (job: Job) => (detail: string) => {
  job.detail = detail;
};

async function measureStage<T>(
  job: Job,
  stage: NonNullable<Job['stageTimings']>[number]['stage'],
  model: string,
  operation: () => Promise<T>,
) {
  const startedAt = Date.now();
  let outcome: 'succeeded' | 'failed' = 'succeeded';
  try {
    return await operation();
  } catch (error) {
    outcome = 'failed';
    throw error;
  } finally {
    job.stageTimings = [
      ...(job.stageTimings ?? []),
      {id: randomUUID(), stage, model, durationMs: Date.now() - startedAt, outcome},
    ].slice(-30);
  }
}

async function saveProject(job: Job, directory: string, project: unknown) {
  await writeJson(join(directory, 'project.json'), projectSchema.parse(project));
  job.draft = 'project.json';
}

export function providerFingerprint(providers: PaidProviders, video: boolean) {
  const config = {...providers, image: video ? undefined : providers.image};
  const safe = JSON.stringify(config, (key, value) => (key === 'apiKey' ? undefined : value));
  return createHash('sha256').update(safe).digest('hex');
}

export async function renderJob(job: Job, id: string, signal?: AbortSignal) {
  job.phase = 'Rendering video';
  job.detail = 'Encoding MP4';
  job.progress = 0;
  await saveJob(id, job);
  job.file = await measureStage(job, 'render', 'Remotion', () =>
    renderShort(
      jobDirectory(id),
      (progress) => {
        job.progress = progress;
      },
      signal,
    ),
  );
}

export async function runLocalJob(
  topic: string,
  mode: 'direct' | 'plan',
  settings: LocalSettings,
  job: Job,
  id: string,
  signal: AbortSignal,
  forceRegenerate = false,
  sourceMaterial?: string,
) {
  const directory = jobDirectory(id);
  const parsedSettings = localSettings.parse(settings);
  if (mode === 'plan') {
    const board = await measureStage(job, 'script', basename(parsedSettings.scriptModel), () =>
      planLocalTopic(topic, reporter(job), signal, parsedSettings, sourceMaterial),
    );
    await writeJson(join(directory, 'local-storyboard.json'), {...board, settings: parsedSettings});
    job.draft = 'local-storyboard.json';
    await saveJob(id, job);
    return;
  }
  const board = await measureStage(job, 'script', basename(parsedSettings.scriptModel), () =>
    planLocalTopic(topic, reporter(job), signal, parsedSettings, sourceMaterial),
  );
  job.local = {...job.local, mode: 'prepare', settings: parsedSettings, forceRegenerate};
  job.draft = 'local-storyboard.json';
  await writeJson(join(directory, 'local-storyboard.json'), {...board, settings});
  await saveJob(id, job);
  await prepareLocalJob(board, parsedSettings, job, id, signal);
}

export async function prepareLocalJob(
  board: LocalStoryboard,
  settings: LocalSettings,
  job: Job,
  id: string,
  signal: AbortSignal,
) {
  const directory = jobDirectory(id);
  const parsedSettings = localSettings.parse(settings);
  const project = await measureStage(
    job,
    'media',
    `${basename(parsedSettings.imageModel)} + ${basename(parsedSettings.voiceModel)}`,
    () =>
      prepareLocalStoryboard(board, directory, reporter(job), signal, parsedSettings, {
        forceRegenerate: job.local?.forceRegenerate,
      }),
  );
  const upgradingDraft = job.local?.upgradingDraft === true;
  const quickDraft = job.local?.quickDraft === true && !upgradingDraft;
  const exportQuality = upgradingDraft
    ? {preset: 'standard' as const}
    : quickDraft
      ? {preset: 'compact' as const}
      : undefined;
  await saveProject(job, directory, exportQuality ? {...project, exportQuality} : project);
  if (upgradingDraft && job.local) job.local = {...job.local, quickDraft: false, upgradingDraft: false};
  await renderJob(job, id, signal);
}

async function prepareMusic(
  track: string | undefined,
  directory: string,
  signal?: AbortSignal,
): Promise<'music.wav' | undefined> {
  if (!track) return;
  await toWav(track, join(directory, 'assets', 'music.wav'), undefined, signal);
  return 'music.wav';
}

export async function queuePaid(
  input: {
    mode: NonNullable<Job['paid']>['mode'];
    topic?: string;
    storyTemplate?: StoryTemplate;
    storyBeats?: string;
    artDirection?: string;
    sourceMaterial?: string;
    targetDurationSeconds?: number;
    board?: z.infer<typeof paidBoardSchema>;
  },
  providers: PaidProviders,
  job: Job,
  id: string,
  options: {signal: AbortSignal; videoKey?: string},
) {
  const directory = jobDirectory(id);
  await mkdir(join(directory, 'assets'), {recursive: true});
  if (input.mode !== 'plan') {
    await run('ffprobe', ['-version']);
    await run('ffmpeg', ['-version']);
  }
  const {signal, videoKey} = options;
  let ledgerWrites: Promise<void> = Promise.resolve();
  function updateLedger(update: () => Promise<void>) {
    const next = ledgerWrites.then(update);
    ledgerWrites = next.catch(() => {});
    return next;
  }
  async function recordAttempt(stage: PaidStage) {
    await updateLedger(async () => {
      signal.throwIfAborted();
      const attempts = {...(job.usage ?? {script: 0, visual: 0, voice: 0})};
      attempts[stage]++;
      if (job.estimate && estimatedSpend(attempts, job.estimate) > job.estimate.limit + 1e-8)
        throw new Error(
          'Estimated spending limit reached. Raise the limit to submit additional provider requests.',
        );
      job.usage = attempts;
      await saveJob(id, job);
      signal.throwIfAborted();
    });
  }
  async function recordProviderUsage(
    stage: PaidStage,
    provider: string,
    model: string,
    usage: ProviderTokenUsage,
  ) {
    await updateLedger(async () => {
      const reports = job.providerReportedUsage ?? [];
      const previous = reports.find(
        (entry) => entry.stage === stage && entry.provider === provider && entry.model === model,
      );
      const sum = (key: keyof ProviderTokenUsage) => {
        const oldValue = previous?.[key];
        const newValue = usage[key];
        return oldValue === undefined && newValue === undefined
          ? undefined
          : (oldValue ?? 0) + (newValue ?? 0);
      };
      const report: ProviderReportedUsage = {
        stage,
        provider,
        model,
        responses: (previous?.responses ?? 0) + 1,
        inputTokens: sum('inputTokens'),
        outputTokens: sum('outputTokens'),
        totalTokens: sum('totalTokens'),
      };
      job.providerReportedUsage = [
        ...reports.filter(
          (entry) => entry.stage !== stage || entry.provider !== provider || entry.model !== model,
        ),
        report,
      ];
      await saveJob(id, job);
    });
  }
  async function recordProviderActivity(activity: ProviderActivityInput) {
    await updateLedger(async () => {
      appendProviderActivity(job, activity);
      await saveJob(id, job);
    });
  }
  const soundtrack = join(directory, 'soundtrack.source');
  const soundtrackExists = await stat(soundtrack).then(
    () => true,
    () => false,
  );
  if (soundtrackExists) {
    job.detail = 'Preparing soundtrack';
    await prepareMusic(soundtrack, directory, signal);
    await rm(soundtrack);
  }
  const music = await stat(join(directory, 'assets', 'music.wav')).then(
    () => 'music.wav' as const,
    () => undefined,
  );
  const result = await buildPaidShort(providers, input.topic ?? '', directory, {
    signal,
    videoKey,
    beforeRequest: recordAttempt,
    onProviderUsage: recordProviderUsage,
    onProviderActivity: recordProviderActivity,
    storyTemplate: input.storyTemplate,
    storyBeats: input.storyBeats,
    artDirection: input.artDirection,
    sourceMaterial: input.sourceMaterial,
    targetDurationSeconds: input.targetDurationSeconds,
    approvedBoard: input.board,
    async report(detail, progress) {
      job.detail = detail;
      job.progress = Math.max(job.progress, progress);
      if (progress >= 0.08) job.draft = 'storyboard.json';
      await saveJob(id, {...job});
    },
  });
  signal.throwIfAborted();
  if (typeof result === 'string') {
    job.draft = 'storyboard.json';
    return;
  }
  await saveProject(job, directory, {...result, music});
  if (input.mode === 'export') await renderJob(job, id, signal);
}

export async function queueExport(form: Upload, job: Job, id: string, signal: AbortSignal) {
  const {
    title,
    aspectRatio,
    sourceMaterial,
    exportQuality,
    scenes,
    artDirection,
    musicVolume,
    showCaptions,
    captionStyle,
    audioMix,
    branding,
    pronunciations,
  } = exportRequest.parse(JSON.parse(String(form.fields.get('storyboard'))));
  const directory = jobDirectory(id);
  await mkdir(join(directory, 'assets'), {recursive: true});

  const source = [];
  const prepared: Parameters<typeof buildStoryboard>[2] = [];
  for (const [index, scene] of scenes.entries()) {
    signal.throwIfAborted();
    job.detail = `Preparing scene ${index + 1} of ${scenes.length}`;
    job.progress = (0.35 * index) / scenes.length;
    const filename = `input-${index + 1}.${scene.kind === 'video' ? 'mp4' : 'image'}`;
    await copyFile(uploadPart(form, `visual-${index}`), join(directory, filename));
    source.push({
      name: scene.name,
      sources: scene.sources,
      sourceVerified: scene.sourceVerified,
      mediaAttribution: scene.mediaAttribution,
      mediaLicense: scene.mediaLicense,
      mediaTags: scene.mediaTags,
      narration: scene.narration,
      imagePrompt: scene.imagePrompt,
      artDirectionOverride: scene.artDirectionOverride,
      kokoroVoice: scene.kokoroVoice,
      targetSeconds: scene.targetSeconds,
      videoStart: scene.videoStart,
      videoEnd: scene.videoEnd,
      videoSpeed: scene.videoSpeed,
      videoPlayback: scene.videoPlayback,
      focalX: scene.focalX,
      focalY: scene.focalY,
      motion: scene.motion,
      transition: scene.transition,
      [scene.kind]: filename,
    });
    let voice: string | undefined;
    if (form.files.has(`voice-${index}`)) {
      voice = join(directory, `voice-${index + 1}.wav`);
      await toWav(uploadPart(form, `voice-${index}`), voice, 120, signal);
    }
    prepared.push({voice, captions: scene.captions, frames: scene.frames});
  }

  const storyboard = join(directory, 'storyboard.json');
  await writeFile(
    storyboard,
    `${JSON.stringify(
      {
        title,
        sourceMaterial,
        artDirection,
        aspectRatio,
        exportQuality,
        scenes: source,
        showCaptions,
        captionStyle,
        audioMix,
        branding,
        pronunciations,
      },
      null,
      2,
    )}\n`,
  );
  const music = await prepareMusic(
    form.files.has('music') ? uploadPart(form, 'music') : undefined,
    directory,
    signal,
  );
  const project = await measureStage(job, 'media', 'Uploaded media', async () =>
    buildStoryboard(
      await readStoryboard(storyboard),
      directory,
      prepared,
      (index) => {
        job.detail = `Processing media for scene ${index + 1} of ${scenes.length}`;
        job.progress = 0.35 + (0.65 * index) / scenes.length;
      },
      signal,
    ),
  );
  let projectBranding = project.branding;
  if (branding && form.files.has('brand-logo')) {
    const logo = join(directory, 'brand-logo-upload');
    await copyFile(uploadPart(form, 'brand-logo'), logo);
    try {
      await normalizeLogo(logo, join(directory, 'assets/brand-logo.png'), signal);
    } finally {
      await rm(logo, {force: true});
    }
    projectBranding = {...branding, logo: 'brand-logo.png'};
  }
  await saveProject(job, directory, {...project, branding: projectBranding, music, musicVolume});
  await renderJob(job, id, signal);
}
