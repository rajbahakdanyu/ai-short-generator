import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFile, mkdir, mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {defaultBrandPalette} from '../src/branding.ts';
import {writeJson} from '../src/checkpoint.ts';
import {normalizeLogo, run} from '../src/media.ts';
import {renderShort} from '../src/render.ts';

async function framePixels(path: string, seconds: number, output: string, crop = 'crop=100:100:490:910') {
  await run('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-ss',
    String(seconds),
    '-i',
    path,
    '-vf',
    `${crop},format=rgb24`,
    '-frames:v',
    '1',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    output,
  ]);
  return readFile(output);
}

async function frameHash(path: string, seconds: number, output: string, crop = 'crop=100:100:490:910') {
  return createHash('sha256')
    .update(await framePixels(path, seconds, output, crop))
    .digest('hex');
}

function meanPixelValue(pixels: Buffer) {
  return pixels.reduce((sum, value) => sum + value, 0) / pixels.length;
}

test('brand cards, canvas ratios, and focal points render correctly', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'brand-kit-test-'));
  const assets = join(directory, 'assets');
  try {
    await mkdir(assets);
    await run('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=320x240',
      '-frames:v',
      '1',
      '-update',
      '1',
      join(directory, 'source-logo.png'),
    ]);
    await normalizeLogo(join(directory, 'source-logo.png'), join(assets, 'brand-logo.png'));
    await run('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=yellow:s=320x240',
      '-frames:v',
      '1',
      '-update',
      '1',
      join(assets, 'scene-1.jpg'),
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
      join(assets, 'scene-1.wav'),
    ]);

    const project = {
      title: 'Brand test',
      scenes: [
        {
          narration: 'A short example.',
          image: 'scene-1.jpg',
          audio: 'scene-1.wav',
          frames: 90,
          captions: [],
        },
      ],
      branding: {
        palette: {...defaultBrandPalette, background: '#123456'},
        logo: 'brand-logo.png',
        titleCard: {enabled: true, title: 'Opening card'},
        endCard: {enabled: true, title: 'Closing card'},
      },
    };
    await writeJson(join(directory, 'project.json'), project);
    const brandedVideo = await renderShort(directory);
    const brandedOpening = await frameHash(brandedVideo, 0.5, join(directory, 'branded-opening.rgb'));
    const brandedEnding = await frameHash(brandedVideo, 2.5, join(directory, 'branded-ending.rgb'));
    const openingText = await frameHash(
      brandedVideo,
      0.5,
      join(directory, 'opening-text.rgb'),
      'crop=400:180:100:1000',
    );
    const endingText = await frameHash(
      brandedVideo,
      2.5,
      join(directory, 'ending-text.rgb'),
      'crop=400:180:100:1000',
    );
    const logoPixels = await frameHash(
      brandedVideo,
      0.5,
      join(directory, 'logo.rgb'),
      'crop=100:100:100:800',
    );
    const cardBackground = await frameHash(
      brandedVideo,
      0.5,
      join(directory, 'card-background.rgb'),
      'crop=100:100:800:800',
    );
    assert.ok(brandedOpening);
    assert.ok(brandedEnding);
    assert.notEqual(openingText, endingText);
    assert.notEqual(logoPixels, cardBackground);
    const {stdout: duration} = await run('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      brandedVideo,
    ]);
    assert.ok(Math.abs(Number(duration) - 3) < 0.05);

    await writeJson(join(directory, 'project.json'), {...project, branding: undefined});
    const plainVideo = await renderShort(directory);
    const plainOpening = await frameHash(plainVideo, 0.5, join(directory, 'plain-opening.rgb'));
    const plainEnding = await frameHash(plainVideo, 2.5, join(directory, 'plain-ending.rgb'));
    assert.notEqual(plainOpening, brandedOpening);
    assert.notEqual(plainEnding, brandedEnding);

    await writeJson(join(directory, 'project.json'), {
      ...project,
      aspectRatio: 'square',
      exportQuality: {preset: 'high'},
      branding: undefined,
    });
    const squareVideo = await renderShort(directory);
    const {stdout: dimensions} = await run('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=s=x:p=0',
      squareVideo,
    ]);
    assert.equal(dimensions.trim(), '1080x1080');
    assert.match((await readFile(squareVideo)).toString('latin1'), /\bcrf=14\.0\b/);

    await run('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=red:s=640x240',
      '-vf',
      'drawbox=x=320:y=0:w=320:h=240:color=blue:t=fill',
      '-frames:v',
      '1',
      '-update',
      '1',
      join(assets, 'scene-1.jpg'),
    ]);
    await copyFile(join(assets, 'scene-1.jpg'), join(assets, 'scene-2.jpg'));
    await run('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=green:s=640x240',
      '-vf',
      'drawbox=x=0:y=0:w=280:h=240:color=red:t=fill,drawbox=x=360:y=0:w=280:h=240:color=blue:t=fill',
      '-frames:v',
      '1',
      '-update',
      '1',
      join(assets, 'scene-3.jpg'),
    ]);
    await copyFile(join(assets, 'scene-1.wav'), join(assets, 'scene-2.wav'));
    await copyFile(join(assets, 'scene-1.wav'), join(assets, 'scene-3.wav'));
    for (const aspectRatio of ['portrait', 'square', 'landscape'] as const) {
      await writeJson(join(directory, 'project.json'), {
        title: project.title,
        aspectRatio,
        scenes: [
          {
            ...project.scenes[0],
            image: 'scene-1.jpg',
            audio: 'scene-1.wav',
            focalX: 0,
            motion: {mode: 'none'},
          },
          {
            ...project.scenes[0],
            image: 'scene-2.jpg',
            audio: 'scene-2.wav',
            focalX: 100,
            motion: {mode: 'none'},
            transition: {type: 'fade', durationFrames: aspectRatio === 'landscape' ? 1 : 15},
          },
          {
            ...project.scenes[0],
            image: 'scene-3.jpg',
            audio: 'scene-3.wav',
            motion: {
              mode: 'custom',
              start: {x: -10, y: 0, zoom: 1},
              end: {x: 10, y: -5, zoom: 1.5},
              intensity: 0.8,
            },
            transition: {type: 'crossfade', durationFrames: 15},
          },
        ],
      });
      const video = await renderShort(directory);
      if (aspectRatio === 'landscape') {
        const firstFadeFrame = await framePixels(video, 3, join(directory, 'single-frame-fade.rgb'));
        assert.ok(
          meanPixelValue(firstFadeFrame) > 20,
          'one-frame fade should show its incoming frame immediately',
        );
      }
      if (aspectRatio === 'portrait') {
        const fadeStart = await framePixels(video, 3, join(directory, 'fade-start.rgb'));
        const fadeEnd = await framePixels(video, 3.5, join(directory, 'fade-end.rgb'));
        assert.ok(meanPixelValue(fadeStart) < 3, 'fade did not start from black');
        assert.ok(
          meanPixelValue(fadeStart) < meanPixelValue(fadeEnd),
          'fade did not reveal the incoming scene',
        );
        const crossfadeStart = await framePixels(video, 6, join(directory, 'crossfade-start.rgb'));
        const crossfadeMiddle = await framePixels(video, 6.25, join(directory, 'crossfade-middle.rgb'));
        const crossfadeEnd = await framePixels(video, 6.5, join(directory, 'crossfade-end.rgb'));
        assert.notDeepEqual(crossfadeStart, crossfadeMiddle, 'crossfade did not reveal the incoming scene');
        assert.notDeepEqual(crossfadeMiddle, crossfadeEnd, 'crossfade did not finish on the incoming scene');
        const {stdout: duration} = await run('ffprobe', [
          '-v',
          'error',
          '-show_entries',
          'format=duration',
          '-of',
          'default=noprint_wrappers=1:nokey=1',
          video,
        ]);
        assert.ok(Math.abs(Number(duration) - 9) < 0.05, 'transitions changed the project duration');
      }
      const noMotionStart = await framePixels(video, 0.5, join(directory, `${aspectRatio}-still-start.rgb`));
      const noMotionEnd = await framePixels(video, 2.5, join(directory, `${aspectRatio}-still-end.rgb`));
      let difference = 0;
      for (let index = 0; index < noMotionStart.length; index++)
        difference += Math.abs(noMotionStart[index] - noMotionEnd[index]);
      assert.ok(difference / noMotionStart.length < 5, `${aspectRatio} no-motion scene changed framing`);
      const leftFocal = createHash('sha256').update(noMotionStart).digest('hex');
      const rightFocal = await frameHash(video, 3.5, join(directory, `${aspectRatio}-right.rgb`));
      assert.notEqual(leftFocal, rightFocal, `${aspectRatio} export ignored its focal point`);
      const motionStart = await frameHash(video, 6.5, join(directory, `${aspectRatio}-motion-start.rgb`));
      const motionEnd = await frameHash(video, 8.5, join(directory, `${aspectRatio}-motion-end.rgb`));
      assert.notEqual(motionStart, motionEnd, `${aspectRatio} custom camera motion did not animate`);
    }
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
