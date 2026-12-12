export type ProviderTokenUsage = {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
};

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function tokenCount(source: Record<string, unknown> | undefined, fields: string[]) {
  if (!source) return;
  for (const field of fields) {
    const value = source[field];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value;
  }
}

export function providerTokenUsage(value: unknown): ProviderTokenUsage | undefined {
  const response = record(value);
  const usage = record(response?.usage) ?? record(response?.usageMetadata);
  const meta = record(response?.meta);
  const tokens = record(usage?.tokens) ?? record(meta?.tokens);
  const result: ProviderTokenUsage = {};
  const inputTokens =
    tokenCount(usage, ['prompt_tokens', 'input_tokens', 'promptTokenCount', 'inputTokens']) ??
    tokenCount(tokens, ['input_tokens', 'prompt_tokens', 'inputTokenCount']);
  const outputTokens =
    tokenCount(usage, ['completion_tokens', 'output_tokens', 'candidatesTokenCount', 'outputTokens']) ??
    tokenCount(tokens, ['output_tokens', 'completion_tokens', 'outputTokenCount']);
  const totalTokens =
    tokenCount(usage, ['total_tokens', 'totalTokenCount', 'totalTokens']) ??
    tokenCount(tokens, ['total_tokens', 'totalTokenCount']);
  if (inputTokens !== undefined) result.inputTokens = inputTokens;
  if (outputTokens !== undefined) result.outputTokens = outputTokens;
  if (totalTokens !== undefined) result.totalTokens = totalTokens;
  return Object.keys(result).length ? result : undefined;
}
