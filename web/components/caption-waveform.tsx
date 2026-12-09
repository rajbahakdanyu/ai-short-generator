import {Alert, Button, Group, Modal, Select, Slider, Stack, Text} from '@mantine/core';
import {useEffect, useId, useMemo, useRef, useState} from 'react';
import {errorMessage} from '../../src/errors.ts';
import {captionIssue, FPS, maxSceneFrames, type Scene} from '../../src/project.ts';
import {subtitleText} from '../../src/subtitles.ts';
import {assetBlob} from '../assets.ts';
import type {Asset} from '../model.ts';
import {type CueEdge, cueTimingStep, moveCaptionEdge, waveformPeaks} from '../waveform.ts';
import {useAsset} from './preview.tsx';

type Cue = Scene['captions'][number];

function useRecording(source: Asset['source']) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    source: Asset['source'];
    attempt: number;
    audio?: AudioBuffer;
    error?: string;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
    async function decode() {
      let context: AudioContext | undefined;
      try {
        const blob = await assetBlob({source, kind: 'audio', name: 'scene recording'}, signal);
        signal.throwIfAborted();
        context = new AudioContext();
        const audio = await context.decodeAudioData(await blob.arrayBuffer());
        signal.throwIfAborted();
        if (audio.duration > maxSceneFrames / FPS)
          throw new Error('Waveforms support recordings up to two minutes.');
        setResult({source, attempt, audio});
      } catch (error) {
        if (!controller.signal.aborted) setResult({source, attempt, error: errorMessage(error)});
      } finally {
        await context?.close();
      }
    }
    void decode();
    return () => controller.abort();
  }, [source, attempt]);
  return {
    current: result?.source === source && result.attempt === attempt ? result : undefined,
    retry: () => setAttempt((value) => value + 1),
  };
}

