import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Player} from '@remotion/player';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {AnyZodObject} from 'remotion';
import {Short} from '../src/composition.tsx';
import {
  PreviewComposition,
  type PreviewCompositionProps,
  type SafeAreaMargins,
} from '../web/components/safe-area-guides.tsx';

test('scene-only crossfade uses the previous visual only during the transition', () => {
  const scene = {narration: 'Incoming', frames: 30, captions: [], image: '/incoming.jpg', focalX: 75};
  const previousScene = {...scene, image: '/outgoing.jpg', focalX: 25};
  function markup(initialFrame: number) {
    return renderToStaticMarkup(
      createElement(Player<AnyZodObject, PreviewCompositionProps>, {
        component: PreviewComposition,
        inputProps: {
          preview: true,
          firstIndex: 1,
          sceneCount: 2,
          previousScene,
          scenes: [{...scene, transition: {type: 'crossfade', durationFrames: 5}}],
        },
        compositionWidth: 1080,
        compositionHeight: 1920,
        durationInFrames: scene.frames,
        initialFrame,
        fps: 30,
      }),
    );
  }
  assert.match(markup(0), /object-position:25% 50%/);
  const after = markup(5);
  assert.match(after, /object-position:75% 50%/);
  assert.doesNotMatch(after, /object-position:25% 50%/);
});

test('custom camera motion reaches its configured end framing on the last visible frame', () => {
  const output = renderToStaticMarkup(
    createElement(Player<AnyZodObject, PreviewCompositionProps>, {
      component: PreviewComposition,
      inputProps: {
        preview: true,
        scenes: [
          {
            narration: 'Moving scene',
            frames: 30,
            captions: [],
            image: '/scene.jpg',
            motion: {
              mode: 'custom',
              start: {x: 0, y: 0, zoom: 1},
              end: {x: 20, y: -10, zoom: 2},
              intensity: 1,
            },
          },
        ],
      },
      compositionWidth: 1080,
      compositionHeight: 1920,
      durationInFrames: 30,
      initialFrame: 29,
      fps: 30,
    }),
  );
  assert.match(output, /translate\(20%, -10%\) scale\(2\)/);
});

test('safe-area guides are opt-in in preview and never enter the export composition', () => {
  function markup(component: typeof PreviewComposition, safeArea?: SafeAreaMargins) {
    return renderToStaticMarkup(
      createElement(Player<AnyZodObject, PreviewCompositionProps>, {
        component,
        inputProps: {
          safeArea,
          scenes: [
            {
              narration: 'Reviewed caption',
              frames: 30,
              captions: [{text: 'Reviewed caption', start: 0, end: 1}],
            },
          ],
        },
        compositionWidth: 1080,
        compositionHeight: 1920,
        durationInFrames: 30,
        fps: 30,
      }),
    );
  }

  const margins = {top: 12, right: 18, bottom: 22, left: 8};
  const preview = markup(PreviewComposition, margins);
  const hidden = markup(PreviewComposition);
  const exported = markup(Short, margins);
  for (const output of [preview, hidden, exported]) assert.match(output, /Reviewed caption/);
  assert.match(preview, /data-safe-area-guide/);
  assert.doesNotMatch(hidden, /data-safe-area-guide/);
  assert.doesNotMatch(exported, /data-safe-area-guide/);
});
