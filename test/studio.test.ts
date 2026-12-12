import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {createServer as createHttpServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {setTimeout} from 'node:timers/promises';
import {createServer, type ViteDevServer} from 'vite';
import {studioApi} from '../server/studio-api.ts';
import {localTimingProfile} from '../server/timing.ts';
import {parseUpload} from '../server/uploads.ts';
import {run} from '../src/media.ts';

const headers = {'X-Short-Studio': '1', 'Content-Type': 'application/json'};

function serverAddress(server: {address(): unknown}) {
  const address = server.address();
  assert.ok(address && typeof address === 'object' && 'port' in address);
  return `http://127.0.0.1:${address.port}`;
}

test('Studio resumes paid jobs across a restart and only retries missing assets', {
  timeout: 30_000,
}, async () => {
  const workspace = process.cwd();
  const directory = await mkdtemp(join(tmpdir(), 'short-studio-test-'));
  let studio: ViteDevServer | undefined;
  let failVoice = true;
  let scriptPrompt = '';
  const imageCalls = new Map<string, number>();
  const voiceCalls = new Map<string, number>();
  const board = {
    title: 'Mock educational Short',
    scenes: [
      {
        name: 'Opening',
        narration: 'First scene.',
        imagePrompt: 'First prompt',
        sources: 'Opening references',
      },
      {name: 'Conclusion', narration: 'Second scene.', imagePrompt: 'Second prompt'},
    ],
  };
  const image = await readFile(new URL('../demo/scene-1.jpg', import.meta.url));
  const wavPath = join(directory, 'fixture.wav');
  await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', wavPath]);
  const wav = await readFile(wavPath);
  const provider = createHttpServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/chat/completions') {
      scriptPrompt = body.messages[0].content;
      return res.end(
        JSON.stringify({
          choices: [{message: {content: JSON.stringify(board)}}],
          usage: {prompt_tokens: 1024, completion_tokens: 96, total_tokens: 1120},
        }),
      );
    }
    if (req.url === '/images/generations') {
      const prompt = String(body.prompt);
      imageCalls.set(prompt, (imageCalls.get(prompt) ?? 0) + 1);
      return res.end(JSON.stringify({data: [{b64_json: image.toString('base64')}]}));
    }
    if (req.url === '/audio/speech') {
      const input = String(body.input);
      voiceCalls.set(input, (voiceCalls.get(input) ?? 0) + 1);
      if (input === 'Second scene.' && failVoice) {
        res.statusCode = 503;
        return res.end('{}');
      }
      res.setHeader('Content-Type', 'audio/wav');
      return res.end(wav);
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
  try {
    const browserCache = join(workspace, 'node_modules', '.remotion');
    await mkdir(browserCache, {recursive: true});
    await symlink(browserCache, join(directory, '.remotion'), 'junction');
    process.chdir(directory);
    const openStudio = async () => {
      studio = await createServer({
        configFile: false,
        cacheDir: join(directory, 'vite-cache'),
        plugins: [studioApi()],
        server: {host: '127.0.0.1', port: 0, watch: null},
      });
      await studio.listen();
      assert.ok(studio.httpServer);
      return `${serverAddress(studio.httpServer)}/api/studio`;
    };
    let base = await openStudio();
    const config = {
      provider: 'compatible',
      apiKey: 'fake-test-key',
      baseUrl: serverAddress(provider),
      model: 'fixture',
    };
    const selection = {script: config, image: config, voice: {...config, voice: 'fixture'}};
    async function request(path: string, init?: RequestInit) {
      const res = await fetch(`${base}/${path}`, init);
      const value = await res.json();
      assert.ok(res.ok, JSON.stringify(value));
      return value;
    }
    async function waitFor(id: string, phase: string) {
      for (let attempt = 0; attempt < 600; attempt++) {
        const job = await request(`jobs/${id}`);
        if (job.phase === phase) return job;
        if (['Complete', 'Failed', 'Cancelled'].includes(job.phase)) assert.fail(JSON.stringify(job));
        await setTimeout(100);
      }
      assert.fail(`Job did not reach ${phase}`);
    }
    const plan = await request('paid', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        mode: 'plan',
        topic: 'Test',
        storyTemplate: 'myth',
        storyBeats: 'State the claim. Compare with evidence. Share the correction.',
        artDirection: 'Soft watercolor, muted blue palette, delicate ink outlines.',
        targetDurationSeconds: 60,
        estimate: {script: 0.01, visual: 0, voice: 0, limit: 1},
        selection,
      }),
    });
    const plannedJob = await waitFor(plan.id, 'Complete');
    assert.equal(plannedJob.hasCaptions, false);
    assert.equal(plannedJob.confirmedSpend, null);
    assert.equal(plannedJob.estimatedSpend, 0.01);
    assert.deepEqual(plannedJob.estimatedRates, {script: 0.01, visual: 0, voice: 0});
    assert.deepEqual(plannedJob.providerReportedUsage, [
      {
        stage: 'script',
        provider: 'compatible',
        model: 'fixture',
        responses: 1,
        inputTokens: 1024,
        outputTokens: 96,
        totalTokens: 1120,
      },
    ]);
    assert.deepEqual(
      plannedJob.providerActivity.map(
        ({
          stage,
          provider,
          model,
          outcome,
        }: {
          stage: string;
          provider: string;
          model: string;
          outcome: string;
        }) => ({stage, provider, model, outcome}),
      ),
      [
        {stage: 'script', provider: 'compatible', model: 'fixture', outcome: 'started'},
        {stage: 'script', provider: 'compatible', model: 'fixture', outcome: 'succeeded'},
      ],
    );
    assert.ok(plannedJob.providerActivity[1].durationMs >= 0);
    assert.doesNotMatch(JSON.stringify(plannedJob), /fake-test-key/);
    assert.match(scriptPrompt, /common misconception/);
    assert.match(scriptPrompt, /State the claim\. Compare with evidence\./);
    assert.match(scriptPrompt, /60 seconds of spoken narration/);
    assert.match(scriptPrompt, /Soft watercolor, muted blue palette, delicate ink outlines\./);
    const plannedBoard = (await request(`jobs/${plan.id}/draft`)).manifest;
    assert.equal(plannedBoard.artDirection, 'Soft watercolor, muted blue palette, delicate ink outlines.');
    assert.deepEqual(
      plannedBoard.scenes.map((scene: {targetSeconds?: number}) => scene.targetSeconds),
      [30, 30],
    );
    assert.equal((await fetch(`${base}/jobs/${plan.id}/captions.vtt`)).status, 404);

    const pronunciations = [{text: 'First', sayAs: 'Furst'}];
    const approvedBoard = {
      ...plannedBoard,
      pronunciations,
      scenes: plannedBoard.scenes.map((scene: {name: string}, index: number) =>
        index === 0 ? {...scene, artDirectionOverride: 'Charcoal outlines for this scene.'} : scene,
      ),
    };
    const form = new FormData();
    form.set(
      'request',
      JSON.stringify({
        mode: 'prepare',
        board: approvedBoard,
        selection,
        estimate: {script: 0, visual: 1, voice: 1, limit: 4},
      }),
    );
    form.set('music', new Blob([wav], {type: 'audio/wav'}), 'music.wav');
    const job = await request('paid', {method: 'POST', headers: {'X-Short-Studio': '1'}, body: form});
    const failed = await waitFor(job.id, 'Failed');
    assert.equal(failed.resumable, true);
    assert.equal((await request(`jobs/${job.id}/draft`)).manifest.scenes[0].audio, 'scene-1.wav');
    assert.ok(
      failed.providerActivity.some(
        ({stage, outcome}: {stage: string; outcome: string}) => stage === 'voice' && outcome === 'failed',
      ),
    );

    await studio?.close();
    failVoice = false;
    const storyboardFile = join(directory, 'output', `studio-${job.id}`, 'storyboard.json');
    await writeFile(
      storyboardFile,
      JSON.stringify({...approvedBoard, pronunciations: [{text: 'First', sayAs: 'Changed'}]}),
    );
    base = await openStudio();
    assert.equal((await request(`jobs/${job.id}`)).phase, 'Failed');
    await request(`jobs/${job.id}/resume`, {
      method: 'POST',
      headers,
      body: JSON.stringify({mode: 'plan', selection}),
    });
    const changedSpeech = await waitFor(job.id, 'Failed');
    assert.match(changedSpeech.error, /spoken text changed/);
    assert.deepEqual(changedSpeech.usage, {script: 0, visual: 2, voice: 2});
    assert.equal(voiceCalls.get('Furst scene.'), 1);
    assert.equal(voiceCalls.get('Changed scene.'), undefined);
    await writeFile(storyboardFile, JSON.stringify(approvedBoard));
    await request(`jobs/${job.id}/resume`, {
      method: 'POST',
      headers,
      body: JSON.stringify({mode: 'plan', selection}),
    });
    await setTimeout(125);
    const capped = await waitFor(job.id, 'Failed');
    assert.match(capped.error, /spending limit reached/);
    assert.equal(capped.estimatedSpend, 4);
    assert.deepEqual(capped.usage, {script: 0, visual: 2, voice: 2});
    assert.equal(voiceCalls.get('Second scene.'), 1);

    assert.equal(
      (
        await request(`jobs/${job.id}/resume`, {
          method: 'POST',
          headers,
          body: JSON.stringify({mode: 'plan', selection, resumeLimit: 5}),
        })
      ).id,
      job.id,
    );
    assert.equal((await waitFor(job.id, 'Complete')).hasCaptions, true);
    const {manifest} = await request(`jobs/${job.id}/draft`);
    assert.equal(manifest.version, 1);
    assert.equal(manifest.music, 'music.wav');
    assert.equal(manifest.scenes[0].name, 'Opening');
    assert.equal(manifest.scenes[0].sources, 'Opening references');
    assert.equal(manifest.scenes[0].narration, 'First scene.');
    assert.equal(manifest.scenes[0].targetSeconds, 30);
    assert.ok(manifest.scenes[0].speechSeconds > 0);
    assert.equal(manifest.artDirection, 'Soft watercolor, muted blue palette, delicate ink outlines.');
    assert.equal(manifest.scenes[0].artDirectionOverride, 'Charcoal outlines for this scene.');
    assert.equal(
      manifest.scenes[0].captions.map((cue: {text: string}) => cue.text).join(' '),
      'First scene.',
    );
    assert.deepEqual(manifest.pronunciations, pronunciations);
    assert.deepEqual([...imageCalls.values()], [1, 1]);
    assert.ok(
      [...imageCalls.keys()].some((prompt) => prompt.startsWith('Charcoal outlines for this scene.')),
    );
    assert.ok(
      [...imageCalls.keys()].some((prompt) =>
        prompt.startsWith('Soft watercolor, muted blue palette, delicate ink outlines.'),
      ),
    );
    const regenerated = await fetch(`${base}/scene-visual`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        consent: true,
        kind: 'image',
        prompt: 'A small observatory under the night sky.',
        sharedArtDirection: 'Global oil painting.',
        artDirectionOverride: 'Override in charcoal.',
        selection: config,
      }),
    });
    assert.equal(regenerated.status, 200);
    await regenerated.arrayBuffer();
    assert.ok(
      [...imageCalls.keys()].some((prompt) =>
        prompt.startsWith('Override in charcoal. A small observatory under the night sky.'),
      ),
    );
    assert.equal(voiceCalls.get('Furst scene.'), 1);
    assert.equal(voiceCalls.get('First scene.'), undefined);
    assert.equal(voiceCalls.get('Second scene.'), 2);
    assert.equal(
      (await request('jobs')).some((entry: {id: string}) => entry.id === job.id),
      true,
    );
    const captionStyle = {
      preset: 'bold',
      fontFamily: 'mono',
      fontSize: 60,
      color: '#00ff00',
      outlineWidth: 2,
      outlineColor: '#000000',
      position: 'bottom',
      edgeOffset: 300,
    };
    const exportForm = new FormData();
    const audioMix = {enabled: true, narrationVolume: 0.6, duckMusic: true};
    const exportQuality = {preset: 'custom', resolution: 720, crf: 24};
    exportForm.set(
      'storyboard',
      JSON.stringify({
        title: 'Round trip',
        artDirection: manifest.artDirection,
        aspectRatio: 'square',
        exportQuality,
        musicVolume: 0.25,
        showCaptions: false,
        captionStyle,
        audioMix,
        pronunciations,
        scenes: [
          {
            ...manifest.scenes[0],
            kind: 'image',
            frames: 36,
            focalX: 15,
            focalY: 82,
            motion: {
              mode: 'custom',
              start: {x: 0, y: 0, zoom: 1},
              end: {x: 8, y: -3, zoom: 1.4},
              intensity: 0.6,
            },
            transition: {type: 'crossfade', durationFrames: 12},
          },
        ],
      }),
    );
    exportForm.set('visual-0', new Blob([image], {type: 'image/jpeg'}), 'scene.jpg');
    exportForm.set('voice-0', new Blob([wav], {type: 'audio/wav'}), 'voice.wav');
    exportForm.set('music', new Blob([wav], {type: 'audio/wav'}), 'music.wav');
    const exported = await request('export', {
      method: 'POST',
      headers: {'X-Short-Studio': '1'},
      body: exportForm,
    });
    const result = await waitFor(exported.id, 'Complete');
    assert.equal(result.hasVideo, true);
    assert.equal(result.hasDraft, true);
    const draft = (await request(`jobs/${exported.id}/draft`)).manifest;
    assert.equal(draft.artDirection, manifest.artDirection);
    assert.deepEqual(draft.scenes[0], {
      ...manifest.scenes[0],
      frames: 36,
      focalX: 15,
      focalY: 82,
      motion: {
        mode: 'custom',
        start: {x: 0, y: 0, zoom: 1},
        end: {x: 8, y: -3, zoom: 1.4},
        intensity: 0.6,
      },
      transition: {type: 'crossfade', durationFrames: 12},
    });
    assert.equal(draft.aspectRatio, 'square');
    assert.deepEqual(draft.exportQuality, exportQuality);
    assert.equal(draft.musicVolume, 0.25);
    assert.equal(draft.showCaptions, false);
    assert.deepEqual(draft.captionStyle, captionStyle);
    assert.deepEqual(draft.audioMix, audioMix);
    assert.deepEqual(draft.pronunciations, pronunciations);
    assert.equal(result.hasCaptions, true);
    const exportedDirectory = join(directory, 'output', `studio-${exported.id}`);
    const exportedVideo = join(exportedDirectory, 'short.mp4');
    const {stdout: videoMetadata} = await run('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=codec_name,width,height,pix_fmt',
      '-of',
      'csv=p=0',
      exportedVideo,
    ]);
    assert.equal(videoMetadata.trim(), 'h264,720,720,yuv420p');
    assert.match((await readFile(exportedVideo)).toString('latin1'), /\bcrf=24\.0\b/);
    const mixForm = new FormData();
    mixForm.set('request', JSON.stringify({scenes: [{frames: 36}], audioMix, musicVolume: 0.25}));
    mixForm.set('voice-0', new Blob([wav], {type: 'audio/wav'}), 'voice.wav');
    mixForm.set('music', new Blob([wav], {type: 'audio/wav'}), 'music.wav');
    const mixResponse = await fetch(`${base}/audio-mix`, {
      method: 'POST',
      headers: {'X-Short-Studio': '1'},
      body: mixForm,
    });
    assert.equal(mixResponse.status, 200);
    assert.match(mixResponse.headers.get('content-type') ?? '', /audio\/wav/);
    const previewMix = join(directory, 'preview-mix.wav');
    await writeFile(previewMix, new Uint8Array(await mixResponse.arrayBuffer()));
    async function level(path: string, name: string) {
      const raw = join(directory, name);
      await run('ffmpeg', [
        '-v',
        'error',
        '-i',
        path,
        '-ss',
        '0.3',
        '-t',
        '0.5',
        '-vn',
        '-ac',
        '2',
        '-ar',
        '48000',
        '-f',
        'f32le',
        raw,
      ]);
      const samples = await readFile(raw);
      let sum = 0;
      for (let index = 0; index < samples.length; index += 4) sum += samples.readFloatLE(index) ** 2;
      return Math.sqrt(sum / (samples.length / 4));
    }
    const previewLevel = await level(previewMix, 'preview.pcm');
    const mixedLevel = await level(join(exportedDirectory, 'short.mp4'), 'mixed.pcm');
    assert.ok(previewLevel > 0.01);
    assert.ok(
      Math.abs(mixedLevel / previewLevel - 1) < 0.03,
      `Preview/export audio mismatch: ${previewLevel} / ${mixedLevel}`,
    );
    for (const format of ['srt', 'vtt'] as const) {
      const response = await fetch(`${base}/jobs/${exported.id}/captions.${format}`);
      assert.equal(response.status, 200);
      assert.equal(
        response.headers.get('content-type'),
        `${format === 'srt' ? 'application/x-subrip' : 'text/vtt'}; charset=utf-8`,
      );
      const content = await response.text();
      const separator = format === 'srt' ? ',' : '.';
      assert.equal(
        content,
        `${format === 'vtt' ? 'WEBVTT\n\n' : ''}1\n00:00:00${separator}000 --> 00:00:01${separator}000\nFirst scene.\n\n`,
      );
      assert.equal(await readFile(join(exportedDirectory, `short.${format}`), 'utf8'), content);
    }
    const video = await fetch(`${base}/jobs/${exported.id}/video`, {headers: {Range: 'bytes=0-15'}});
    assert.equal(video.status, 206);
    assert.equal((await video.arrayBuffer()).byteLength, 16);
    async function captionFrame(name: string) {
      const frame = join(directory, name);
      await run('ffmpeg', [
        '-v',
        'error',
        '-i',
        join(exportedDirectory, 'short.mp4'),
        '-ss',
        '0.3',
        '-vf',
        'crop=464:332:126:332',
        '-frames:v',
        '1',
        frame,
      ]);
      return readFile(frame);
    }
    const withoutCaptions = await captionFrame('without-captions.png');

    await studio?.close();
    await writeFile(
      join(exportedDirectory, 'project.json'),
      JSON.stringify({...draft, showCaptions: undefined, captionStyle: undefined, audioMix: undefined}),
    );
    const exportManifest = join(directory, 'output', `studio-${exported.id}`, 'job.json');
    const interrupted = JSON.parse(await readFile(exportManifest, 'utf8'));
    await writeFile(
      exportManifest,
      JSON.stringify({...interrupted, phase: 'Rendering video', file: undefined}),
    );
    base = await openStudio();
    const local = await request(`jobs/${exported.id}`);
    assert.equal(local.resumable, true);
    assert.equal(local.resumeNeedsProviders, false);
    await request(`jobs/${exported.id}/resume`, {method: 'POST', headers: {'X-Short-Studio': '1'}});
    assert.equal((await waitFor(exported.id, 'Complete')).hasVideo, true);
    const defaultCaptions = await captionFrame('default-captions.png');
    assert.notDeepEqual(defaultCaptions, withoutCaptions);
    const legacyLevel = await level(join(exportedDirectory, 'short.mp4'), 'legacy.pcm');
    assert.ok(legacyLevel > mixedLevel * 1.3, 'Legacy playback unexpectedly used mix processing');

    await studio?.close();
    await writeFile(
      join(exportedDirectory, 'project.json'),
      JSON.stringify({...draft, showCaptions: true, audioMix: {...audioMix, enabled: false}}),
    );
    await writeFile(
      exportManifest,
      JSON.stringify({...interrupted, phase: 'Rendering video', file: undefined}),
    );
    base = await openStudio();
    await request(`jobs/${exported.id}/resume`, {method: 'POST', headers: {'X-Short-Studio': '1'}});
    await waitFor(exported.id, 'Complete');
    assert.notDeepEqual(await captionFrame('styled-captions.png'), defaultCaptions);
    assert.deepEqual((await request(`jobs/${exported.id}/draft`)).manifest.captionStyle, captionStyle);
    const bypassedLevel = await level(join(exportedDirectory, 'short.mp4'), 'bypassed.pcm');
    assert.ok(Math.abs(bypassedLevel / legacyLevel - 1) < 0.001, 'Bypass changed legacy audio');

    await request(`jobs/${job.id}`, {method: 'DELETE', headers});
    assert.equal((await fetch(`${base}/jobs/${job.id}`)).status, 404);
  } finally {
    await studio?.close();
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
    process.chdir(workspace);
    await rm(directory, {recursive: true, force: true});
  }
});

