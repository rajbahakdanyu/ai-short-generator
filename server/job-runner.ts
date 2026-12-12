import {errorMessage} from '../src/errors.ts';
import {type Job, type QueuePayload, saveJob} from './jobs.ts';

export type JobTask = (signal: AbortSignal) => Promise<void>;
export type PendingJob = {id: string; job: Job; task: JobTask; queue?: QueuePayload};
export type RestoredJob = {id: string; job: Job; task?: JobTask};

export function createJobRunner(
  persist: typeof saveJob = saveJob,
  persistQueue: (ids: string[]) => Promise<void> = async () => {},
) {
  let active: {id: string; job: Job; controller: AbortController} | undefined;
  let busy = false;
  const queued: {id: string; job: Job; task?: JobTask; ready: boolean}[] = [];

  function stoppedMessage(job: Job) {
    return job.paid
      ? 'Generation stopped. Provider calls already submitted may still be charged.'
      : 'Generation stopped.';
  }

  async function saveQueueOrder() {
    await persistQueue(queued.map(({id}) => id));
  }

  async function startNext() {
    if (busy) return;
    const index = queued.findIndex(({task, ready}) => task && ready);
    if (index < 0) return;
    const next = queued[index];
    if (!next?.task) return;
    queued.splice(index, 1);
    busy = true;
    const queue = next.job.queue;
    next.job.queue = undefined;
    next.job.phase = 'Preparing scenes';
    next.job.error = undefined;
    next.job.startedAt = Date.now();
    try {
      await persist(next.id, next.job);
      await saveQueueOrder();
    } catch (error) {
      next.job.queue = queue;
      next.job.phase = 'Queued';
      queued.splice(index, 0, next);
      busy = false;
      try {
        await persist(next.id, next.job);
        await saveQueueOrder();
      } catch (recoveryError) {
        console.error('Could not restore a queued Studio job after a failed start', recoveryError);
      }
      throw error;
    }
    run({id: next.id, job: next.job, task: next.task});
  }

  function run({id, job, task}: PendingJob) {
    const controller = new AbortController();
    active = {id, job, controller};
    void (async () => {
      let finalJob: Job;
      try {
        await task(controller.signal);
        controller.signal.throwIfAborted();
        finalJob = {...job, phase: 'Complete', progress: 1};
      } catch (error: unknown) {
        const aborted = controller.signal.aborted;
        finalJob = {
          ...job,
          phase: aborted ? 'Cancelled' : 'Failed',
          error: aborted ? stoppedMessage(job) : errorMessage(error),
        };
      }
      finalJob.finishedAt = Date.now();
      finalJob.durationMs = Math.max(0, finalJob.finishedAt - job.startedAt);
      try {
        await persist(id, finalJob);
        Object.assign(job, finalJob);
      } finally {
        active = undefined;
        busy = false;
        void startNext().catch((error) => console.error('Could not start queued Studio job', error));
      }
    })().catch((error) => console.error('Could not save Studio job status', error));
    return id;
  }

  return {
    get activeId() {
      return active?.id;
    },
    activeJob(id: string) {
      return active?.id === id ? active.job : undefined;
    },
    queuedJob(id: string) {
      return queued.find((entry) => entry.id === id)?.job;
    },
    cancel(id: string) {
      if (active?.id !== id) return false;
      active.controller.abort();
      return true;
    },
    async cancelQueued(id: string) {
      const index = queued.findIndex((entry) => entry.id === id);
      if (index < 0) return false;
      const [entry] = queued.splice(index, 1);
      const previousJob = structuredClone(entry.job);
      entry.job.queue = undefined;
      entry.job.phase = 'Cancelled';
      entry.job.error = 'Queued job cancelled.';
      entry.job.finishedAt = Date.now();
      try {
        await persist(entry.id, entry.job);
        await saveQueueOrder();
      } catch (error) {
        Object.assign(entry.job, previousJob);
        queued.splice(index, 0, entry);
        try {
          await persist(entry.id, entry.job);
          await saveQueueOrder();
        } catch (recoveryError) {
          console.error('Could not restore queue order after a failed cancellation', recoveryError);
        }
        throw error;
      }
      return true;
    },
    async reorder(id: string, position: number) {
      const index = queued.findIndex((entry) => entry.id === id);
      if (index < 0 || !Number.isInteger(position) || position < 0 || position >= queued.length) return false;
      const [entry] = queued.splice(index, 1);
      queued.splice(position, 0, entry);
      try {
        await saveQueueOrder();
      } catch (error) {
        const current = queued.indexOf(entry);
        queued.splice(current, 1);
        queued.splice(index, 0, entry);
        throw error;
      }
      return true;
    },
    async enqueue({id, job, task, queue}: PendingJob) {
      if (!queue) throw new Error('Queued jobs require a restart-safe request descriptor.');
      job.phase = 'Queued';
      job.progress = 0;
      job.error = undefined;
      job.queue = queue;
      const entry = {id, job, task, ready: false};
      queued.push(entry);
      try {
        await persist(id, job);
        await saveQueueOrder();
        entry.ready = true;
      } catch (error) {
        const failedIndex = queued.findIndex((entry) => entry.id === id);
        if (failedIndex >= 0) queued.splice(failedIndex, 1);
        try {
          job.queue = undefined;
          job.phase = 'Failed';
          job.error = 'Could not save this job to the queue.';
          job.finishedAt = Date.now();
          await persist(id, job);
          await saveQueueOrder();
        } catch (recoveryError) {
          console.error('Could not save the queue failure status', recoveryError);
        }
        throw error;
      }
      if (!busy) await startNext();
      return id;
    },
    async restore(entries: RestoredJob[]) {
      for (const {id, job, task} of entries) queued.push({id, job, task, ready: true});
      await saveQueueOrder();
      if (!busy) await startNext();
    },
    async attach(id: string, task: JobTask) {
      const entry = queued.find((item) => item.id === id);
      if (!entry || entry.task) return false;
      entry.task = task;
      if (!busy) await startNext();
      return true;
    },
    queuedJobs() {
      return queued.map(({id, job, task}, position) => ({
        id,
        position,
        kind: job.queue?.kind,
        requiresCredentials: job.queue?.kind === 'paid' && !task,
        startedAt: job.startedAt,
      }));
    },
    /** Reserves one slot for exports, paid/local runs, voice previews, and audio mixes. */
    claim() {
      if (busy || queued.length) return false;
      busy = true;
      return true;
    },
    release() {
      busy = false;
      void startNext().catch((error) => console.error('Could not start queued Studio job', error));
    },
    /** Runs a claimed job in the background; the slot is released once its final status is saved. */
    start({id, job, task}: PendingJob) {
      return run({id, job, task});
    },
  };
}

export type JobRunner = ReturnType<typeof createJobRunner>;
