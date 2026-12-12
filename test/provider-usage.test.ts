import assert from 'node:assert/strict';
import {test} from 'node:test';
import {providerTokenUsage} from '../src/providers/usage.ts';

test('provider token usage normalizes supported response shapes', () => {
  assert.deepEqual(
    providerTokenUsage({usage: {prompt_tokens: 120, completion_tokens: 30, total_tokens: 150}}),
    {inputTokens: 120, outputTokens: 30, totalTokens: 150},
  );
  assert.deepEqual(
    providerTokenUsage({
      usageMetadata: {promptTokenCount: 400, candidatesTokenCount: 80, totalTokenCount: 480},
    }),
    {inputTokens: 400, outputTokens: 80, totalTokens: 480},
  );
  assert.deepEqual(providerTokenUsage({meta: {tokens: {input_tokens: 25, output_tokens: 12}}}), {
    inputTokens: 25,
    outputTokens: 12,
  });
});

test('provider billing fields and invalid token values are not treated as usage', () => {
  assert.equal(providerTokenUsage({usage: {cost: 0.02, prompt_tokens: -1}}), undefined);
  assert.equal(providerTokenUsage({usage: {prompt_tokens: '120'}}), undefined);
  assert.equal(providerTokenUsage({}), undefined);
});
