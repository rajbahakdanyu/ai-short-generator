import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {writeJson} from '../src/checkpoint.ts';
import {run} from '../src/media.ts';
import {renderShort} from '../src/render.ts';

async function pixel(video: string, seconds: number, x: number, y: number, path: string) {
  await run('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-ss',
    String(seconds),
    '-i',
    video,
    '-vf',
    `crop=1:1:${x}:${y},format=rgb24`,
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    path,
  ]);
  const [red, green, blue] = await readFile(path);
  return {red, green, blue};
}

function assertBaselineColor(
  actual: {red?: number; green?: number; blue?: number},
  expected: 'red' | 'green' | 'blue' | 'white',
) {
  const channels = {
    red: actual.red ?? 0,
    green: actual.green ?? 0,
    blue: actual.blue ?? 0,
  };
  if (expected === 'white') {
    assert.ok(
      Object.values(channels).every((channel) => channel > 120),
      `Expected white, got ${JSON.stringify(channels)}`,
    );
    return;
  }
  const dominant = channels[expected];
  assert.ok(dominant > 100, `Expected ${expected}, got ${JSON.stringify(channels)}`);
  assert.ok(
    Object.entries(channels)
      .filter(([channel]) => channel !== expected)
      .every(([, value]) => value < 90),
    `Expected ${expected}, got ${JSON.stringify(channels)}`,
  );
}

test('fixed colour-card frames preserve output layout and selected scene regions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'render-regression-test-'));
  try {
    const assets = join(directory, 'assets');
    await mkdir(assets);
    const image = join(assets, 'scene-1.jpg');
    const audio = join(assets, 'scene-1.wav');
    await run('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=red:s=640x360',
      '-vf',
      'drawbox=x=320:y=0:w=320:h=180:color=green:t=fill,drawbox=x=0:y=180:w=320:h=180:color=blue:t=fill,drawbox=x=320:y=180:w=320:h=180:color=white:t=fill',
      '-frames:v',
      '1',
      '-update',
      '1',
      image,
    ]);
    await run('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=48000:cl=stereo',
      '-t',
      '3',
      '-c:a',
      'pcm_s16le',
      audio,
    ]);
    await writeJson(join(directory, 'project.json'), {
      title: 'Fixed colour-card baseline',
      aspectRatio: 'landscape',
      scenes: [
        {
          narration: 'Fixed visual regression.',
          image: 'scene-1.jpg',
          audio: 'scene-1.wav',
          frames: 90,
          captions: [],
          motion: {mode: 'none'},
        },
      ],
    });

    const video = await renderShort(directory);
    const {stdout: dimensions} = await run('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=s=x:p=0',
      video,
    ]);
    assert.equal(dimensions.trim(), '1920x1080');
    assertBaselineColor(await pixel(video, 1, 480, 270, join(directory, 'top-left.rgb')), 'red');
    assertBaselineColor(await pixel(video, 1, 1440, 270, join(directory, 'top-right.rgb')), 'green');
    assertBaselineColor(await pixel(video, 1, 480, 810, join(directory, 'bottom-left.rgb')), 'blue');
    assertBaselineColor(await pixel(video, 1, 1440, 810, join(directory, 'bottom-right.rgb')), 'white');
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
