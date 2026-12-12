import assert from 'node:assert/strict';
import {test} from 'node:test';
import {appendProviderActivity, type Job, maxProviderActivityEvents} from '../server/jobs.ts';

test('provider activity retains only the newest bounded events', () => {
  const job: Job = {phase: 'Preparing scenes', progress: 0, startedAt: 0};
  for (let index = 0; index < maxProviderActivityEvents + 20; index++) {
    appendProviderActivity(job, {
      stage: 'visual',
      provider: 'fal',
      model: 'fixture',
      outcome: 'succeeded',
      durationMs: index,
    });
  }
  assert.equal(job.providerActivity?.length, maxProviderActivityEvents);
  assert.equal(job.providerActivity?.[0]?.durationMs, 20);
  assert.equal(job.providerActivity?.at(-1)?.durationMs, maxProviderActivityEvents + 19);
});

test('provider activity persists only the approved redacted fields', () => {
  const job: Job = {phase: 'Preparing scenes', progress: 0, startedAt: 0};
  const activity = {
    stage: 'script' as const,
    provider: 'compatible',
    model: 'fixture',
    outcome: 'failed' as const,
    accessToken: 'must-not-be-persisted',
  };
  appendProviderActivity(job, activity);
  assert.deepEqual(Object.keys(job.providerActivity?.[0] ?? {}).sort(), [
    'id',
    'model',
    'outcome',
    'provider',
    'stage',
    'timestamp',
  ]);
  assert.doesNotMatch(JSON.stringify(job.providerActivity), /must-not-be-persisted/);
});