test('Studio API guards requests and shares one generation slot', async () => {
  const workspace = process.cwd();
  const directory = await mkdtemp(join(tmpdir(), 'short-studio-routes-'));
  let stalledRequests = 0;
  const stalled = createHttpServer(() => {
    stalledRequests++;
  });
  await new Promise<void>((resolve) => stalled.listen(0, '127.0.0.1', resolve));
  let studio: ViteDevServer | undefined;
  try {
    process.chdir(directory);
    studio = await createServer({
      configFile: false,
      cacheDir: join(directory, 'vite-cache'),
      plugins: [studioApi()],
      server: {host: '127.0.0.1', port: 0, watch: null},
    });
    await studio.listen();
    assert.ok(studio.httpServer);
    const base = `${serverAddress(studio.httpServer)}/api/studio`;
    const missingId = '00000000-0000-4000-8000-000000000000';
    async function expect(path: string, status: number, error: string | undefined, init?: RequestInit) {
      const res = await fetch(`${base}/${path}`, init);
      const value = await res.json();
      assert.equal(res.status, status, `${init?.method ?? 'GET'} ${path}: ${JSON.stringify(value)}`);
      assert.equal(value.error, error);
      return value;
    }

    await expect('jobs', 403, 'Open Short Studio using its local address.', {
      headers: {Origin: 'http://example.com'},
    });
    await expect('export', 403, 'Studio request header missing.', {method: 'POST'});
    await expect('audio-mix', 403, 'Studio request header missing.', {method: 'POST'});
    await expect('rewrite', 403, 'Studio request header missing.', {method: 'POST'});
    await expect('hooks', 403, 'Studio request header missing.', {method: 'POST'});
    await expect('preflight', 403, 'Studio request header missing.', {method: 'POST'});
    await expect('scene-visual', 403, 'Studio request header missing.', {method: 'POST'});
    await expect('diagnostics', 403, 'Studio request header missing.', {method: 'POST'});
    await expect('storage', 403, 'Studio request header missing.', {method: 'POST'});
    await expect('models', 403, 'Studio request header missing.', {method: 'POST'});
    await expect('models/gemma-script/install', 403, 'Studio request header missing.', {method: 'POST'});
    await expect('timing-estimate', 403, 'Studio request header missing.', {method: 'POST'});
    await expect('cache/clear', 403, 'Studio request header missing.', {method: 'POST'});
    await expect('cache/clear', 404, 'Studio resource not found.');
    const diagnostics = await expect('diagnostics', 200, undefined, {
      method: 'POST',
      headers,
      body: JSON.stringify({format: 'animated'}),
    });
    assert.equal(typeof diagnostics.checkedAt, 'string');
    assert.ok(Array.isArray(diagnostics.checks));
    assert.ok(diagnostics.checks.some((check: {id: string}) => check.id === 'ffmpeg'));
    assert.ok(
      diagnostics.checks.some(
        (check: {id: string; status: string}) =>
          check.id === 'image-model' && check.status === 'not-required',
      ),
    );
    assert.ok(
      diagnostics.checks.some(
        (check: {id: string; status: string; guidance?: string}) =>
          check.id === 'script-model' &&
          check.status === 'missing' &&
          check.guidance?.includes('Local model settings'),
      ),
    );
    assert.ok(
      diagnostics.checks.every((check: {status: string}) =>
        ['ready', 'missing', 'error', 'not-required'].includes(check.status),
      ),
    );
    const hardware = await expect('hardware', 200, undefined);
    assert.equal(typeof hardware.facts.platform, 'string');
    assert.equal(typeof hardware.facts.architecture, 'string');
    assert.equal(typeof hardware.facts.logicalProcessors, 'number');
    assert.equal(typeof hardware.facts.memoryGiB, 'number');
    assert.ok(['documented-baseline', 'constrained', 'untested'].includes(hardware.compatibility));
    const models = await expect('models', 200, undefined, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(models.models.length, 3);
    assert.deepEqual(models.downloads, {});
    assert.ok(models.models.every((model: {status: string}) => model.status === 'missing'));
    assert.deepEqual(
      models.models.map((model: {configured: string[]}) => model.configured),
      [['Script generation'], ['Illustration generation'], ['Narration synthesis', 'Voice bank']],
    );
    const rejectedInstall = await fetch(`${base}/models/gemma-script/install`, {
      method: 'POST',
      headers,
      body: JSON.stringify({licenseAccepted: false}),
    });
    assert.equal(rejectedInstall.status, 400);
    assert.deepEqual(await fetch(`${base}/models/downloads`).then((response) => response.json()), {});
    assert.ok(!(await readdir(directory)).includes('.local-models'));
    assert.ok(!(await readdir(directory)).includes('.kokoro'));
    const emptyEstimate = await expect('timing-estimate', 200, undefined, {
      method: 'POST',
      headers,
      body: JSON.stringify({mode: 'direct', settings: {format: 'animated'}}),
    });
    assert.equal(emptyEstimate.estimate, undefined);
    assert.ok(!(await readdir(directory)).includes('output'));
    const timingProfile = localTimingProfile({format: 'animated'}, 'direct');
    for (const [index, durationMs] of [12_000, 18_000].entries()) {
      const historyDirectory = join(directory, 'output', `studio-timing-${index}`);
      await mkdir(historyDirectory, {recursive: true});
      await writeFile(
        join(historyDirectory, 'job.json'),
        JSON.stringify({
          phase: 'Complete',
          timingProfile,
          durationMs,
          providerActivity:
            index === 0
              ? [
                  {
                    stage: 'visual',
                    provider: 'google',
                    model: 'gemini-2.5-flash-image',
                    outcome: 'succeeded',
                    durationMs: 2_000,
                  },
                ]
              : [],
        }),
      );
    }
    const matchingEstimate = await expect('timing-estimate', 200, undefined, {
      method: 'POST',
      headers,
      body: JSON.stringify({mode: 'direct', settings: {format: 'animated'}}),
    });
    assert.deepEqual(matchingEstimate.estimate, {
      medianMs: 15_000,
      lowMs: 12_000,
      highMs: 18_000,
      sampleCount: 2,
    });
    const cacheDirectory = join(directory, 'output', 'local-generation-cache');
    await mkdir(cacheDirectory, {recursive: true});
    const cacheMarker = join(cacheDirectory, 'marker');
    await writeFile(cacheMarker, 'cache data');
    const modelPath = join(directory, 'custom-script.gguf');
    await writeFile(modelPath, 'weights');
    const storage = await expect('storage', 200, undefined, {
      method: 'POST',
      headers,
      body: JSON.stringify({scriptModel: modelPath, format: 'animated'}),
    });
    assert.deepEqual(
      storage.models.find((model: {location: string}) => model.location === 'custom-script.gguf'),
      {name: 'Script model', location: 'custom-script.gguf', bytes: 7, status: 'ready'},
    );
    assert.equal(
      storage.caches.find((cache: {location: string}) => cache.location === 'output/local-generation-cache')
        .bytes,
      10,
    );
    assert.equal(
      storage.totals.finalOutputBytes,
      storage.jobs.reduce((sum: number, job: {finalBytes: number}) => sum + job.finalBytes, 0),
    );
    await expect(
      'cache/clear',
      409,
      'Reusable generation cache changed since preview. Refresh Generation history and review the cleanup target.',
      {method: 'POST', headers, body: JSON.stringify({expectedBytes: 9})},
    );
    const unapprovedVisual = await fetch(`${base}/scene-visual`, {
      method: 'POST',
      headers,
      body: JSON.stringify({kind: 'image', prompt: 'A new scene visual.'}),
    });
    assert.equal(unapprovedVisual.status, 400);
    assert.ok((await unapprovedVisual.json()).error);
    await expect('jobs/not-an-id', 404, 'Job not found.', {method: 'DELETE', headers});
    await expect(`jobs/${missingId}`, 404, 'Job not found.', {method: 'DELETE', headers});
    await expect(`jobs/${missingId}/cancel`, 404, 'Studio resource not found.', {method: 'POST', headers});
    await expect(`jobs/${missingId}/resume`, 400, 'This job has no resumable project.', {
      method: 'POST',
      headers,
    });
    await expect(`jobs/${missingId}`, 404, 'Studio resource not found.');
    await expect('jobs', 404, 'Studio resource not found.', {method: 'PUT', headers});
    assert.deepEqual(await expect('jobs', 200, undefined), []);

    const oversizedSpeech = await fetch(`${base}/voice`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        narration: 'x '.repeat(21),
        pronunciations: [{text: 'x', sayAs: 'z'.repeat(200)}],
      }),
    });
    assert.equal(oversizedSpeech.status, 400);
    assert.match((await oversizedSpeech.json()).error, /4000/);
    const emptyRewrite = await fetch(`${base}/rewrite`, {
      method: 'POST',
      headers,
      body: JSON.stringify({selectedText: '  '}),
    });
    assert.equal(emptyRewrite.status, 400);
    assert.ok((await emptyRewrite.json()).error);
    const preflightResponse = await fetch(`${base}/preflight`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        mode: 'prepare',
        sceneCount: 2,
        selection: {
          image: {
            provider: 'google',
            model: 'gemini-2.5-flash-image',
            apiKey: 'fixture-image-secret',
            baseUrl: serverAddress(stalled),
          },
          voice: {
            provider: 'openai',
            model: 'gpt-4o-mini-tts',
            voice: 'alloy',
            apiKey: 'fixture-voice-secret',
            baseUrl: 'https://api.openai.com/v1',
          },
        },
      }),
    });
    assert.equal(preflightResponse.status, 200);
    const preflight = await preflightResponse.json();
    assert.deepEqual(
      preflight.stages.map(
        ({
          capability,
          destination,
          operations,
        }: {
          capability: string;
          destination: string;
          operations: number;
        }) => ({capability, destination, operations}),
      ),
      [
        {capability: 'Scene image generation', destination: 'local', operations: 2},
        {capability: 'Narration synthesis', destination: 'remote', operations: 2},
      ],
    );
    assert.deepEqual(preflight.stages[0].timeEstimate, {
      medianMs: 2_000,
      lowMs: 2_000,
      highMs: 2_000,
      sampleCount: 1,
    });
    assert.doesNotMatch(JSON.stringify(preflight), /fixture-(?:image|voice)-secret/);
    assert.equal(stalledRequests, 0, 'Preflight unexpectedly contacted a provider endpoint.');
    const emptyHooks = await fetch(`${base}/hooks`, {
      method: 'POST',
      headers,
      body: JSON.stringify({narrations: []}),
    });
    assert.equal(emptyHooks.status, 400);
    assert.ok((await emptyHooks.json()).error);
    for (const input of [
      {scenes: [{frames: 30}], audioMix: {enabled: false}},
      {scenes: [{frames: 30}], audioMix: {enabled: true, narrationVolume: 2.01}},
      {scenes: Array.from({length: 6}, () => ({frames: 3600})), audioMix: {enabled: true}},
    ]) {
      const form = new FormData();
      form.set('request', JSON.stringify(input));
      const response = await fetch(`${base}/audio-mix`, {
        method: 'POST',
        headers: {'X-Short-Studio': '1'},
        body: form,
      });
      assert.equal(response.status, 400);
      assert.ok((await response.json()).error);
    }

    const config = {
      provider: 'compatible',
      apiKey: 'fake',
      baseUrl: serverAddress(stalled),
      model: 'fixture',
    };
    const {id} = await expect('paid', 202, undefined, {
      method: 'POST',
      headers,
      body: JSON.stringify({mode: 'plan', topic: 'Test', selection: {script: config}}),
    });
    await expect('cache/clear', 409, 'Another generation is running.', {method: 'POST', headers});
    assert.equal(await readFile(cacheMarker, 'utf8'), 'cache data');
    await expect('voice', 409, 'Another generation is running.', {method: 'POST', headers, body: '{}'});
    await expect('audio-mix', 409, 'Another generation is running.', {method: 'POST', headers, body: '{}'});
    await expect('rewrite', 409, 'Another generation is running.', {
      method: 'POST',
      headers,
      body: JSON.stringify({selectedText: 'Only these words'}),
    });
    await expect('hooks', 409, 'Another generation is running.', {
      method: 'POST',
      headers,
      body: JSON.stringify({narrations: ['Opening', 'Story continues.']}),
    });
    await expect('scene-visual', 409, 'Another generation is running.', {
      method: 'POST',
      headers,
      body: JSON.stringify({consent: true, kind: 'image', prompt: 'A new scene visual.'}),
    });
    await expect(`jobs/${id}`, 409, 'Stop the generation before deleting it.', {method: 'DELETE', headers});
    assert.equal((await expect('jobs', 200, undefined))[0].phase, 'Running');
    await expect(`jobs/${id}/cancel`, 202, undefined, {method: 'POST', headers});
    let listed = {phase: 'Running'};
    for (let attempt = 0; attempt < 100 && listed.phase === 'Running'; attempt++) {
      await setTimeout(50);
      [listed] = await expect('jobs', 200, undefined);
    }
    assert.equal(listed.phase, 'Cancelled');
    const cancelled = await (await fetch(`${base}/jobs/${id}`)).json();
    assert.match(cancelled.error, /Provider calls already submitted may still be charged/);
    const released = await fetch(`${base}/voice`, {method: 'POST', headers, body: '{}'});
    assert.equal(released.status, 400);
    await expect('cache/clear', 200, undefined, {
      method: 'POST',
      headers,
      body: JSON.stringify({expectedBytes: 10}),
    });
    await assert.rejects(readFile(cacheMarker), {code: 'ENOENT'});
    await expect(`jobs/${id}`, 200, undefined, {method: 'DELETE', headers});
  } finally {
    await studio?.close();
    stalled.closeAllConnections();
    await new Promise<void>((resolve) => stalled.close(() => resolve()));
    process.chdir(workspace);
    await rm(directory, {recursive: true, force: true});
  }
});

