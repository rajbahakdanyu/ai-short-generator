import assert from 'node:assert/strict';
import {test} from 'node:test';
import {captionCss, captionStyleSchema} from '../src/caption-style.ts';

test('legacy captions keep opening emphasis until appearance overrides are applied', () => {
  const opening = captionCss(undefined, 0);
  const following = captionCss(undefined, 1);
  assert.deepEqual(captionCss({preset: 'classic'}, 0), opening);
  assert.notEqual(opening.fontSize, following.fontSize);
  assert.notEqual(opening.color, following.color);
  const override = {fontSize: 60, color: '#abcdef'};
  assert.deepEqual(captionCss(override, 0), captionCss(override, 1));
  assert.equal(captionCss(override, 0).fontSize, 60);
  assert.equal(captionCss(override, 0).color, '#abcdef');
  assert.equal(captionCss(override, 0).fontFamily, opening.fontFamily);
});

test('caption placement and outline overrides work together without conflicting edges', () => {
  const style = captionStyleSchema.parse({
    preset: 'documentary',
    fontFamily: 'serif',
    position: 'top',
    edgeOffset: 96,
    outlineWidth: 2,
    outlineColor: '#123456',
  });
  const top = captionCss(style, 1, 5);
  assert.equal(top.top, 96);
  assert.equal(top.bottom, undefined);
  assert.equal(top.WebkitTextStroke, '2px #123456');
  assert.match(String(top.fontFamily), /Georgia/);
  const middle = captionCss({...style, position: 'middle'}, 1, 5);
  assert.equal(middle.top, '50%');
  assert.equal(middle.bottom, undefined);
  assert.equal(middle.transform, 'translateY(-50%) translateY(5px)');
  const bottom = captionCss({...style, position: 'bottom'}, 1, 5);
  assert.equal(bottom.top, undefined);
  assert.equal(bottom.bottom, 96);
});

test('caption appearance rejects unsupported fonts, CSS colours, and out-of-range settings', () => {
  for (const invalid of [
    {fontFamily: 'unknown'},
    {color: 'var(--custom)'},
    {outlineColor: 'red'},
    {fontSize: 500},
    {outlineWidth: -1},
    {edgeOffset: 801},
  ]) {
    assert.equal(captionStyleSchema.safeParse(invalid).success, false);
  }
});
