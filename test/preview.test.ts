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
