import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {createServer as createHttpServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {setTimeout} from 'node:timers/promises';
import {createServer, type ViteDevServer} from 'vite';
import {createJob, jobDirectory, saveJob, saveQueueOrder} from '../server/jobs.ts';
import {providerFingerprint} from '../server/pipelines.ts';
import {studioApi} from '../server/studio-api.ts';
import {paidProviders} from '../src/providers/config.ts';

function serverAddress(server: {address(): unknown}) {
  const address = server.address();
  assert.ok(address && typeof address === 'object' && 'port' in address);
  return `http://127.0.0.1:${address.port}`;
}

test('saving an empty queue creates its output directory on first run', async () => {
  const workspace = process.cwd();
  const directory = await mkdtemp(join(tmpdir(), 'short-studio-empty-queue-test-'));
  try {
    process.chdir(directory);
    await saveQueueOrder([]);
    assert.deepEqual(JSON.parse(await readFile(join(directory, 'output', 'studio-queue.json'), 'utf8')), []);
  } finally {
    process.chdir(workspace);
    await rm(directory, {recursive: true, force: true});
  }
});

test('a queued paid job survives restart without keys and requires explicit re-entry', {
  timeout: 30_000,
}, async () => {
  const workspace = process.cwd();
  const directory = await mkdtemp(join(tmpdir(), 'short-studio-queue-test-'));
  let studio: ViteDevServer | undefined;
  const board = {
    title: 'Queued educational Short',
    scenes: [
      {
        name: 'Opening',
        narration: 'This is a reviewed educational storyboard.',
        imagePrompt: 'A clear portrait illustration of a simple educational concept.',
      },
    ],
  };
  const provider = createHttpServer((req, res) => {
    req.resume();
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        choices: [{message: {content: JSON.stringify(board)}}],
      }),
    );
  });
  await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
  try {
    process.chdir(directory);
    const endpoint = serverAddress(provider);
    const selection = {
      script: {provider: 'compatible', model: 'fixture', baseUrl: endpoint, apiKey: 'secret-for-test'},
    };
    const providers = paidProviders(true, selection);
    const id = '80128e2d-cc88-44e1-b9fc-0e61e906d067';
    const secondId = 'c65b8d4a-b9d0-482c-9a7e-5371279d39f5';
    const queueInput = {
      kind: 'paid' as const,
      input: {
        mode: 'plan',
        topic: 'Queue persistence',
        storyTemplate: 'question',
        selection: {script: {provider: 'compatible', model: 'fixture', baseUrl: endpoint}},
      },
    };
    for (const queuedId of [id, secondId]) {
      const job = await createJob(queuedId, {
        mode: 'plan',
        video: false,
        fingerprint: providerFingerprint(providers, false),
      });
      job.phase = 'Queued';
      job.queue = queueInput;
      await saveJob(queuedId, job);
    }
    await saveQueueOrder([id, secondId]);

    studio = await createServer({
      configFile: false,
      cacheDir: join(directory, 'vite-cache'),
      plugins: [studioApi()],
      server: {host: '127.0.0.1', port: 0, watch: null},
    });
    await studio.listen();
    assert.ok(studio.httpServer);
    const base = `${serverAddress(studio.httpServer)}/api/studio`;
    const queued = await fetch(`${base}/queue`).then((response) => response.json());
    assert.equal(queued[0].id, id);
    assert.equal(queued[0].requiresCredentials, true);
    assert.equal(queued[1].id, secondId);
    const reorder = await fetch(`${base}/queue/reorder`, {
      method: 'POST',
      headers: {'X-Short-Studio': '1', 'Content-Type': 'application/json'},
      body: JSON.stringify({id: secondId, position: 0}),
    });
    assert.equal(reorder.status, 200);
    assert.deepEqual(JSON.parse(await readFile(join(directory, 'output', 'studio-queue.json'), 'utf8')), [
      secondId,
      id,
    ]);
    const restoreOrder = await fetch(`${base}/queue/reorder`, {
      method: 'POST',
      headers: {'X-Short-Studio': '1', 'Content-Type': 'application/json'},
      body: JSON.stringify({id, position: 0}),
    });
    assert.equal(restoreOrder.status, 200);
    const cancelQueued = await fetch(`${base}/jobs/${secondId}/cancel`, {
      method: 'POST',
      headers: {'X-Short-Studio': '1'},
    });
    assert.equal(cancelQueued.status, 202);
    const status = await fetch(`${base}/jobs/${id}`).then((response) => response.json());
    assert.equal(status.phase, 'Queued');
    assert.equal(status.queuePosition, 1);

    const headers = {'X-Short-Studio': '1', 'Content-Type': 'application/json'};
    const missingKey = await fetch(`${base}/jobs/${id}/start`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        selection: {script: {provider: 'compatible', model: 'fixture', baseUrl: endpoint}},
      }),
    });
    assert.equal(missingKey.status, 400);
    assert.match((await missingKey.json()).error, /re-enter/i);

    const started = await fetch(`${base}/jobs/${id}/start`, {
      method: 'POST',
      headers,
      body: JSON.stringify({selection}),
    });
    assert.equal(started.status, 202);
    for (let attempt = 0; attempt < 100; attempt++) {
      const current = await fetch(`${base}/jobs/${id}`).then((response) => response.json());
      if (current.phase === 'Complete') break;
      assert.notEqual(current.phase, 'Failed', JSON.stringify(current));
      await setTimeout(50);
    }
    const completed = await fetch(`${base}/jobs/${id}`).then((response) => response.json());
    assert.equal(completed.phase, 'Complete');
    assert.equal(completed.hasDraft, true);
    assert.equal(completed.usage.script, 1);
    assert.equal(completed.providerActivity.at(-1).outcome, 'succeeded');
    const saved = await readFile(join(jobDirectory(id), 'job.json'), 'utf8');
    assert.doesNotMatch(saved, /secret-for-test/);
  } finally {
    await studio?.close();
    await new Promise<void>((resolve, reject) =>
      provider.close((error) => (error ? reject(error) : resolve())),
    );
    process.chdir(workspace);
    await rm(directory, {recursive: true, force: true});
  }
});
