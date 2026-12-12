import {createHash} from 'node:crypto';
import {readdir, readFile, stat} from 'node:fs/promises';
import {cpus, totalmem} from 'node:os';
import {join, resolve} from 'node:path';
import {localSettings} from '../src/local-settings.ts';
import type {PaidStage} from '../src/paid.ts';

const historyLimit = 200;

export type TimeEstimate = {
  medianMs: number;
  lowMs: number;
  highMs: number;
  sampleCount: number;
};

type HistoricalJob = {
  phase?: unknown;
  durationMs?: unknown;
  timingProfile?: unknown;
  hardwareKey?: unknown;
  providerActivity?: unknown;
};

function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function hardwareTimingKey() {
  const processors = cpus();
  return hash({
    platform: process.platform,
    arch: process.arch,
    cpuModel: processors[0]?.model,
    cpuCount: processors.length,
    memoryGiB: Math.round(totalmem() / 1024 ** 3),
  });
}

export function localTimingProfile(input: unknown, mode: 'direct' | 'plan', forceRegenerate = false) {
  const settings = localSettings.parse(input);
  return hash({
    hardware: hardwareTimingKey(),
    mode,
    forceRegenerate,
    models: {
      script: settings.scriptModel,
      image: settings.format === 'illustrated' ? settings.imageModel : undefined,
      voice: settings.voiceModel,
      voiceBank: settings.voiceBank,
    },
    format: settings.format,
    imagePreset: settings.format === 'illustrated' ? settings.imagePreset : undefined,
    scenes: settings.scenes,
    targetDurationSeconds: settings.targetDurationSeconds,
    voice: settings.voice,
  });
}

function errorCode(error: unknown) {
  return error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function historicalJobs() {
  const output = resolve('output');
  const directories = await readdir(output, {withFileTypes: true}).catch((error: unknown) => {
    if (errorCode(error) === 'ENOENT') return [];
    throw error;
  });
  const jobDirectories = directories.filter(
    (entry) => entry.isDirectory() && entry.name.startsWith('studio-'),
  );
  const jobFiles = await Promise.all(
    jobDirectories.map(async (directory) => {
      const path = join(output, directory.name, 'job.json');
      try {
        const info = await stat(path);
        return info.isFile() ? {path, modified: info.mtimeMs} : undefined;
      } catch (error) {
        if (errorCode(error) === 'ENOENT') return undefined;
        throw error;
      }
    }),
  );
  const recent = jobFiles
    .filter((entry): entry is {path: string; modified: number} => !!entry)
    .sort((left, right) => right.modified - left.modified)
    .slice(0, historyLimit);
  let unreadable = false;
  const jobs = await Promise.all(
    recent.map(async ({path}) => {
      try {
        const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
        return isRecord(parsed) ? parsed : undefined;
      } catch (error) {
        if (errorCode(error) === 'ENOENT') return undefined;
        if (error instanceof SyntaxError) {
          unreadable = true;
          return undefined;
        }
        throw error;
      }
    }),
  );
  return {
    jobs: jobs.filter((job): job is HistoricalJob => !!job),
    warning: unreadable
      ? 'Some saved job histories could not be read; estimates may be incomplete.'
      : undefined,
  };
}

function estimate(samples: number[]): TimeEstimate | undefined {
  if (!samples.length) return undefined;
  const sorted = samples.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (!sorted.length) return undefined;
  const middle = Math.floor(sorted.length / 2);
  const medianMs = sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
  return {
    medianMs,
    lowMs: sorted[0],
    highMs: sorted[sorted.length - 1],
    sampleCount: sorted.length,
  };
}

export async function estimateLocalDuration(profile: string) {
  const history = await historicalJobs();
  return {
    estimate: estimate(
      history.jobs
        .filter((job) => job.phase === 'Complete' && job.timingProfile === profile)
        .map((job) => job.durationMs)
        .filter((duration): duration is number => typeof duration === 'number'),
    ),
    warning: history.warning,
  };
}

export async function estimateProviderDurations(
  stages: {stage: PaidStage; provider: string; model?: string}[],
) {
  const history = await historicalJobs();
  const localHardware = hardwareTimingKey();
  return {
    estimates: stages.map(({stage, provider, model}) => {
      const samples = history.jobs
        .filter((job) => provider !== 'kokoro' || job.hardwareKey === localHardware)
        .flatMap((job) => (Array.isArray(job.providerActivity) ? job.providerActivity : []))
        .filter(
          (event): event is Record<string, unknown> =>
            isRecord(event) &&
            event.stage === stage &&
            event.provider === provider &&
            event.model === model &&
            event.outcome === 'succeeded' &&
            typeof event.durationMs === 'number',
        )
        .map((event) => event.durationMs)
        .filter((duration): duration is number => typeof duration === 'number');
      return estimate(samples);
    }),
    warning: history.warning,
  };
}
