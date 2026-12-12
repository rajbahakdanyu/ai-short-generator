import {randomUUID} from 'node:crypto';
import {lstat, mkdir, readdir, readFile, rm, stat} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import type {z} from 'zod';
import {ifMissing, readOptional, writeJson} from '../src/checkpoint.ts';
import type {localSettings} from '../src/local-settings.ts';
import {type LocalStoryboard, localStoryboardSchema} from '../src/local-storyboard.ts';
import {type PaidStage, paidBoardSchema} from '../src/paid.ts';
import type {ProviderActivityEvent, ProviderActivityInput} from '../src/providers/activity.ts';
import type {ProviderTokenUsage} from '../src/providers/usage.ts';
import {hardwareTimingKey} from './timing.ts';

export const jobDirectory = (id: string) => resolve('output', `studio-${id}`);
export const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export type Usage = Record<PaidStage, number>;
export type Estimate = Record<PaidStage | 'limit', number>;
export type ProviderReportedUsage = {
  stage: PaidStage;
  provider: string;
  model: string;
  responses: number;
} & ProviderTokenUsage;
export const maxProviderActivityEvents = 250;

export type QueuePayload =
  | {kind: 'paid'; input: unknown}
  | {kind: 'local'; input: unknown}
  | {kind: 'render'}
  | {kind: 'export'; fields: Record<string, string>; files: {key: string; name: string}[]};

export function estimatedSpend(usage: Usage, estimate: Estimate) {
  return usage.script * estimate.script + usage.visual * estimate.visual + usage.voice * estimate.voice;
}

export function appendProviderActivity(job: Job, activity: ProviderActivityInput) {
  job.providerActivity = [
    ...(job.providerActivity ?? []),
    {
      stage: activity.stage,
      provider: activity.provider,
      model: activity.model,
      outcome: activity.outcome,
      ...(activity.durationMs !== undefined ? {durationMs: activity.durationMs} : {}),
      id: randomUUID(),
      timestamp: Date.now(),
    },
  ].slice(-maxProviderActivityEvents);
}

export type Job = {
  phase: 'Queued' | 'Preparing scenes' | 'Rendering video' | 'Complete' | 'Failed' | 'Cancelled';
  progress: number;
  queue?: QueuePayload;
  file?: string;
  draft?: 'project.json' | 'storyboard.json' | 'local-storyboard.json';
  error?: string;
  detail?: string;
  startedAt: number;
  finishedAt?: number;
  durationMs?: number;
  hardwareKey?: string;
  timingProfile?: string;
  stageTimings?: {
    id: string;
    stage: 'script' | 'media' | 'render';
    model: string;
    durationMs: number;
    outcome: 'succeeded' | 'failed';
  }[];
  usage?: Usage;
  providerReportedUsage?: ProviderReportedUsage[];
  providerActivity?: ProviderActivityEvent[];
  estimate?: Estimate;
  paid?: {mode: 'plan' | 'prepare' | 'export'; video: boolean; fingerprint: string};
  local?: {
    mode: 'direct' | 'plan' | 'prepare';
    settings: z.infer<typeof localSettings>;
    forceRegenerate?: boolean;
    quickDraft?: boolean;
    upgradingDraft?: boolean;
  };
};

const writes = new Map<string, Promise<void>>();
let queueOrderWrite = Promise.resolve();
export async function saveJob(id: string, job: Job) {
  const snapshot = structuredClone(job);
  const previous = writes.get(id);
  const write = (previous?.catch(() => {}) ?? Promise.resolve()).then(() =>
    writeJson(join(jobDirectory(id), 'job.json'), snapshot),
  );
  writes.set(id, write);
  try {
    await write;
  } finally {
    if (writes.get(id) === write) writes.delete(id);
  }
}

