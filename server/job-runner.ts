import {errorMessage} from '../src/errors.ts';
import {type Job, saveJob} from './jobs.ts';

export type JobTask = (signal: AbortSignal) => Promise<void>;
export type PendingJob = {id: string; job: Job; task: JobTask};

export function createJobRunner(persist: typeof saveJob = saveJob) {
  let active: {id: string; job: Job; controller: AbortController} | undefined;
  let busy = false;

  function stoppedMessage(job: Job) {
    return job.paid
      ? 'Generation stopped. Provider calls already submitted may still be charged.'
      : 'Generation stopped.';
  }

  return {
    get activeId() {
      return active?.id;
    },
    activeJob(id: string) {
      return active?.id === id ? active.job : undefined;
    },
    cancel(id: string) {
      if (active?.id !== id) return false;
      active.controller.abort();
      return true;
    },
    /** Reserves one slot for exports, paid/local runs, voice previews, and audio mixes. */
    claim() {
      if (busy) return false;
      busy = true;
      return true;
    },
    release() {
      busy = false;
    },
    /** Runs a claimed job in the background; the slot is released once its final status is saved. */
    start({id, job, task}: PendingJob) {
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
        }
      })().catch((error) => console.error('Could not save Studio job status', error));
      return id;
    },
  };
}

export type JobRunner = ReturnType<typeof createJobRunner>;
