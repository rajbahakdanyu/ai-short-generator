import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {writeAtomic} from '../src/checkpoint.ts';

test('failed atomic writes preserve the destination and remove temporary files', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'checkpoint-test-'));
  const target = join(directory, 'existing-directory');
  try {
    await mkdir(target);
    await writeFile(join(target, 'preserved'), 'original');

    await assert.rejects(writeAtomic(target, 'incomplete replacement'));

    assert.deepEqual(await readdir(directory), ['existing-directory']);
    assert.equal(await readFile(join(target, 'preserved'), 'utf8'), 'original');
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