export async function saveQueueOrder(ids: string[]) {
  const snapshot = [...ids];
  const write = queueOrderWrite
    .catch(() => {})
    .then(async () => {
      await mkdir(resolve('output'), {recursive: true});
      await writeJson(join(resolve('output'), 'studio-queue.json'), snapshot);
    });
  queueOrderWrite = write;
  await write;
}

export async function readQueueOrder() {
  const manifest = await readOptional(join(resolve('output'), 'studio-queue.json'));
  if (!manifest) return [];
  const ids: unknown = JSON.parse(manifest.toString());
  if (
    !Array.isArray(ids) ||
    !ids.every((id) => typeof id === 'string' && idPattern.test(id)) ||
    new Set(ids).size !== ids.length
  )
    throw new Error('The saved Studio queue is invalid.');
  return ids;
}

export async function readJob(id: string): Promise<Job | undefined> {
  const manifest = await readOptional(join(jobDirectory(id), 'job.json'));
  if (!manifest) return;
  const job: Job = JSON.parse(manifest.toString());
  if (job.phase === 'Preparing scenes' || job.phase === 'Rendering video') {
    const directory = jobDirectory(id);
    const has = async (filename: string) =>
      (await stat(join(directory, filename)).catch(ifMissing(undefined)))?.isFile() === true;
    let draft = job.draft;
    if (!draft && (await has('project.json'))) draft = 'project.json';
    if (!draft && job.paid && (await has('storyboard.json'))) draft = 'storyboard.json';
    if (!draft && job.local && (await has('local-storyboard.json'))) draft = 'local-storyboard.json';
    const completedPlan = job.local?.mode === 'plan' && draft === 'local-storyboard.json';
    return {
      ...job,
      draft,
      phase: completedPlan ? 'Complete' : 'Failed',
      error: completedPlan ? undefined : 'Studio restarted during generation. Saved stages are available.',
    };
  }
  return job;
}

export async function createJob(id: string, paid?: Job['paid']) {
  await mkdir(join(jobDirectory(id), 'assets'), {recursive: true});
  const job: Job = {
    phase: 'Preparing scenes',
    progress: 0,
    startedAt: Date.now(),
    hardwareKey: hardwareTimingKey(),
    paid,
  };
  await saveJob(id, job);
  return job;
}

export function restartJob(id: string, job: Job, phase: Job['phase']) {
  job.phase = phase;
  job.error = undefined;
  job.startedAt = Date.now();
  job.finishedAt = undefined;
  job.durationMs = undefined;
  job.timingProfile = undefined;
  job.stageTimings = undefined;
  return saveJob(id, job);
}

export const isResumable = (job: Job) => !!job.draft && (job.phase === 'Failed' || job.phase === 'Cancelled');

export function jobStatus(job: Job) {
  return {
    phase: job.phase,
    queueKind: job.queue?.kind,
    progress: job.progress,
    error: job.error,
    detail: job.detail,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    durationMs: job.durationMs,
    stageTimings: job.stageTimings,
    usage: job.usage,
    providerReportedUsage: job.providerReportedUsage,
    providerActivity: job.providerActivity,
    spendingLimit: job.estimate?.limit,
    estimatedSpend: job.usage && job.estimate ? estimatedSpend(job.usage, job.estimate) : undefined,
    estimatedRates: job.estimate
      ? {script: job.estimate.script, visual: job.estimate.visual, voice: job.estimate.voice}
      : undefined,
    confirmedSpend: null,
    resumable: isResumable(job),
    resumeNeedsProviders: !!job.paid,
    forceRegenerate: job.local?.forceRegenerate ?? false,
    quickDraft: job.local?.quickDraft ?? false,
    upgradingDraft: job.local?.upgradingDraft ?? false,
    hasVideo: !!job.file,
    hasDraft: !!job.draft,
    hasCaptions: job.draft === 'project.json',
    hasStoryboard: job.draft === 'local-storyboard.json',
    localMode: job.local?.mode,
  };
}

