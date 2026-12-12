import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {
  clearGenerationCache,
  findCachedArtifact,
  restoreCachedArtifact,
  storeCachedArtifact,
} from '../src/generation-cache.ts';
import {localStageFingerprint} from '../src/local-recovery.ts';

test('generation cache validates content, restores atomically, and clears only its directory', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'generation-cache-test-'));
  const cache = join(directory, 'cache');
  const source = join(directory, 'source.png');
  const target = join(directory, 'restored.png');
  const fingerprint = localStageFingerprint({prompt: 'A reviewed image', model: 'fixture'});
  try {
    await writeFile(source, 'first image');
    await storeCachedArtifact(cache, fingerprint, 'png', source);
    const cached = await findCachedArtifact(cache, fingerprint, 'png');
    assert.ok(cached);
    await restoreCachedArtifact(cached, target);
    assert.equal(await readFile(target, 'utf8'), 'first image');

    await writeFile(cached, 'other image');
    assert.equal(await findCachedArtifact(cache, fingerprint, 'png'), undefined);
    await writeFile(source, 'next image');
    await storeCachedArtifact(cache, fingerprint, 'png', source, true);
    const regenerated = await findCachedArtifact(cache, fingerprint, 'png');
    assert.ok(regenerated);
    assert.equal(await readFile(regenerated, 'utf8'), 'next image');
    assert.equal(
      await findCachedArtifact(
        cache,
        localStageFingerprint({prompt: 'A reviewed image', model: 'new model'}),
        'png',
      ),
      undefined,
    );

    await clearGenerationCache(cache);
    assert.equal(await findCachedArtifact(cache, fingerprint, 'png'), undefined);
    assert.equal(await readFile(source, 'utf8'), 'next image');
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
