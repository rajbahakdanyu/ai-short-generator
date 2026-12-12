import {Alert, Button, Modal, Progress} from '@mantine/core';
import {ArrowDownToLine, FolderOpen, Info} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {errorMessage} from '../../src/errors.ts';
import {post} from '../api.ts';
import {formatTime, type Job} from '../model.ts';
import {CoverEditor} from './cover-editor.tsx';

function Elapsed({since}: {since?: number}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  return formatTime(since ? (now - since) / 1000 : 0);
}

export function ExportDialog({
  opened,
  close,
  job,
  setJob,
  running,
  pollError,
  opening,
  setError,
  resumePaid,
  reviewStoryboard,
  openGenerated,
}: {
  opened: boolean;
  close: () => void;
  job?: Job;
  setJob: (job: Job) => void;
  running: boolean;
  pollError: string;
  opening: boolean;
  setError: (message: string) => void;
  resumePaid: (id: string) => void;
  reviewStoryboard: (id: string) => void;
  openGenerated: (id: string) => void;
}) {
  const id = job?.id;
  const videoUrl =
    id && job.hasVideo && job.phase === 'Complete' ? `/api/studio/jobs/${id}/video` : undefined;
  const [coverUrl, setCoverUrl] = useState<string>();
  const video = useRef<HTMLVideoElement>(null);
  const showingCover = opened && coverUrl === videoUrl && !!videoUrl;

  function cancel(id: string) {
    const queued = job?.phase === 'Queued';
    const confirmation = queued
      ? 'Cancel this queued job? It will be removed without starting.'
      : 'Stop generation? Completed provider calls may still be charged.';
    if (window.confirm(confirmation))
      void post(`jobs/${id}/cancel`).catch((issue) => setError(errorMessage(issue)));
  }

  async function resume(previous: Job, id: string) {
    if (previous.resumeNeedsProviders) {
      resumePaid(id);
      return;
    }
    try {
      await post(`jobs/${id}/resume`);
      setJob({id, phase: 'Rendering video', progress: 0});
    } catch (issue) {
      setJob({...previous, error: errorMessage(issue)});
    }
  }

  return (
    <Modal
      opened={opened}
      onClose={() => {
        setCoverUrl(undefined);
        close();
      }}
      title="Generation and export"
    >
      <div aria-live="polite" className="export-status">
        <strong>{job?.phase}</strong>
        {job?.phase === 'Queued' && (
          <p>
            Waiting in position {job.queuePosition ?? '…'}. Manage waiting jobs from Generate → Job queue.
            {job.requiresCredentials && ' Re-enter provider credentials before this paid job can start.'}
          </p>
        )}
        {running && job?.detail && (
          <p>
            {job.detail} · <Elapsed since={job.startedAt} /> elapsed
          </p>
        )}
        {job?.usage && (
          <div>
            <p>
              Requests attempted: {job.usage.script} script · {job.usage.visual} visual · {job.usage.voice}{' '}
              voice. Attempts are not confirmation that a provider accepted or billed a request.
            </p>
            <p>Provider-reported token usage:</p>
            {job.providerReportedUsage?.length ? (
              <ul>
                {job.providerReportedUsage.map((entry) => {
                  const metrics = [
                    entry.inputTokens === undefined
                      ? undefined
                      : `input ${entry.inputTokens.toLocaleString()}`,
                    entry.outputTokens === undefined
                      ? undefined
                      : `output ${entry.outputTokens.toLocaleString()}`,
                    entry.totalTokens === undefined
                      ? undefined
                      : `total ${entry.totalTokens.toLocaleString()}`,
                  ].filter((value): value is string => value !== undefined);
                  return (
                    <li key={`${entry.stage}-${entry.provider}-${entry.model}`}>
                      {entry.stage} · {entry.provider} / {entry.model} · {entry.responses} response
                      {entry.responses === 1 ? '' : 's'} reported ·{' '}
                      {metrics.length ? `${metrics.join(' tokens · ')} tokens` : 'token counts unavailable'}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p>Providers have not reported token usage for this job.</p>
            )}
            {job.estimatedSpend !== undefined && (
              <p>
                Estimated charges: ${job.estimatedSpend.toFixed(2)} USD of ${job.spendingLimit?.toFixed(2)}{' '}
                USD, based on your entered rates
                {job.estimatedRates &&
                  ` (script $${job.estimatedRates.script.toFixed(4)}, visual $${job.estimatedRates.visual.toFixed(4)}, voice $${job.estimatedRates.voice.toFixed(4)} per request)`}
                . This is not provider billing.
              </p>
            )}
            {job.estimatedSpend === undefined && (
              <p>No charge estimate is available; per-request rates were not provided.</p>
            )}
            <p>Confirmed provider billing: unavailable in Studio.</p>
            {job.providerActivity?.length ? (
              <details>
                <summary>Provider activity ({job.providerActivity.length} events)</summary>
                <ul>
                  {job.providerActivity.map((event) => (
                    <li key={event.id}>
                      {new Date(event.timestamp).toLocaleTimeString()} · {event.stage} · {event.provider} /{' '}
                      {event.model} · {event.outcome}
                      {event.durationMs !== undefined && ` · ${(event.durationMs / 1000).toFixed(1)} s`}
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              <p>No provider activity has been recorded.</p>
            )}
          </div>
        )}
        {job?.durationMs !== undefined && !running && (
          <div>
            <p>Measured elapsed time: {(job.durationMs / 1000).toFixed(1)} seconds.</p>
            {!!job.stageTimings?.length && (
              <details>
                <summary>Stage timing ({job.stageTimings.length} stages)</summary>
                <ul>
                  {job.stageTimings.map((timing) => (
                    <li key={timing.id}>
                      {timing.stage} · {timing.model} · {(timing.durationMs / 1000).toFixed(1)} s ·{' '}
                      {timing.outcome}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        {pollError && <Alert color="yellow">{pollError}</Alert>}
        {job?.quickDraft && (
          <Alert color="blue" title={job.upgradingDraft ? 'Quick-draft upgrade' : 'Quick draft'}>
            {job.upgradingDraft
              ? running
                ? 'Generating approved scene illustrations locally, then rendering a Standard 1080p project. Narration is reused; no provider charges are made.'
                : 'The upgrade did not finish. The reviewed storyboard and completed local stages are preserved; resume to continue.'
              : job.hasVideo
                ? 'This project uses animated diagrams and a Compact 540p render. Review its storyboard to upgrade the scenes to illustrations and render at Standard 1080p.'
                : 'The storyboard is ready for animated-diagram visuals and a Compact 540p preview.'}
          </Alert>
        )}
        {running && id && (
          <Button variant="default" onClick={() => cancel(id)}>
            {job?.phase === 'Queued' ? 'Cancel queued job' : 'Stop generation'}
          </Button>
        )}
        {!running && id && job.resumable && (
          <Button variant="default" onClick={() => void resume(job, id)}>
            Resume generation
          </Button>
        )}
        {running && job?.phase !== 'Queued' && (
          <Progress
            value={(job?.progress ?? 0) * 100}
            color="lime"
            animated
            striped={job?.phase !== 'Rendering video'}
          />
        )}
        {(job?.phase === 'Failed' || job?.phase === 'Cancelled') && (
          <Alert color="red" icon={<Info size={16} />}>
            {job.error}
          </Alert>
        )}
        {!running && id && (job.hasStoryboard || job.quickDraft) && (
          <Button variant="default" onClick={() => reviewStoryboard(id)}>
            {job.quickDraft ? 'Review quick-draft storyboard' : 'Review and edit storyboard'}
          </Button>
        )}
        {!running && id && job.hasDraft && !job.hasStoryboard && (
          <Button
            variant="default"
            loading={opening}
            leftSection={<FolderOpen size={16} />}
            onClick={() => openGenerated(id)}
          >
            Review generated project
          </Button>
        )}
        {videoUrl && (
          <>
            <video
              ref={video}
              className="export-video"
              src={videoUrl}
              controls
              playsInline
              preload="metadata"
            >
              <track
                kind="captions"
                src={`/api/studio/jobs/${id}/captions.vtt`}
                srcLang="und"
                label="Captions"
              />
            </video>
            <Button
              component="a"
              className="primary"
              href={videoUrl}
              download="short.mp4"
              leftSection={<ArrowDownToLine size={16} />}
            >
              Download MP4
            </Button>
            <Button
              variant="default"
              aria-expanded={showingCover}
              onClick={() => {
                if (!showingCover) video.current?.pause();
                setCoverUrl(showingCover ? undefined : videoUrl);
              }}
            >
              {showingCover ? 'Close cover editor' : 'Edit cover'}
            </Button>
            {showingCover && <CoverEditor key={videoUrl} videoUrl={videoUrl} />}
          </>
        )}
        {!running && id && job.hasCaptions && (
          <>
            <p>Subtitle files use the prepared project timings, even when captions are not burned in.</p>
            {(['srt', 'vtt'] as const).map((format) => (
              <Button
                key={format}
                component="a"
                variant="default"
                href={`/api/studio/jobs/${id}/captions.${format}`}
                download={`short.${format}`}
                leftSection={<ArrowDownToLine size={16} />}
              >
                Download {format.toUpperCase()}
              </Button>
            ))}
          </>
        )}
      </div>
    </Modal>
  );
}
