import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {test} from 'node:test';
import {run} from '../src/media.ts';
import {mixAudio} from '../src/mix-audio.ts';
import {buildStoryboard, readStoryboard} from '../src/storyboard.ts';

async function samples(path: string) {
  const raw = `${path}.pcm`;
  await run('ffmpeg', ['-v', 'error', '-y', '-i', path, '-ac', '2', '-ar', '48000', '-f', 'f32le', raw]);
  const bytes = await readFile(raw);
  return Float32Array.from({length: bytes.length / 8}, (_, index) => bytes.readFloatLE(index * 8));
}

function rms(audio: Float32Array, start: number, end: number) {
  const section = audio.subarray(Math.round(start * 48_000), Math.round(end * 48_000));
  return Math.sqrt(section.reduce((sum, value) => sum + value * value, 0) / section.length);
}

function amplitude(audio: Float32Array, frequency: number, start: number, end: number) {
  const first = Math.round(start * 48_000);
  const last = Math.round(end * 48_000);
  let real = 0;
  let imaginary = 0;
  for (let index = first; index < last; index++) {
    const phase = (2 * Math.PI * frequency * index) / 48_000;
    real += audio[index] * Math.cos(phase);
    imaginary += audio[index] * Math.sin(phase);
  }
  return (2 * Math.hypot(real, imaginary)) / (last - first);
}

test('music ducks under audible narration, recovers in silence, and stays unducked when narration is muted', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'audio-ducking-test-'));
  try {
    const voice = join(directory, 'voice.wav');
    const music = join(directory, 'music.wav');
    await run('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000:duration=5',
      '-af',
      "volume='if(between(t,1,2),4,0)':eval=frame",
      '-ac',
      '2',
      voice,
    ]);
    await run('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=880:sample_rate=48000:duration=1',
      '-af',
      'volume=1.5',
      '-ac',
      '2',
      music,
    ]);
    const input = {scenes: [{frames: 150, audio: voice}], music, musicVolume: 1};
    const dryPath = join(directory, 'dry.wav');
    const duckedPath = join(directory, 'ducked.wav');
    const mutedPath = join(directory, 'muted.wav');
    await mixAudio({...input, audioMix: {enabled: true, duckMusic: false}}, dryPath);
    await mixAudio({...input, audioMix: {enabled: true, duckMusic: true}}, duckedPath);
    await mixAudio({...input, audioMix: {enabled: true, narrationVolume: 0}}, mutedPath);
    const [dry, ducked, muted] = await Promise.all([
      samples(dryPath),
      samples(duckedPath),
      samples(mutedPath),
    ]);
    assert.equal(ducked.length, 5 * 48_000);
    const reference = amplitude(dry, 880, 1.4, 1.7);
    const during = amplitude(ducked, 880, 1.4, 1.7);
    assert.ok(during < reference * 0.3, `Music did not duck sufficiently: ${during} / ${reference}`);
    for (const [start, end] of [
      [0.6, 0.9],
      [3.2, 3.6],
    ]) {
      const ratio = amplitude(ducked, 880, start, end) / amplitude(dry, 880, start, end);
      assert.ok(Math.abs(ratio - 1) < 0.02, `Silent section remained ducked: ${ratio}`);
    }
    assert.ok(Math.abs(amplitude(muted, 880, 1.4, 1.7) / reference - 1) < 0.02);
    assert.ok(amplitude(muted, 440, 1.4, 1.7) < 0.0001, 'Muted narration is still audible');
    assert.ok(amplitude(ducked, 880, 4.8, 4.9) < reference * 0.4, 'Music did not fade out');
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

test('mixes preserve scene gaps and frame-exact duration, scale narration, and handle silent projects', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'audio-timeline-test-'));
  try {
    const voice = join(directory, 'voice.wav');
    await run('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000:duration=1',
      '-ac',
      '2',
      voice,
    ]);
    const scenes = [{frames: 30}, {frames: 60, audio: voice}, {frames: 15}];
    const normalPath = join(directory, 'normal.wav');
    const quietPath = join(directory, 'quiet.wav');
    const silentPath = join(directory, 'silent.wav');
    await mixAudio({scenes, audioMix: {enabled: true}}, normalPath);
    await mixAudio({scenes, audioMix: {enabled: true, narrationVolume: 0.5}}, quietPath);
    await mixAudio({scenes: [{frames: 15}], audioMix: {enabled: true}}, silentPath);
    const [normal, quiet, silent] = await Promise.all([
      samples(normalPath),
      samples(quietPath),
      samples(silentPath),
    ]);
    assert.equal(normal.length, 105 * 1600);
    assert.equal(quiet.length, normal.length);
    assert.equal(rms(normal, 0.2, 0.8), 0);
    assert.ok(rms(normal, 1.1, 1.8) > 0.04);
    assert.equal(rms(normal, 2.2, 3.4), 0);
    assert.ok(Math.abs(rms(quiet, 1.1, 1.8) / rms(normal, 1.1, 1.8) - 0.5) < 0.001);
    assert.equal(silent.length, 15 * 1600);
    assert.equal(rms(silent, 0, 0.5), 0);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

test('boosted narration is limited below full scale without shortening the track', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'audio-limiter-test-'));
  try {
    const voice = join(directory, 'voice.wav');
    const output = join(directory, 'mix.wav');
    await run('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000:duration=1',
      '-af',
      'volume=7',
      '-ac',
      '2',
      voice,
    ]);
    const assets = join(directory, 'assets');
    await mkdir(assets);
    const boardFile = join(directory, 'storyboard.json');
    const audioMix = {enabled: true, narrationVolume: 2};
    await writeFile(
      boardFile,
      JSON.stringify({
        title: 'Boosted narration',
        audioMix,
        musicVolume: 0.25,
        scenes: [{narration: 'Boosted narration.', image: resolve('demo/scene-1.jpg')}],
      }),
    );
    const project = await buildStoryboard(await readStoryboard(boardFile), directory, [
      {voice, frames: 30, captions: []},
    ]);
    assert.deepEqual(project.audioMix, audioMix);
    assert.equal(project.musicVolume, 0.25);
    assert.ok(project.audioMix);
    await mixAudio(
      {
        scenes: [{frames: project.scenes[0].frames, audio: join(assets, project.scenes[0].audio)}],
        audioMix: project.audioMix,
      },
      output,
    );
    const audio = await samples(output);
    const peak = audio.reduce((maximum, sample) => Math.max(maximum, Math.abs(sample)), 0);
    assert.equal(audio.length, 48_000);
    assert.ok(peak > 0.75 && peak <= 0.795, `Unexpected protected peak: ${peak}`);
    assert.ok(rms(audio, 0.1, 0.9) > 0.3, 'Limiter silenced the narration');
    const encoded = join(directory, 'encoded.m4a');
    await run('ffmpeg', ['-v', 'error', '-i', output, '-c:a', 'aac', encoded]);
    const decoded = await samples(encoded);
    const encodedPeak = decoded.reduce((maximum, sample) => Math.max(maximum, Math.abs(sample)), 0);
    assert.ok(encodedPeak > 0.75 && encodedPeak < 0.99, `AAC exhausted the headroom: ${encodedPeak}`);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
