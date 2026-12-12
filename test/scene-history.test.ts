import assert from 'node:assert/strict';
import {test} from 'node:test';
import {maxSceneVersions, retainRecentVersions} from '../web/scene-history.ts';

test('scene history drops only the oldest snapshots after its retention cap', () => {
  const versions = Array.from({length: maxSceneVersions + 2}, (_, index) => index);
  assert.deepEqual(retainRecentVersions(versions), [2, 3, 4, 5, 6]);
  assert.deepEqual(retainRecentVersions([1, 2]), [1, 2]);
  assert.deepEqual(retainRecentVersions(versions, 0), []);
});
