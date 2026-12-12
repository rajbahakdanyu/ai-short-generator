import assert from 'node:assert/strict';
import {test} from 'node:test';
import {subtitleText} from '../src/subtitles.ts';

test('subtitle files use global scene timing, including silent scenes and fractional frames', () => {
  const scenes = [
    {frames: 31, captions: [{text: 'First', start: 0.25, end: 1}]},
    {frames: 1, captions: []},
    {frames: 30, captions: [{text: 'Second', start: 0, end: 0.5}]},
  ];
  assert.equal(
    subtitleText(scenes, 'srt'),
    '1\n00:00:00,250 --> 00:00:01,000\nFirst\n\n2\n00:00:01,067 --> 00:00:01,567\nSecond\n\n',
  );
  assert.equal(
    subtitleText(scenes, 'vtt'),
    'WEBVTT\n\n1\n00:00:00.250 --> 00:00:01.000\nFirst\n\n2\n00:00:01.067 --> 00:00:01.567\nSecond\n\n',
  );
});

test('scene transitions do not shift subtitle timing', () => {
  const scenes = [
    {frames: 30, captions: [{text: 'First', start: 0, end: 0.5}], transition: {type: 'cut' as const}},
    {
      frames: 60,
      captions: [{text: 'Second', start: 0, end: 0.5}],
      transition: {type: 'crossfade' as const, durationFrames: 15},
    },
  ];
  assert.equal(
    subtitleText(scenes, 'srt'),
    '1\n00:00:00,000 --> 00:00:00,500\nFirst\n\n2\n00:00:01,000 --> 00:00:01,500\nSecond\n\n',
  );
});

test('subtitle text normalizes cue boundaries and escapes markup only for WebVTT', () => {
  const scenes = [
    {
      frames: 60,
      captions: [{text: ' A & B <b>literal</b>\r\n \r\nsecond --> line ', start: 0, end: 1}],
    },
  ];
  assert.ok(subtitleText(scenes, 'srt').endsWith('A & B <b>literal</b>\nsecond --> line\n\n'));
  assert.ok(
    subtitleText(scenes, 'vtt').endsWith('A &amp; B &lt;b&gt;literal&lt;/b&gt;\nsecond --&gt; line\n\n'),
  );
  assert.equal(subtitleText([{frames: 30, captions: []}], 'srt'), '');
  assert.equal(subtitleText([{frames: 30, captions: []}], 'vtt'), 'WEBVTT\n\n');
});

test('subtitle timestamp rounding carries across minutes and hours', () => {
  assert.equal(
    subtitleText(
      [
        {frames: 30 * 3599, captions: []},
        {frames: 60, captions: [{text: 'Boundary', start: 0.9996, end: 1.25}]},
      ],
      'srt',
    ),
    '1\n01:00:00,000 --> 01:00:00,250\nBoundary\n\n',
  );
});

test('subtitle export reports cues that cannot be represented rather than silently dropping them', () => {
  assert.throws(
    () => subtitleText([{frames: 30, captions: [{text: 'Too short', start: 0, end: 0.0001}]}], 'srt'),
    /too short for millisecond subtitle timing/,
  );
  assert.throws(
    () => subtitleText([{frames: 30, captions: [{text: ' \n ', start: 0, end: 1}]}], 'vtt'),
    /needs text/,
  );
});
