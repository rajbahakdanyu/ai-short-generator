import assert from 'node:assert/strict';
import {test} from 'node:test';
import {suggestLocalSettings} from '../server/hardware.ts';

test('hardware suggestions use the documented Apple Silicon baseline', () => {
  const suggestion = suggestLocalSettings({
    platform: 'darwin',
    architecture: 'arm64',
    logicalProcessors: 8,
    memoryGiB: 16,
  });
  assert.equal(suggestion.compatibility, 'documented-baseline');
  assert.deepEqual(suggestion.recommendation, {
    format: 'illustrated',
    imagePreset: 'turbo',
    scenes: 3,
  });
  assert.match(suggestion.caveat, /not a performance guarantee/);
});

test('hardware suggestions avoid the image runtime for lower-resource Apple Silicon', () => {
  const suggestion = suggestLocalSettings({
    platform: 'darwin',
    architecture: 'arm64',
    logicalProcessors: 8,
    memoryGiB: 8,
  });
  assert.equal(suggestion.compatibility, 'constrained');
  assert.equal(suggestion.recommendation.format, 'animated');
  assert.match(suggestion.tradeoff, /replace generated illustrations/);
});

test('hardware suggestions account for a low logical processor count', () => {
  const suggestion = suggestLocalSettings({
    platform: 'darwin',
    architecture: 'arm64',
    logicalProcessors: 2,
    memoryGiB: 16,
  });
  assert.equal(suggestion.compatibility, 'constrained');
  assert.equal(suggestion.recommendation.format, 'animated');
});

test('hardware suggestions do not claim compatibility for an undocumented platform', () => {
  const suggestion = suggestLocalSettings({
    platform: 'linux',
    architecture: 'x64',
    logicalProcessors: 16,
    memoryGiB: 64,
  });
  assert.equal(suggestion.compatibility, 'untested');
  assert.equal(suggestion.recommendation.format, 'animated');
  assert.match(suggestion.caveat, /GPU availability/);
});
