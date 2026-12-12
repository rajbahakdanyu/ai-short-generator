import {lstat, readdir} from 'node:fs/promises';
import {homedir} from 'node:os';
import {basename, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {localSettings} from '../src/local-settings.ts';
import {directorySize, listJobs} from './jobs.ts';

type ModelPath = {label: string; path: string; labels: string[]};
const maxModelEntries = 50_000;

function errorCode(error: unknown) {
  return error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

function configuredPath(path: string) {
  return resolve(path.startsWith('~/') ? join(homedir(), path.slice(2)) : path);
}

function containsPath(parent: string, child: string) {
  const childPath = relative(parent, child);
  return (
    childPath === '' || (childPath !== '..' && !childPath.startsWith(`..${sep}`) && !isAbsolute(childPath))
  );
}

function modelPaths(settings: ReturnType<typeof localSettings.parse>): ModelPath[] {
  const unique = new Map<string, ModelPath>();
  for (const [label, value] of [
    ['Script model', settings.scriptModel],
    ['Image model', settings.imageModel],
    ['Kokoro model', settings.voiceModel],
    ['Kokoro voice bank', settings.voiceBank],
  ]) {
    const path = configuredPath(value);
    const existing = unique.get(path);
    if (existing) existing.labels.push(label);
    else unique.set(path, {label, path, labels: [label]});
  }
  const roots: ModelPath[] = [];
  for (const item of [...unique.values()].sort((left, right) => left.path.length - right.path.length)) {
    const parent = roots.find((root) => containsPath(root.path, item.path));
    if (parent) parent.labels.push(...item.labels);
    else roots.push(item);
  }
  return roots;
}

function displayPath(path: string) {
  const projectPath = relative(resolve('.'), path);
  return projectPath &&
    !projectPath.startsWith(`..${sep}`) &&
    projectPath !== '..' &&
    !isAbsolute(projectPath)
    ? projectPath
    : basename(path);
}

async function boundedModelSize(path: string, remaining: {entries: number}): Promise<number | undefined> {
  let info: Awaited<ReturnType<typeof lstat>>;
  try {
    info = await lstat(path);
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(errorCode(error) ?? '')) return 0;
    throw error;
  }
  if (info.isFile()) return info.size;
  if (!info.isDirectory()) return 0;
  const entries = await readdir(path, {withFileTypes: true});
  if (entries.length > remaining.entries) return undefined;
  remaining.entries -= entries.length;
  let bytes = 0;
  for (const entry of entries) {
    const size = await boundedModelSize(join(path, entry.name), remaining);
    if (size === undefined) return undefined;
    bytes += size;
  }
  return bytes;
}

async function modelUsage({path, labels}: ModelPath) {
  let info: Awaited<ReturnType<typeof lstat>> | undefined;
  try {
    info = await lstat(path);
  } catch (error) {
    if (!['ENOENT', 'ENOTDIR'].includes(errorCode(error) ?? '')) throw error;
  }
  const measured =
    info && !info.isSymbolicLink() ? await boundedModelSize(path, {entries: maxModelEntries}) : undefined;
  return {
    name: labels.join(' + '),
    location: displayPath(path),
    bytes: measured ?? 0,
    status: !info
      ? ('missing' as const)
      : info.isSymbolicLink()
        ? ('symlink' as const)
        : measured === undefined
          ? ('too-large' as const)
          : ('ready' as const),
  };
}

export async function collectStorageReport(input: unknown, activeJob?: string) {
  const settings = localSettings.parse(input);
  const models = await Promise.all(modelPaths(settings).map(modelUsage));
  const caches = await Promise.all(
    [
      {name: 'Reusable local-generation cache', location: 'output/local-generation-cache'},
      {name: 'Remotion browser cache', location: 'node_modules/.remotion'},
    ].map(async ({name, location}) => ({
      name,
      location,
      bytes: await directorySize(resolve(location)),
    })),
  );
  const jobs = await listJobs(activeJob);
  return {
    models,
    caches,
    jobs,
    totals: {
      modelsBytes: models.reduce((sum, item) => sum + item.bytes, 0),
      cacheBytes: caches.reduce((sum, item) => sum + item.bytes, 0),
      intermediateBytes: jobs.reduce((sum, item) => sum + item.intermediateBytes, 0),
      finalOutputBytes: jobs.reduce((sum, item) => sum + item.finalBytes, 0),
    },
  };
}
