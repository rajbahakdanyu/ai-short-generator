import {captionIssue, FPS, type Scene} from '../src/project.ts';

export const cueTimingStep = 0.01;
export type CueEdge = 'start' | 'end';

export function waveformPeaks(channels: Float32Array[], sampleRate: number, seconds: number, bins = 1000) {
  if (
    !channels.length ||
    !Number.isFinite(sampleRate) ||
    sampleRate <= 0 ||
    !Number.isFinite(seconds) ||
    seconds <= 0 ||
    !Number.isInteger(bins) ||
    bins <= 0
  )
    throw new Error('Cannot draw a waveform with invalid audio dimensions.');
  const samples = Math.ceil(seconds * sampleRate);
  const count = Math.min(bins, samples);
  return Array.from({length: count}, (_, index) => {
    const first = Math.floor((index * samples) / count);
    const last = Math.floor(((index + 1) * samples) / count);
    let low = 0;
    let high = 0;
    for (const channel of channels) {
      for (let sample = first; sample < Math.min(last, channel.length); sample++) {
        const value = channel[sample];
        if (!Number.isFinite(value)) throw new Error('The recording contains invalid audio samples.');
        low = Math.min(low, value);
        high = Math.max(high, value);
      }
    }
    return {low: Math.max(-1, low), high: Math.min(1, high)};
  });
}

export function moveCaptionEdge(
  cues: Scene['captions'],
  index: number,
  edge: CueEdge,
  value: number,
  frames: number,
) {
  const cue = cues[index];
  if (!cue) throw new Error('Select an available caption cue.');
  if (!Number.isFinite(value) || !Number.isInteger(frames) || frames <= 0)
    throw new Error('Caption timing must use finite values and a valid scene duration.');
  const minimum = edge === 'start' ? (cues[index - 1]?.end ?? 0) : cue.start + cueTimingStep;
  const maximum =
    edge === 'start'
      ? cue.end - cueTimingStep
      : Math.min(cues[index + 1]?.start ?? frames / FPS, frames / FPS);
  if (minimum > maximum)
    throw new Error('This boundary has no room to move. Use the exact timing fields in the caption editor.');
  const bounded = Math.max(minimum, Math.min(maximum, value));
  const changed = {...cue, [edge]: bounded};
  const next = [...cues];
  next[index] = changed;
  const issue =
    captionIssue(next, index, frames) || (next[index + 1] && captionIssue(next, index + 1, frames));
  if (issue) throw new Error(issue);
  return bounded === cue[edge] ? cue : changed;
}
