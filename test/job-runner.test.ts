import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createJobRunner} from '../server/job-runner.ts';
import type {Job} from '../server/jobs.ts';

test('completed jobs remain nonterminal until their final status is saved', async () => {
  let releasePersist!: () => void;
  let signalPersistStarted!: () => void;
  let savedJob: Job | undefined;
  const persistStarted = new Promise<void>((resolve) => {
    signalPersistStarted = resolve;
  });
  const persistGate = new Promise<void>((resolve) => {
    releasePersist = resolve;
  });
  const runner = createJobRunner(async (_id, job) => {
    savedJob = job;
    signalPersistStarted();
    await persistGate;
  });
  const job: Job = {phase: 'Rendering video', progress: 0.9, startedAt: 0};

  assert.equal(runner.claim(), true);
  runner.start({id: 'job-id', job, task: async () => {}});
  await persistStarted;

  assert.equal(runner.activeJob('job-id')?.phase, 'Rendering video');
  assert.equal(runner.claim(), false);
  assert.equal(savedJob?.phase, 'Complete');

  releasePersist();
  while (runner.activeId) await new Promise<void>((resolve) => setImmediate(resolve));

  assert.equal(job.phase, 'Complete');
  assert.equal(runner.claim(), true);
});
