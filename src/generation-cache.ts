import {randomUUID} from 'node:crypto';
import {copyFile, mkdir, rename, rm, stat} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {z} from 'zod';
import {readOptional, writeJson} from './checkpoint.ts';
import {sha256File} from './local-recovery.ts';

export type CachedArtifactKind = 'png' | 'mp4' | 'wav';

const cacheEntrySchema = z.object({
  version: z.literal(1),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  kind: z.enum(['png', 'mp4', 'wav']),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z.number().int().positive(),
});

export const generationCacheDirectory = () => resolve('output', 'local-generation-cache');

function artifactPaths(directory: string, fingerprint: string, kind: CachedArtifactKind) {
  if (!/^[a-f0-9]{64}$/.test(fingerprint)) throw new Error('Invalid generation cache fingerprint.');
  const asset = join(directory, `${fingerprint}.${kind}`);
  return {asset, metadata: `${asset}.json`};
}

export async function findCachedArtifact(directory: string, fingerprint: string, kind: CachedArtifactKind) {
  const paths = artifactPaths(directory, fingerprint, kind);
  const saved = await readOptional(paths.metadata);
  if (!saved) return;
  const entry = cacheEntrySchema.parse(JSON.parse(saved.toString()));
  if (entry.fingerprint !== fingerprint || entry.kind !== kind) return;
  try {
    const info = await stat(paths.asset);
    if (!info.isFile() || info.size !== entry.bytes) return;
  } catch (problem) {
    if (problem instanceof Error && 'code' in problem && problem.code === 'ENOENT') return;
    throw problem;
  }
  if ((await sha256File(paths.asset)) !== entry.sha256) return;
  return paths.asset;
}

export async function storeCachedArtifact(
  directory: string,
  fingerprint: string,
  kind: CachedArtifactKind,
  source: string,
  replaceExisting = false,
) {
  const paths = artifactPaths(directory, fingerprint, kind);
  if (!replaceExisting && (await findCachedArtifact(directory, fingerprint, kind))) return;
  await mkdir(directory, {recursive: true});
  const temporary = `${paths.asset}.${randomUUID()}.tmp`;
  try {
    await copyFile(source, temporary);
    const info = await stat(temporary);
    if (!info.isFile() || info.size === 0)
      throw new Error(`Cannot cache an empty ${kind} generation artifact.`);
    await rename(temporary, paths.asset);
    await writeJson(paths.metadata, {
      version: 1,
      fingerprint,
      kind,
      sha256: await sha256File(paths.asset),
      bytes: info.size,
    });
  } finally {
    await rm(temporary, {force: true});
  }
}

export async function restoreCachedArtifact(source: string, target: string) {
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await copyFile(source, temporary);
    await rename(temporary, target);
  } finally {
    await rm(temporary, {force: true});
  }
}

export function clearGenerationCache(directory = generationCacheDirectory()) {
  return rm(directory, {recursive: true, force: true});
}
