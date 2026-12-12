import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  aspectRatioSchema,
  compositionDimensions,
  defaultAspectRatio,
  sceneTimeline,
  totalFramesFor,
} from '../src/scene-layout.ts';

test('layout dimensions have one canonical canvas for each supported ratio', () => {
  assert.equal(defaultAspectRatio, 'portrait');
  assert.deepEqual(compositionDimensions(), {width: 1080, height: 1920});
  assert.deepEqual(compositionDimensions('portrait'), {width: 1080, height: 1920});
  assert.deepEqual(compositionDimensions('square'), {width: 1080, height: 1080});
  assert.deepEqual(compositionDimensions('landscape'), {width: 1920, height: 1080});
  assert.equal(aspectRatioSchema.safeParse('cinema').success, false);
});

test('scene timeline assigns contiguous frame ranges and a shared project duration', () => {
  const scenes = [{frames: 90}, {frames: 45}, {frames: 30}];
  assert.deepEqual(
    sceneTimeline(scenes).map(({index, startFrame, endFrame}) => ({index, startFrame, endFrame})),
    [
      {index: 0, startFrame: 0, endFrame: 90},
      {index: 1, startFrame: 90, endFrame: 135},
      {index: 2, startFrame: 135, endFrame: 165},
    ],
  );
  assert.equal(totalFramesFor(scenes), 165);
  assert.equal(totalFramesFor([]), 0);
});
