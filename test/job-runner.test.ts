import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createJobRunner, type PendingJob} from '../server/job-runner.ts';
import {type Job, restartJob} from '../server/jobs.ts';

test('restarting a job clears timings from the previous attempt', async () => {
  const workspace = process.cwd();
  const directory = await mkdtemp(join(tmpdir(), 'short-studio-restart-test-'));
  try {
    process.chdir(directory);
    await mkdir(join(directory, 'output', 'studio-restart-timing'), {recursive: true});
    const job: Job = {
      phase: 'Failed',
      progress: 1,
      startedAt: 1,
      finishedAt: 2,
      durationMs: 1,
      timingProfile: 'old-profile',
      stageTimings: [
        {id: 'render', stage: 'render', model: 'Remotion', durationMs: 42, outcome: 'succeeded'},
      ],
    };

    await restartJob('restart-timing', job, 'Preparing scenes');

    assert.equal(job.finishedAt, undefined);
    assert.equal(job.durationMs, undefined);
    assert.equal(job.timingProfile, undefined);
    assert.equal(job.stageTimings, undefined);
  } finally {
    process.chdir(workspace);
    await rm(directory, {recursive: true, force: true});
  }
});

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
  const job: Job = {phase: 'Rendering video', progress: 0.9, startedAt: Date.now() - 50};

  assert.equal(runner.claim(), true);
  runner.start({
    id: 'job-id',
    job,
    task: async () => {
      job.stageTimings = [
        {id: 'render', stage: 'render', model: 'Remotion', durationMs: 42, outcome: 'succeeded'},
      ];
    },
  });
  await persistStarted;

  assert.equal(runner.activeJob('job-id')?.phase, 'Rendering video');
  assert.equal(runner.claim(), false);
  assert.equal(savedJob?.phase, 'Complete');
  assert.ok((savedJob?.durationMs ?? 0) >= 0);
  assert.ok(savedJob?.finishedAt);
  assert.equal(savedJob?.stageTimings?.[0].durationMs, 42);

  releasePersist();
  while (runner.activeId) await new Promise<void>((resolve) => setImmediate(resolve));

  assert.equal(job.phase, 'Complete');
  assert.equal(runner.claim(), true);
});

test('cancelled jobs persist their terminal status before releasing the slot', async () => {
  let releasePersist!: () => void;
  let signalPersistStarted!: () => void;
  let signalTaskStarted!: () => void;
  let savedJob: Job | undefined;
  const taskStarted = new Promise<void>((resolve) => {
    signalTaskStarted = resolve;
  });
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
  const job: Job = {phase: 'Preparing scenes', progress: 0.4, startedAt: 0};

  assert.equal(runner.claim(), true);
  runner.start({
    id: 'cancelled-job',
    job,
    task: async (signal) => {
      const aborted = new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), {once: true}),
      );
      signalTaskStarted();
      await aborted;
      signal.throwIfAborted();
    },
  });
  await taskStarted;
  assert.equal(runner.cancel('cancelled-job'), true);
  await persistStarted;

  assert.equal(savedJob?.phase, 'Cancelled');
  assert.equal(savedJob?.stageTimings, undefined);
  assert.ok((savedJob?.durationMs ?? 0) >= 0);
  assert.equal(runner.claim(), false);

  releasePersist();
  while (runner.activeId) await new Promise<void>((resolve) => setImmediate(resolve));

  assert.equal(job.phase, 'Cancelled');
  assert.equal(runner.claim(), true);
});

test('queued jobs persist order, can move and cancel, and run serially', async () => {
  const orderWrites: string[][] = [];
  const saved = new Map<string, Job>();
  const runOrder: string[] = [];
  let releaseFirst!: () => void;
  let signalFirstStarted!: () => void;
  let signalLastFinished!: () => void;
  const firstStarted = new Promise<void>((resolve) => {
    signalFirstStarted = resolve;
  });
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const lastFinished = new Promise<void>((resolve) => {
    signalLastFinished = resolve;
  });
  const runner = createJobRunner(
    async (id, job) => {
      saved.set(id, structuredClone(job));
    },
    async (ids) => {
      orderWrites.push([...ids]);
    },
  );
  const first: Job = {phase: 'Preparing scenes', progress: 0, startedAt: Date.now()};
  assert.equal(runner.claim(), true);
  runner.start({
    id: 'active-job',
    job: first,
    task: async () => {
      runOrder.push('active-job');
      signalFirstStarted();
      await firstGate;
    },
  });
  await firstStarted;

  const makeQueued = (id: string, signal?: () => void): PendingJob => ({
    id,
    job: {phase: 'Preparing scenes', progress: 0, startedAt: Date.now()},
    queue: {kind: 'local', input: {topic: id}},
    task: async () => {
      runOrder.push(id);
      signal?.();
    },
  });
  const second = makeQueued('second-job');
  const third = makeQueued('third-job', signalLastFinished);
  await runner.enqueue(second);
  await runner.enqueue(third);

  assert.deepEqual(
    runner.queuedJobs().map(({id}) => id),
    ['second-job', 'third-job'],
  );
  assert.equal(await runner.reorder('third-job', 0), true);
  assert.equal(await runner.cancelQueued('second-job'), true);
  assert.equal(saved.get('second-job')?.phase, 'Cancelled');
  assert.equal(saved.get('second-job')?.queue, undefined);
  assert.deepEqual(orderWrites.at(-1), ['third-job']);

  releaseFirst();
  await lastFinished;
  for (let attempt = 0; runner.activeId && attempt < 20; attempt++)
    await new Promise<void>((resolve) => setImmediate(resolve));

  assert.deepEqual(runOrder, ['active-job', 'third-job']);
  assert.equal(saved.get('third-job')?.phase, 'Complete');
  assert.deepEqual(orderWrites.at(-1), []);
});
