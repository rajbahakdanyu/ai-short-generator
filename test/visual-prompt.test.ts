import assert from 'node:assert/strict';
import {test} from 'node:test';
import {visualGenerationPrompt} from '../src/visual-prompt.ts';

test('visual generation applies scene overrides ahead of shared art direction', () => {
  const imagePrompt = 'A close view of a glowing black hole.';
  assert.equal(
    visualGenerationPrompt({imagePrompt}),
    `${imagePrompt} Cinematic portrait framing with the subject in the central 80%. No text or logos.`,
  );
  assert.match(
    visualGenerationPrompt({
      imagePrompt,
      sharedArtDirection: 'Watercolor with a muted palette.',
      artDirectionOverride: 'Charcoal with bold outlines.',
    }),
    /^Charcoal with bold outlines\. A close view/,
  );
  assert.match(
    visualGenerationPrompt({imagePrompt, sharedArtDirection: 'Watercolor with a muted palette.'}),
    /^Watercolor with a muted palette\. A close view/,
  );
});
