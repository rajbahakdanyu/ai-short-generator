import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {buildPaidShort} from '../src/paid.ts';
import {applyPronunciations, pronunciationsSchema} from '../src/pronunciation.ts';
import {paidProviders} from '../src/providers/config.ts';

test('pronunciations match whole terms, prefer longer phrases, and never cascade', () => {
  const entries = pronunciationsSchema.parse([
    {text: 'SQL', sayAs: 'sequel'},
    {text: 'SQL Server', sayAs: 'database server'},
    {text: 'sequel', sayAs: 'follow-up'},
    {text: 'C++', sayAs: 'C plus plus'},
  ]);
  const written = 'sql SERVER uses SQL, not MySQL, \u03b4SQL or cafe\u0301SQL. C++ is not C++17. A sequel.';
  assert.equal(
    applyPronunciations(written, entries),
    'database server uses sequel, not MySQL, \u03b4SQL or cafe\u0301SQL. C plus plus is not C++17. A follow-up.',
  );
  assert.equal(applyPronunciations(written), written);
});

test('pronunciation dictionaries reject ambiguous and invalid entries', () => {
  for (const entries of [
    [{text: '', sayAs: 'spoken'}],
    [{text: 'written', sayAs: ' '}],
    [{text: 'x'.repeat(81), sayAs: 'spoken'}],
    [{text: 'written', sayAs: 'x'.repeat(201)}],
    Array.from({length: 51}, (_, index) => ({text: `term ${index}`, sayAs: 'spoken'})),
    [{text: 'two\nlines', sayAs: 'spoken'}],
    [
      {text: 'SQL', sayAs: 'one'},
      {text: 'sql', sayAs: 'two'},
    ],
    [
      {text: 'K', sayAs: 'one'},
      {text: '\u212a', sayAs: 'two'},
    ],
  ]) {
    assert.equal(pronunciationsSchema.safeParse(entries).success, false);
  }
});

test('changed speech in a later paid scene blocks all requests, including legacy voice caches', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pronunciation-checkpoint-'));
  try {
    const assets = join(directory, 'assets');
    await mkdir(assets);
    await writeFile(
      join(directory, 'storyboard.json'),
      JSON.stringify({
        title: 'Resume preflight',
        pronunciations: [{text: 'SQL', sayAs: 'sequel'}],
        scenes: [
          {narration: 'Unfinished first scene.', imagePrompt: 'First image'},
          {narration: 'SQL lesson.', imagePrompt: 'Second image'},
        ],
      }),
    );
    const config = {
      provider: 'compatible',
      apiKey: 'test',
      model: 'fixture',
      baseUrl: 'http://127.0.0.1:1',
    };
    const providers = paidProviders(
      false,
      {image: config, voice: {...config, voice: 'fixture'}},
      false,
      true,
    );
    const spokenInput = join(directory, 'scene-2.speech-text');
    await writeFile(spokenInput, 'SQL lesson.');
    const resume = () =>
      buildPaidShort(providers, '', directory, {
        beforeRequest: async () => assert.fail('Unexpected paid request before speech validation'),
      });
    await assert.rejects(resume, /Scene 2 spoken text changed/);
    await rm(spokenInput);
    await writeFile(join(assets, 'scene-2.speech'), 'legacy cached speech');
    await assert.rejects(resume, /Scene 2 spoken text changed/);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
