import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {writeJson} from '../src/checkpoint.ts';
import {normalizeVideo, run} from '../src/media.ts';
import {renderShort} from '../src/render.ts';

async function frameHash(path: string, seconds: number) {
  const {stdout} = await run('ffmpeg', [
    '-v',
    'error',
    '-i',
    path,
    '-ss',
    String(seconds),
    '-vf',
    'crop=2:2:540:960,format=rgb24',
    '-frames:v',
    '1',
    '-f',
    'framemd5',
    '-',
  ]);
  return stdout
    .trim()
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .at(-1)
    ?.split(',')
    .at(-1)
    ?.trim();
}

test('trimmed video playback matches loop, speed, and freeze settings in rendered output', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'video-playback-test-'));
  const assets = join(directory, 'assets');
  const input = join(directory, 'source.mp4');
  try {
    await mkdir(assets);
    await run('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=red:s=320x240:r=30:d=1',
      '-f',
      'lavfi',
      '-i',
      'color=c=green:s=320x240:r=30:d=1',
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=320x240:r=30:d=1',
      '-filter_complex',
      '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]',
      '-map',
      '[v]',
      '-an',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      input,
    ]);
    const duration = await normalizeVideo(input, join(assets, 'scene-1.mp4'));
    assert.ok(duration > 2.9 && duration < 3.1);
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
      join(assets, 'scene-1.wav'),
    ]);

    async function render(playback: 'loop' | 'freeze', videoStart: number, videoEnd: number, speed: number) {
      await writeJson(join(directory, 'project.json'), {
        title: 'Video playback fixture',
        scenes: [
          {
            narration: 'Check the clip.',
            video: 'scene-1.mp4',
            videoStart,
            videoEnd,
            videoSpeed: speed,
            videoPlayback: playback,
            audio: 'scene-1.wav',
            frames: 90,
            captions: [],
          },
        ],
      });
      return renderShort(directory);
    }

    const looped = await render('loop', 1, 3, 2);
    const green = await frameHash(looped, 0.25);
    const blue = await frameHash(looped, 0.75);
    const repeatedGreen = await frameHash(looped, 1.25);
    assert.ok(green);
    assert.ok(blue);
    assert.notEqual(green, blue);
    assert.equal(green, repeatedGreen);

    const frozen = await render('freeze', 1, 2, 1);
    assert.equal(await frameHash(frozen, 0.25), await frameHash(frozen, 2.25));
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
