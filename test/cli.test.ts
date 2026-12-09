import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));

test('paid CLI resumes a saved storyboard without script-provider credentials', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'paid-resume-test-'));
  try {
    await mkdir(join(directory, 'assets'));
    await writeFile(
      join(directory, 'storyboard.json'),
      JSON.stringify({
        title: 'Saved storyboard',
        scenes: [{name: 'Opening', narration: 'Saved narration.', imagePrompt: 'Test image'}],
      }),
    );
    await writeFile(
      join(directory, 'scene-1.json'),
      JSON.stringify({
        name: 'Opening',
        narration: 'Saved narration.',
        image: 'scene-1.jpg',
        audio: 'scene-1.wav',
        frames: 24,
        captions: [],
      }),
    );

    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !/^(?:PAID|SCRIPT|IMAGE|VOICE|OPENAI)_/.test(key)),
    );
    Object.assign(env, {
      IMAGE_PROVIDER: 'compatible',
      IMAGE_BASE_URL: 'http://127.0.0.1:1234/v1',
      IMAGE_API_KEY: 'test-image-key',
      IMAGE_MODEL: 'test-image-model',
      VOICE_PROVIDER: 'compatible',
      VOICE_BASE_URL: 'http://127.0.0.1:1234/v1',
      VOICE_API_KEY: 'test-voice-key',
      VOICE_MODEL: 'test-voice-model',
      VOICE: 'test-voice',
    });

    const {stdout} = await execFileAsync(
      join(root, 'node_modules/.bin/tsx'),
      [join(root, 'src/cli.ts'), '--resume-paid', directory, '--prepare-only'],
      {cwd: directory, env},
    );

    assert.match(stdout, /Project ready at/);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