test('Upload parsing stores files and enforces multipart limits', async () => {
  const server = createHttpServer(async (req, res) => {
    try {
      const upload = await parseUpload(req);
      const file = upload.files.get('visual-0');
      const bytes = file ? (await readFile(file)).byteLength : 0;
      await upload.cleanup();
      res.end(JSON.stringify({request: upload.fields.get('request'), bytes}));
    } catch (error) {
      res.statusCode = 400;
      res.end(JSON.stringify({error: error instanceof Error ? error.message : String(error)}));
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = serverAddress(server);
  const send = async (body: FormData | Blob) => (await fetch(base, {method: 'POST', body})).json();
  try {
    const valid = new FormData();
    valid.set('request', '{"mode":"paid"}');
    valid.set('visual-0', new Blob([new Uint8Array(3)], {type: 'image/jpeg'}), 'scene.jpg');
    assert.deepEqual(await send(valid), {request: '{"mode":"paid"}', bytes: 3});

    const oversized = new FormData();
    oversized.set('request', 'x'.repeat(512_001));
    assert.deepEqual(await send(oversized), {error: 'Upload metadata is too large.'});

    const duplicate = new FormData();
    duplicate.append('visual-0', new Blob(['a']), 'a.jpg');
    duplicate.append('visual-0', new Blob(['b']), 'b.jpg');
    assert.deepEqual(await send(duplicate), {error: 'Duplicate upload field.'});

    assert.deepEqual(await send(new Blob(['x'])), {error: 'Upload must be sent as multipart form data.'});
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('scene reference images are normalized locally and sent only to supported image models', async () => {
  const workspace = process.cwd();
  const directory = await mkdtemp(join(tmpdir(), 'short-studio-reference-'));
  const referenceImage = await readFile(new URL('../demo/scene-1.jpg', import.meta.url));
  const exif = Buffer.from('Exif\0\0PrivateFixtureGPS');
  const exifLength = exif.length + 2;
  const referenceWithMetadata = Buffer.concat([
    referenceImage.subarray(0, 2),
    Buffer.from([255, 225, exifLength >> 8, exifLength & 255]),
    exif,
    referenceImage.subarray(2),
  ]);
  let studio: ViteDevServer | undefined;
  let providerCalls = 0;
  let received:
    | {contents: {parts: {text?: string; inlineData?: {mimeType: string; data: string}}[]}[]}
    | undefined;
  const provider = createHttpServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    providerCalls++;
    received = JSON.parse(Buffer.concat(chunks).toString());
    res.setHeader('Content-Type', 'application/json');
    if (providerCalls === 4) {
      res.statusCode = 503;
      return res.end(JSON.stringify({error: 'Temporary provider failure.'}));
    }
    res.end(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [{inlineData: {mimeType: 'image/jpeg', data: referenceImage.toString('base64')}}],
            },
          },
        ],
      }),
    );
  });
  await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
  try {
    process.chdir(directory);
    studio = await createServer({
      configFile: false,
      cacheDir: join(directory, 'vite-cache'),
      plugins: [studioApi()],
      server: {host: '127.0.0.1', port: 0, watch: null},
    });
    await studio.listen();
    assert.ok(studio.httpServer);
    const base = `${serverAddress(studio.httpServer)}/api/studio`;
    const form = new FormData();
    form.set(
      'request',
      JSON.stringify({
        consent: true,
        kind: 'image',
        candidateCount: 2,
        prompt: 'A new scene visual.',
        selection: {
          provider: 'google',
          model: 'gemini-2.5-flash-image',
          apiKey: 'fixture-key',
          baseUrl: serverAddress(provider),
        },
      }),
    );
    form.set('referenceImage', new Blob([referenceWithMetadata], {type: 'image/jpeg'}), 'reference.jpg');
    const response = await fetch(`${base}/scene-visual`, {
      method: 'POST',
      headers: {'X-Short-Studio': '1'},
      body: form,
    });
    const result: {candidates: {mimeType: string; data: string}[]; warning?: string} = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.candidates.length, 2);
    assert.deepEqual(Buffer.from(result.candidates[0].data, 'base64'), referenceImage);
    assert.equal(result.candidates[0].mimeType, 'image/jpeg');
    assert.equal(providerCalls, 2);
    assert.ok(received?.contents[0]?.parts[0]?.text?.startsWith('A new scene visual.'));
    assert.equal(received?.contents[0]?.parts[1]?.inlineData?.mimeType, 'image/jpeg');
    const normalized = Buffer.from(received?.contents[0]?.parts[1]?.inlineData?.data ?? '', 'base64');
    assert.ok(normalized.length > 0);
    assert.notDeepEqual(normalized, referenceImage);
    assert.ok(!normalized.includes(Buffer.from('PrivateFixtureGPS')));

    await setTimeout(100);
    const partial = new FormData();
    partial.set(
      'request',
      JSON.stringify({
        consent: true,
        kind: 'image',
        candidateCount: 2,
        prompt: 'A new scene visual.',
        selection: {
          provider: 'google',
          model: 'gemini-2.5-flash-image',
          apiKey: 'fixture-key',
          baseUrl: serverAddress(provider),
        },
      }),
    );
    partial.set('referenceImage', new Blob([referenceWithMetadata], {type: 'image/jpeg'}), 'reference.jpg');
    const partialResponse = await fetch(`${base}/scene-visual`, {
      method: 'POST',
      headers: {'X-Short-Studio': '1'},
      body: partial,
    });
    const partialResult: {candidates: {mimeType: string; data: string}[]; warning?: string} =
      await partialResponse.json();
    assert.equal(partialResponse.status, 200);
    assert.equal(partialResult.candidates.length, 1);
    assert.match(partialResult.warning ?? '', /Generated 1 of 2 candidates/);
    assert.equal(providerCalls, 4);

    await setTimeout(100);
    const unsupported = new FormData();
    unsupported.set(
      'request',
      JSON.stringify({
        consent: true,
        kind: 'image',
        prompt: 'A new scene visual.',
        selection: {
          provider: 'openai',
          model: 'gpt-image-1',
          apiKey: 'fixture-key',
          baseUrl: serverAddress(provider),
        },
      }),
    );
    unsupported.set(
      'referenceImage',
      new Blob([referenceWithMetadata], {type: 'image/jpeg'}),
      'reference.jpg',
    );
    const rejected = await fetch(`${base}/scene-visual`, {
      method: 'POST',
      headers: {'X-Short-Studio': '1'},
      body: unsupported,
    });
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).error, /Google Gemini image-generation model/);
    assert.equal(providerCalls, 4);

    const invalidCount = await fetch(`${base}/scene-visual`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        consent: true,
        kind: 'image',
        candidateCount: 4,
        prompt: 'A new scene visual.',
      }),
    });
    assert.equal(invalidCount.status, 400);
  } finally {
    await studio?.close();
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
    process.chdir(workspace);
    await rm(directory, {recursive: true, force: true});
  }
});