const readJsonFile = async (path: string) => JSON.parse(await readFile(path, 'utf8')) as unknown;

export async function readLocalBoard(id: string, settings: z.infer<typeof localSettings>) {
  const saved = await readJsonFile(join(jobDirectory(id), 'local-storyboard.json'));
  return localStoryboardSchema(settings).parse(saved) as LocalStoryboard;
}

export async function readDraft(id: string, draft: NonNullable<Job['draft']>, local: Job['local']) {
  const directory = jobDirectory(id);
  const manifest = await readJsonFile(join(directory, draft));
  if (draft === 'project.json') return {kind: 'project', manifest};
  if (draft === 'local-storyboard.json' && local) {
    const board = localStoryboardSchema(local.settings).parse(manifest);
    return {kind: 'local-storyboard', manifest: {...board, settings: local.settings}};
  }
  const board = paidBoardSchema.parse(manifest);
  const scenes = await Promise.all(
    board.scenes.map(async (scene, index) => {
      const prepared = await readOptional(join(directory, `scene-${index + 1}.json`));
      return prepared ? JSON.parse(prepared.toString()) : scene;
    }),
  );
  return {kind: 'storyboard', manifest: {...board, scenes}};
}

/** Job files are replaced atomically while generating, so entries may vanish between listing and stat. */
export async function directorySize(directory: string): Promise<number> {
  const info = await lstat(directory).catch(ifMissing(undefined));
  if (!info?.isDirectory()) return 0;
  const entries = await readdir(directory, {withFileTypes: true}).catch(ifMissing([]));
  const sizes = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      const info = await lstat(path).catch(ifMissing(undefined));
      if (!info) return 0;
      if (info.isDirectory()) return directorySize(path);
      return info.isFile() ? info.size : 0;
    }),
  );
  return sizes.reduce((sum, bytes) => sum + bytes, 0);
}

export async function pathSize(path: string): Promise<number> {
  const info = await lstat(path).catch(ifMissing(undefined));
  if (!info) return 0;
  if (info.isFile()) return info.size;
  if (!info.isDirectory()) return 0;
  return directorySize(path);
}

export async function listJobs(active?: string) {
  const dirs = await readdir(resolve('output'), {withFileTypes: true}).catch(ifMissing([]));
  const jobs = [];
  for (const dir of dirs) {
    const id = dir.name.slice(7);
    if (!dir.isDirectory() || !dir.name.startsWith('studio-') || !idPattern.test(id)) continue;
    const job = await readJob(id);
    if (!job) continue;
    const bytes = await directorySize(jobDirectory(id));
    const finalBytes = (
      await Promise.all(
        ['short.mp4', 'short.srt', 'short.vtt'].map((filename) => pathSize(join(jobDirectory(id), filename))),
      )
    ).reduce((sum, size) => sum + size, 0);
    jobs.push({
      id,
      target: `output/studio-${id}`,
      startedAt: job.startedAt,
      phase: id === active ? 'Running' : job.phase,
      bytes,
      finalBytes,
      intermediateBytes: Math.max(0, bytes - finalBytes),
    });
  }

  return jobs.sort((a, b) => b.startedAt - a.startedAt);
}

export async function listQueuedJobs() {
  const dirs = await readdir(resolve('output'), {withFileTypes: true}).catch(ifMissing([]));
  const jobs: {id: string; job: Job}[] = [];
  for (const dir of dirs) {
    const id = dir.name.slice(7);
    if (!dir.isDirectory() || !dir.name.startsWith('studio-') || !idPattern.test(id)) continue;
    const job = await readJob(id);
    if (job?.phase === 'Queued' && job.queue) jobs.push({id, job});
  }
  return jobs.sort((a, b) => a.job.startedAt - b.job.startedAt || a.id.localeCompare(b.id));
}

export function deleteJob(id: string) {
  return rm(jobDirectory(id), {recursive: true, force: true});
}
