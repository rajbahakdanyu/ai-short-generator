import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readdir, readFile, rm, symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {test} from 'node:test';
import {downloadManagedModel, downloadVerifiedModelFile} from '../server/model-manager.ts';

test('model installation requires explicit licence acceptance before network access', async (context) => {
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => new Response(null));
  await assert.rejects(
    downloadManagedModel('gemma-script', false, new AbortController().signal, () => {}),
    /Review and accept the Gemma Terms of Use/,
  );
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('model downloads verify Git blob hashes before installing', async (context) => {
  const workspace = process.cwd();
  const directory = await mkdtemp(join(workspace, '.model-manager-test-'));
  const content = Buffer.from('pinned model fixture');
  const digest = createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
  const file = {
    source: 'https://huggingface.co/example/model.bin',
    target: 'model.bin',
    size: content.length,
    digest,
    algorithm: 'sha1' as const,
  };
  let transferred = 0;
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => new Response(content));
  try {
    process.chdir(directory);
    await downloadVerifiedModelFile(
      file,
      join(directory, 'models', file.target),
      new AbortController().signal,
      (bytes) => {
        transferred += bytes;
      },
    );
    assert.deepEqual(await readFile(join(directory, 'models', file.target)), content);
    assert.equal(transferred, content.length);
    assert.equal(fetchMock.mock.callCount(), 1);
  } finally {
    process.chdir(workspace);
    await rm(directory, {recursive: true, force: true});
  }
});

test('model downloads keep invalid bytes out of managed paths', async (context) => {
  const workspace = process.cwd();
  const directory = await mkdtemp(join(workspace, '.model-manager-test-'));
  const content = Buffer.from('tampered model fixture');
  const file = {
    source: 'https://huggingface.co/example/model.bin',
    target: 'model.bin',
    size: content.length,
    digest: '0'.repeat(64),
    algorithm: 'sha256' as const,
  };
  context.mock.method(globalThis, 'fetch', async () => new Response(content));
  try {
    process.chdir(directory);
    await assert.rejects(
      downloadVerifiedModelFile(
        file,
        join(directory, 'models', file.target),
        new AbortController().signal,
        () => {},
      ),
      /integrity check/,
    );
    assert.deepEqual(await readdir(join(directory, 'models')), []);
  } finally {
    process.chdir(workspace);
    await rm(directory, {recursive: true, force: true});
  }
});

test('model downloads do not follow redirects to untrusted hosts', async (context) => {
  const workspace = process.cwd();
  const directory = await mkdtemp(join(workspace, '.model-manager-test-'));
  const content = Buffer.from('model fixture');
  const file = {
    source: 'https://huggingface.co/example/model.bin',
    target: 'model.bin',
    size: content.length,
    digest: createHash('sha256').update(content).digest('hex'),
    algorithm: 'sha256' as const,
  };
  const fetchMock = context.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, {status: 302, headers: {location: 'https://example.com/model.bin'}}),
  );
  try {
    process.chdir(directory);
    await assert.rejects(
      downloadVerifiedModelFile(
        file,
        join(directory, 'models', file.target),
        new AbortController().signal,
        () => {},
      ),
      /untrusted destination/,
    );
    assert.equal(fetchMock.mock.callCount(), 1);
    await assert.rejects(readFile(join(directory, 'models', file.target)), {code: 'ENOENT'});
  } finally {
    process.chdir(workspace);
    await rm(directory, {recursive: true, force: true});
  }
});

test('model downloads refuse to write through symlinked managed directories', async (context) => {
  const workspace = process.cwd();
  const directory = await mkdtemp(join(workspace, '.model-manager-test-'));
  const outside = join(directory, 'outside');
  await mkdir(outside);
  await symlink(outside, join(directory, 'models'));
  const content = Buffer.from('model fixture');
  const file = {
    source: 'https://huggingface.co/example/model.bin',
    target: 'model.bin',
    size: content.length,
    digest: createHash('sha256').update(content).digest('hex'),
    algorithm: 'sha256' as const,
  };
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => new Response(content));
  try {
    process.chdir(directory);
    await assert.rejects(
      downloadVerifiedModelFile(
        file,
        join(directory, 'models', file.target),
        new AbortController().signal,
        () => {},
      ),
      /unsafe model path/,
    );
    assert.equal(fetchMock.mock.callCount(), 0);
    assert.deepEqual(await readdir(outside), []);
  } finally {
    process.chdir(workspace);
    await rm(directory, {recursive: true, force: true});
  }
});
