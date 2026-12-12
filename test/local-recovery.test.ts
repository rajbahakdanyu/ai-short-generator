import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {hasReusableLocalStage, localStageFingerprint, saveLocalStage} from '../src/local-recovery.ts';

test('local recovery reuses only complete artifacts with matching inputs and content', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'local-recovery-test-'));
  const artifact = join(directory, 'scene.wav');
  const fingerprint = localStageFingerprint({narration: 'The reviewed narration.', voice: 'af_heart'});
  try {
    await writeFile(artifact, 'good');
    assert.equal(await hasReusableLocalStage(directory, 'voice-1', fingerprint, artifact), false);

    await saveLocalStage(directory, 'voice-1', fingerprint, artifact);
    assert.equal(await hasReusableLocalStage(directory, 'voice-1', fingerprint, artifact), true);
    assert.equal(
      await hasReusableLocalStage(
        directory,
        'voice-1',
        localStageFingerprint({narration: 'Changed narration.', voice: 'af_heart'}),
        artifact,
      ),
      false,
    );

    await writeFile(artifact, 'evil');
    assert.equal(await hasReusableLocalStage(directory, 'voice-1', fingerprint, artifact), false);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

test('local recovery rejects empty stage outputs instead of checkpointing them', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'local-recovery-test-'));
  const artifact = join(directory, 'scene.wav');
  try {
    await writeFile(artifact, '');
    await assert.rejects(
      saveLocalStage(directory, 'voice-1', localStageFingerprint({}), artifact),
      /non-empty artifact/,
    );
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

test('local recovery rejects invalid checkpoint manifests instead of reusing stages', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'local-recovery-test-'));
  const artifact = join(directory, 'scene.wav');
  try {
    await writeFile(artifact, 'possibly partial');
    await writeFile(join(directory, '.local-recovery.json'), JSON.stringify({version: 2, stages: {}}));
    await assert.rejects(
      hasReusableLocalStage(directory, 'voice-1', localStageFingerprint({}), artifact),
      /Invalid input/,
    );
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
