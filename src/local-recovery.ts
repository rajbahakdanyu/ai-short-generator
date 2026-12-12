import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {join} from 'node:path';
import {z} from 'zod';
import {readOptional, writeJson} from './checkpoint.ts';

const manifestName = '.local-recovery.json';
const recoverySchema = z.object({
  version: z.literal(1),
  stages: z.record(
    z.string(),
    z.object({
      fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
      bytes: z.number().int().positive(),
    }),
  ),
});
type RecoveryManifest = z.infer<typeof recoverySchema>;

export function localStageFingerprint(input: unknown) {
  const serialized = JSON.stringify(input);
  if (serialized === undefined) throw new Error('Local stage fingerprint input is not serializable.');
  return createHash('sha256').update(serialized).digest('hex');
}

export async function sha256File(path: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function readManifest(directory: string): Promise<RecoveryManifest> {
  const saved = await readOptional(join(directory, manifestName));
  if (!saved) return {version: 1, stages: {}};
  return recoverySchema.parse(JSON.parse(saved.toString()));
}

export async function hasReusableLocalStage(
  directory: string,
  stage: string,
  fingerprint: string,
  artifact: string,
) {
  const entry = (await readManifest(directory)).stages[stage];
  if (!entry || entry.fingerprint !== fingerprint) return false;
  try {
    const info = await stat(artifact);
    if (!info.isFile() || info.size !== entry.bytes) return false;
  } catch (problem) {
    if (problem instanceof Error && 'code' in problem && problem.code === 'ENOENT') return false;
    throw problem;
  }
  return (await sha256File(artifact)) === entry.sha256;
}

export async function saveLocalStage(
  directory: string,
  stage: string,
  fingerprint: string,
  artifact: string,
) {
  const info = await stat(artifact);
  if (!info.isFile() || info.size === 0)
    throw new Error(`Local stage ${stage} did not produce a non-empty artifact.`);
  const manifest = await readManifest(directory);
  manifest.stages[stage] = {
    fingerprint,
    sha256: await sha256File(artifact),
    bytes: info.size,
  };
  await writeJson(join(directory, manifestName), manifest);
}