export function CaptionWaveform({
  asset,
  narration,
  cues,
  frames,
  change,
  close,
}: {
  asset: Asset;
  narration: string;
  cues: Cue[];
  frames: number;
  change: (index: number, cue: Cue) => void;
  close: () => void;
}) {
  const seconds = frames / FPS;
  const {current, retry} = useRecording(asset.source);
  const url = useAsset(asset);
  const audio = useRef<HTMLAudioElement>(null);
  const transcriptId = useId();
  const [index, setIndex] = useState(0);
  const selected = Math.min(index, Math.max(0, cues.length - 1));
  const cue = cues[selected];
  const [editing, setEditing] = useState<{base: Cue; cue: Cue}>();
  const active = (editing?.base === cue ? editing?.cue : cue) ?? {start: 0, end: seconds};
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const invalid = useMemo(
    () => cues.map((_, i) => captionIssue(cues, i, frames)).find(Boolean),
    [cues, frames],
  );
  const captionTrack = useMemo(() => {
    if (invalid) return {};
    try {
      const text = subtitleText([{frames, captions: cues}], 'vtt');
      return {src: `data:text/vtt;charset=utf-8,${encodeURIComponent(text)}`};
    } catch (problem) {
      return {error: errorMessage(problem)};
    }
  }, [cues, frames, invalid]);
  const waveform = useMemo(() => {
    if (!current?.audio) return;
    try {
      const buffer = current.audio;
      const peaks = waveformPeaks(
        Array.from({length: buffer.numberOfChannels}, (_, channel) => buffer.getChannelData(channel)),
        buffer.sampleRate,
        seconds,
      );
      return {
        width: peaks.length,
        path: peaks.map(({low, high}, i) => `M${i + 0.5} ${50 - high * 45}V${50 - low * 45}`).join(''),
      };
    } catch (problem) {
      return {error: errorMessage(problem)};
    }
  }, [current?.audio, seconds]);
  const loadingError = current?.error || waveform?.error;

  useEffect(() => {
    if (!url) return;
    const element = audio.current;
    setPlaying(false);
    setPlayhead(0);
    setError('');
    return () => element?.pause();
  }, [url]);
  useEffect(() => {
    const element = audio.current;
    if (!playing || !element) return;
    let animation: number;
    function update() {
      if (!element || element.paused) return;
      const position = Math.min(element.currentTime, active.end);
      setPlayhead(position);
      if (element.currentTime >= active.end) {
        element.pause();
        element.currentTime = active.end;
      } else animation = requestAnimationFrame(update);
    }
    animation = requestAnimationFrame(update);
    return () => cancelAnimationFrame(animation);
  }, [playing, active.end]);

  function updateEdge(edge: CueEdge, value: number, commit: boolean) {
    audio.current?.pause();
    try {
      const next = moveCaptionEdge(cues, selected, edge, value, frames);
      setError('');
      if (commit) {
        setEditing(undefined);
        if (next !== cue) change(selected, next);
      } else setEditing({base: cues[selected], cue: next});
    } catch (problem) {
      setEditing(undefined);
      setError(errorMessage(problem));
    }
  }

  async function play() {
    const element = audio.current;
    if (!element) {
      setError('The recording is not ready to play.');
      return;
    }
    if (playing) return element.pause();
    setError('');
    element.currentTime = active.start;
    setPlayhead(active.start);
    const source = element.src;
    try {
      await element.play();
    } catch (problem) {
      if (
        audio.current === element &&
        element.src === source &&
        !(problem instanceof DOMException && problem.name === 'AbortError' && element.paused)
      )
        setError(errorMessage(problem));
    }
  }

  return (
    <Modal
      opened
      onClose={close}
      title="Caption waveform timeline"
      size="xl"
      closeButtonProps={{'aria-label': 'Close waveform timeline'}}
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          Original narration, before music and mix processing. Times are relative to this scene. Drag the
          timing handles or use arrow keys with 0.01-second precision. Each gesture is one undoable edit.
        </Text>
        <audio
          ref={audio}
          src={url}
          hidden
          aria-describedby={transcriptId}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={() => setError('The original narration could not be played.')}
        >
          <track kind="captions" src={captionTrack.src} srcLang="und" label="Reviewed captions" default />
        </audio>
        {loadingError ? (
          <Alert color="red" role="alert" title="Waveform unavailable">
            {loadingError}
            <Button
              mt="xs"
              size="compact-xs"
              variant="default"
              onClick={() => {
                setError('');
                audio.current?.load();
                retry();
              }}
            >
              Retry waveform
            </Button>
          </Alert>
        ) : !waveform?.path ? (
          <Text role="status" size="sm">
            Reading the recording...
          </Text>
        ) : (
          <>
            {!!cues.length && (
              <Select
                label="Caption cue"
                value={String(selected)}
                allowDeselect={false}
                data={cues.map((item, i) => ({
                  value: String(i),
                  label: `${i + 1}. ${item.text.slice(0, 70) || '(empty caption)'}`,
                }))}
                onChange={(value) => {
                  if (value === null) return;
                  audio.current?.pause();
                  setIndex(Number(value));
                  setEditing(undefined);
                  setError('');
                }}
              />
            )}
            <div className="caption-waveform">
              <svg viewBox={`0 0 ${waveform.width} 100`} preserveAspectRatio="none" role="img">
                <title>Original narration waveform</title>
                {!invalid && cue && (
                  <rect
                    data-waveform-selection
                    x={(active.start / seconds) * waveform.width}
                    width={((active.end - active.start) / seconds) * waveform.width}
                    height={100}
                    fill="#d8fa7020"
                  />
                )}
                <path d={`M0 50H${waveform.width}`} stroke="var(--line)" />
                <path d={waveform.path} stroke="var(--accent)" strokeWidth={0.8} />
                <path
                  d={`M${(playhead / seconds) * waveform.width} 0V100`}
                  stroke="var(--ink)"
                  strokeWidth={2}
                />
              </svg>
            </div>
            <Group justify="space-between">
              <Text size="xs">0.00 s</Text>
              <Text size="xs">{seconds.toFixed(2)} s</Text>
            </Group>
            <Text id={transcriptId} className="waveform-transcript" size="sm">
              {cue?.text || narration}
            </Text>
            {invalid ? (
              <Alert color="yellow" role="alert">
                Fix caption text or invalid times in the caption editor first. {invalid}
              </Alert>
            ) : cue ? (
              (['start', 'end'] as const).map((edge) => (
                <div key={edge}>
                  <Text size="xs" mb="xs">
                    {edge === 'start' ? 'Start' : 'End'}: {active[edge].toFixed(2)} s
                  </Text>
                  <Slider
                    min={0}
                    max={seconds}
                    step={cueTimingStep}
                    value={active[edge]}
                    thumbLabel={`Caption ${edge}`}
                    thumbValueText={(value) => `${value.toFixed(2)} seconds`}
                    label={(value) => `${value.toFixed(2)} s`}
                    onChange={(value) => updateEdge(edge, value, false)}
                    onChangeEnd={(value) => updateEdge(edge, value, true)}
                  />
                </div>
              ))
            ) : (
              <Text size="sm">Add a caption cue in the caption editor to adjust its timing.</Text>
            )}
            <Group>
              <Button
                variant="default"
                onClick={() => void play()}
                disabled={!!invalid || !url || !current?.audio || active.start >= current.audio.duration}
              >
                {playing ? 'Pause recording' : cue ? 'Play selected cue' : 'Play recording'}
              </Button>
              <Text size="xs" c="dimmed">
                Recording: {current?.audio?.duration.toFixed(2)} s. Any remaining scene time is silent.
              </Text>
            </Group>
          </>
        )}
        {error && (
          <Alert color="red" role="alert" title="Waveform editor">
            {error}
          </Alert>
        )}
        {captionTrack.error && (
          <Alert color="yellow" role="alert" title="Timed captions unavailable">
            {captionTrack.error} Adjust the cue timing to restore the audio's caption track.
          </Alert>
        )}
        <Text size="xs" c="dimmed">
          Close this window to use Project &gt; Undo or Redo. Recordings, caption text, and scene duration are
          not changed.
        </Text>
      </Stack>
    </Modal>
  );
}
