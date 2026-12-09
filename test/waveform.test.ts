import assert from 'node:assert/strict';
import {test} from 'node:test';
import {captionIssue, FPS} from '../src/project.ts';
import {moveCaptionEdge, waveformPeaks} from '../web/waveform.ts';

test('waveforms preserve peaks from every channel, with scene trimming and silent padding', () => {
  const channels = [Float32Array.of(0.5, -0.75, 0, 0.25), Float32Array.of(-1, 0.25, 0, 0.75)];
  assert.deepEqual(waveformPeaks(channels, 4, 2, 4), [
    {low: -1, high: 0.5},
    {low: 0, high: 0.75},
    {low: 0, high: 0},
    {low: 0, high: 0},
  ]);
  assert.deepEqual(waveformPeaks(channels, 4, 0.5, 2), [
    {low: -1, high: 0.5},
    {low: -0.75, high: 0.25},
  ]);
  assert.deepEqual(waveformPeaks([new Float32Array(4)], 4, 1, 2), [
    {low: 0, high: 0},
    {low: 0, high: 0},
  ]);
  assert.throws(() => waveformPeaks([Float32Array.of(Number.NaN)], 1, 1), /invalid audio samples/);
});

test('waveform timing edits clamp to neighbouring cues and keep the untouched boundary and wording', () => {
  const cues = [
    {text: 'First.', start: 0, end: 0.25},
    {text: 'Reviewed wording.', start: 0.4, end: 1},
    {text: 'Last.', start: 1.5, end: 2},
  ];
  for (const [edge, value, expected] of [
    ['start', -10, 0.25],
    ['start', 10, 0.99],
    ['end', -10, 0.41],
    ['end', 10, 1.5],
  ] as const) {
    const changed = moveCaptionEdge(cues, 1, edge, value, 60);
    assert.ok(Math.abs(changed[edge] - expected) < 1e-8);
    const other = edge === 'start' ? 'end' : 'start';
    assert.equal(changed[other], cues[1][other]);
    assert.equal(changed.text, cues[1].text);
    const next = [cues[0], changed, cues[2]];
    assert.ok(next.every((_, index) => !captionIssue(next, index, 60)));
  }
  assert.deepEqual(cues[1], {text: 'Reviewed wording.', start: 0.4, end: 1});
});

test('waveform edits respect the exact scene end and do not create no-op history entries', () => {
  const cues = [{text: 'Keep this text.', start: 0.12345, end: 1}];
  const changed = moveCaptionEdge(cues, 0, 'end', 10, 67);
  assert.equal(changed.end, 67 / FPS);
  assert.equal(changed.start, 0.12345);
  assert.equal(captionIssue([changed], 0, 67), undefined);
  assert.equal(moveCaptionEdge(cues, 0, 'start', cues[0].start, 67), cues[0]);
  assert.throws(() => moveCaptionEdge(cues, 0, 'end', Number.NaN, 67), /finite/);
  assert.throws(() => moveCaptionEdge(cues, 1, 'end', 1, 67), /available caption/);
});
