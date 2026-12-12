import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {supportsImageReference} from '../src/providers/catalog.ts';
import {generateImage} from '../src/providers/image.ts';

test('reference images are limited to Gemini image models', () => {
  assert.equal(supportsImageReference('google', 'gemini-2.5-flash-image'), true);
  assert.equal(supportsImageReference('google', 'models/gemini-3-pro-image-preview'), true);
  assert.equal(supportsImageReference('google', 'imagen-4'), false);
  assert.equal(supportsImageReference('openai', 'gpt-image-1'), false);
});

test('Gemini receives normalized reference data alongside the visual prompt', async () => {
  const generated = Buffer.from('generated image');
  let received: Record<string, unknown> | undefined;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    received = JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        candidates: [
          {content: {parts: [{inlineData: {mimeType: 'image/png', data: generated.toString('base64')}}]}},
        ],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object' && 'port' in address);
  try {
    const result = await generateImage(
      {
        provider: 'google',
        endpoint: `http://127.0.0.1:${address.port}`,
        apiKey: 'fixture-key',
        model: 'gemini-2.5-flash-image',
        officialOpenAi: false,
        options: {},
      },
      'Draw a scene based on this reference.',
      {data: Buffer.from('normalized image'), mimeType: 'image/jpeg'},
    );
    assert.deepEqual(result, generated);
    const contents = received?.contents as {
      parts: {text?: string; inlineData?: {mimeType: string; data: string}}[];
    }[];
    assert.equal(contents[0]?.parts[0]?.text, 'Draw a scene based on this reference.');
    assert.equal(contents[0]?.parts[1]?.inlineData?.mimeType, 'image/jpeg');
    assert.equal(
      Buffer.from(contents[0]?.parts[1]?.inlineData?.data ?? '', 'base64').toString(),
      'normalized image',
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
