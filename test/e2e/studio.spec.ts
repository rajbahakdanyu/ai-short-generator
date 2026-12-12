import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setTimeout} from 'node:timers/promises';
import {expect, test} from '@playwright/test';
import {run} from '../../src/media.ts';

function silentWav(seconds: number) {
  const sampleRate = 48_000;
  const channels = 1;
  const bytesPerSample = 2;
  const dataBytes = sampleRate * seconds * channels * bytesPerSample;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(channels, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  wav.writeUInt16LE(channels * bytesPerSample, 32);
  wav.writeUInt16LE(bytesPerSample * 8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(dataBytes, 40);
  return wav;
}

test('model manager shows pinned model details and gates installation on licence acceptance', async ({
  page,
}) => {
  const installRequests: string[] = [];
  page.on('request', (requestEvent) => {
    if (new URL(requestEvent.url()).pathname.includes('/models/') && requestEvent.url().endsWith('/install'))
      installRequests.push(requestEvent.url());
  });
  await page.goto('/');
  await page.getByRole('button', {name: 'Generate', exact: true}).click();
  await page.getByRole('menuitem', {name: 'Model manager'}).click();
  const dialog = page.getByRole('dialog', {name: 'Model manager'});
  await expect(dialog.getByText('Gemma 3 1B Instruct · Q4_K_M')).toBeVisible();
  await expect(dialog.getByText('Stable Diffusion Turbo')).toBeVisible();
  await expect(dialog.getByText('Kokoro v1.0 ONNX')).toBeVisible();
  const install = dialog.getByRole('button', {name: 'Verify / install'}).first();
  await expect(install).toBeDisabled();
  await dialog.getByRole('checkbox', {name: /Gemma Terms of Use/}).check();
  await expect(install).toBeEnabled();
  expect(installRequests).toEqual([]);
  await page.keyboard.press('Escape');
});

test('paid queue entries expose restart credential re-entry', async ({page}) => {
  const id = '80128e2d-cc88-44e1-b9fc-0e61e906d067';
  let startedBody: Record<string, unknown> | undefined;
  await page.route('**/api/studio/queue', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {id, position: 0, kind: 'paid', requiresCredentials: true, startedAt: Date.now()},
      ]),
    }),
  );
  await page.route(`**/api/studio/jobs/${id}/queue`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        kind: 'paid',
        input: {
          mode: 'plan',
          topic: 'Queue credentials',
          storyTemplate: 'question',
          targetDurationSeconds: 45,
          selection: {
            script: {
              provider: 'compatible',
              model: 'fixture',
              baseUrl: 'http://127.0.0.1:1234',
            },
          },
        },
      }),
    }),
  );
  await page.route(`**/api/studio/jobs/${id}/start`, async (route) => {
    startedBody = route.request().postDataJSON();
    await route.fulfill({status: 202, contentType: 'application/json', body: JSON.stringify({id})});
  });
  await page.route(`**/api/studio/jobs/${id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({phase: 'Queued', progress: 0, queuePosition: 1}),
    }),
  );

  await page.goto('/');
  await page.getByRole('button', {name: 'Generate', exact: true}).click();
  await page.getByRole('menuitem', {name: 'Job queue'}).click();
  const queueDialog = page.getByRole('dialog', {name: 'Job queue'});
  await expect(queueDialog.getByText('Re-enter provider credentials to resume')).toBeVisible();
  await queueDialog.getByRole('button', {name: 'Re-enter credentials'}).click();

  const credentialsDialog = page.getByRole('dialog', {name: 'Re-enter queued job credentials'});
  await expect(credentialsDialog.getByText('Credentials were not stored.')).toBeVisible();
  await credentialsDialog.getByLabel('Script API key').fill('re-entered-test-key');
  const started = page.waitForRequest((request) => request.url().endsWith(`/jobs/${id}/start`));
  await credentialsDialog.getByRole('button', {name: 'Start queued job'}).click();
  await started;
  expect(startedBody).toMatchObject({
    selection: {script: {apiKey: 're-entered-test-key'}},
  });
});

test('hardware recommendations remain advisory until explicitly applied', async ({page}) => {
  await page.route('**/api/studio/hardware', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        compatibility: 'constrained',
        title: 'Lower-resource Apple Silicon starting point',
        facts: {
          platform: 'darwin',
          architecture: 'arm64',
          logicalProcessors: 8,
          memoryGiB: 8,
        },
        recommendation: {format: 'animated', imagePreset: 'turbo', scenes: 3},
        guidance: 'Start with animated diagrams.',
        tradeoff: 'Animated diagrams replace generated illustrations.',
        caveat: 'Hardware checks are heuristics.',
      }),
    }),
  );
  await page.goto('/');
  await page.getByRole('button', {name: 'Generate', exact: true}).click();
  await page.getByRole('menuitem', {name: 'Local model settings'}).click();
  const dialog = page.getByRole('dialog', {name: 'Local generation'});
  await expect(dialog.getByText('Lower-resource Apple Silicon starting point')).toBeVisible();
  await dialog.getByRole('tab', {name: 'Short settings'}).click();
  await expect(dialog.getByLabel('Video format')).toHaveValue('illustrated');
  await dialog.getByRole('tab', {name: 'Local models'}).click();
  await dialog.getByRole('button', {name: 'Apply suggestion'}).click();
  await dialog.getByRole('tab', {name: 'Short settings'}).click();
  await expect(dialog.getByLabel('Video format')).toHaveValue('animated');
  await page.keyboard.press('Escape');
});

test('quick drafts are identified and require explicit approval before upgrading', async ({page}) => {
  const id = '11111111-1111-4111-8111-111111111111';
  const localRequests: Record<string, unknown>[] = [];
  const paidRequests: string[] = [];
  const quickStatus = {
    phase: 'Complete',
    progress: 1,
    quickDraft: true,
    hasDraft: true,
    hasVideo: true,
    hasStoryboard: false,
    localMode: 'prepare',
  };
  await page.route('**/api/studio/local', async (route) => {
    localRequests.push(route.request().postDataJSON());
    await route.fulfill({status: 202, contentType: 'application/json', body: JSON.stringify({id})});
  });
  await page.route(`**/api/studio/jobs/${id}**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/draft') || path.endsWith('/storyboard')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          kind: 'local-storyboard',
          manifest: {
            title: 'Water cycle',
            scenes: [
              {
                narration: 'Water moves through its cycle.',
                diagram: {
                  heading: 'Water cycle',
                  layout: 'pipeline',
                  labels: ['Evaporation', 'Clouds', 'Rain'],
                },
              },
            ],
            settings: {
              format: 'animated',
              targetDurationSeconds: 45,
              audience: 'general',
              imagePreset: 'turbo',
              style: 'Editorial science illustration',
            },
          },
        }),
      });
    } else {
      await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(quickStatus)});
    }
  });
  page.on('request', (requestEvent) => {
    const path = new URL(requestEvent.url()).pathname;
    if (['/api/studio/paid', '/api/studio/preflight', '/api/studio/scene-visual'].includes(path))
      paidRequests.push(path);
  });

  await page.goto('/');
  await page.getByRole('button', {name: 'Generate', exact: true}).click();
  await page.getByRole('menuitem', {name: 'Local model settings'}).click();
  const localDialog = page.getByRole('dialog', {name: 'Local generation'});
  await localDialog.getByRole('tab', {name: 'Short settings'}).click();
  await localDialog.getByLabel('Quick draft').check();
  await expect(localDialog.getByLabel('Video format')).toBeDisabled();
  await localDialog.getByLabel('Topic').fill('How does water move through its cycle?');
  await localDialog.getByLabel('I will fact-check the generated narration before publishing').check();
  await expect(localDialog.getByText(/Compact 540p/)).toBeVisible();
  await localDialog.getByRole('button', {name: 'Create quick-draft storyboard to review'}).click();

  const exportDialog = page.getByRole('dialog', {name: 'Generation and export'});
  await exportDialog.getByRole('button', {name: 'Review quick-draft storyboard'}).waitFor();
  await exportDialog.getByRole('button', {name: 'Review quick-draft storyboard'}).click();
  const review = page.getByRole('dialog', {name: 'Review local storyboard'});
  await expect(review.getByText('Quick draft · animated diagrams · Compact 540p')).toBeVisible();
  await review.getByRole('button', {name: 'Upgrade approved storyboard'}).click();

  expect(localRequests).toHaveLength(2);
  expect(localRequests[0]?.quickDraft).toBe(true);
  expect(localRequests[1]?.upgradeQuickDraft).toBe(true);
  expect(localRequests[1]?.planId).toBe(id);
  expect(paidRequests).toEqual([]);
});

test('imports, edits, replaces narration, saves/reopens, and exports without paid requests', async ({
  page,
  request,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const appUrl = baseURL ?? 'http://127.0.0.1:5173';
  const paidPaths = new Set([
    '/api/studio/paid',
    '/api/studio/preflight',
    '/api/studio/voice',
    '/api/studio/scene-visual',
  ]);
  const paidRequests: string[] = [];
  let jobId: string | undefined;
  page.on('request', (requestEvent) => {
    const path = new URL(requestEvent.url()).pathname;
    if (paidPaths.has(path)) paidRequests.push(path);
  });
  for (const path of paidPaths) await page.route(`**${path}`, (route) => route.abort());

  async function cleanupJob() {
    if (!jobId) return;
    const jobUrl = `${appUrl}/api/studio/jobs/${jobId}`;
    let statusResponse = await request.get(jobUrl);
    if (!statusResponse.ok()) return;
    let status: {phase: string} = await statusResponse.json();
    if (['Preparing scenes', 'Rendering video'].includes(status.phase))
      await request.post(`${jobUrl}/cancel`, {headers: {'X-Short-Studio': '1'}});
    for (
      let attempt = 0;
      attempt < 50 && ['Preparing scenes', 'Rendering video'].includes(status.phase);
      attempt++
    ) {
      await setTimeout(100);
      statusResponse = await request.get(jobUrl);
      if (statusResponse.ok()) status = await statusResponse.json();
    }
    const deletion = await request.delete(jobUrl, {headers: {'X-Short-Studio': '1'}});
    if (!deletion.ok()) throw new Error(`Could not clean up E2E export job (${deletion.status()}).`);
  }

  try {
    await page.goto('/');
    await expect(page.getByText('Saved on this device')).toBeVisible();

    const image = await readFile(new URL('../../demo/scene-1.jpg', import.meta.url));
    const sourceVoice = silentWav(2);
    const draftFile = {
      format: 'short-studio-draft',
      version: 1,
      title: 'E2E imported project',
      aspectRatio: 'portrait',
      scenes: [
        {
          id: randomUUID(),
          name: 'Opening scene',
          narration: 'Original narration.',
          seconds: 2,
          frames: 60,
          captions: [{text: 'Original narration.', start: 0, end: 1.8}],
          media: {
            name: 'scene-1.jpg',
            kind: 'image',
            data: `data:image/jpeg;base64,${image.toString('base64')}`,
          },
          voice: {
            name: 'original-voice.wav',
            kind: 'audio',
            data: `data:audio/wav;base64,${sourceVoice.toString('base64')}`,
          },
        },
      ],
    };

    await page.getByRole('button', {name: 'Project', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Open editable draft'}).click();
    await page.locator('input[aria-label="Editable draft file"]').setInputFiles({
      name: 'e2e.short-studio.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(draftFile)),
    });
    await page
      .getByRole('dialog', {name: 'Open project'})
      .getByRole('button', {name: 'Open in editor'})
      .click();
    await expect(page.getByLabel('Project title')).toHaveValue('E2E imported project');

    await page.getByLabel('Project title').fill('E2E saved project');
    await page.getByRole('textbox', {name: 'Narration'}).fill('Edited narration survives reopening.');
    page.once('dialog', (dialog) => dialog.accept());
    await page.locator('input[aria-label="Upload replacement narration"]').setInputFiles({
      name: 'replacement-narration.wav',
      mimeType: 'audio/wav',
      buffer: silentWav(1),
    });
    await expect(page.getByText('Voice ready', {exact: true})).toBeVisible();

    await page.getByRole('button', {name: 'Project', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Save a copy'}).click();
    const savedProject = page.getByText('E2E saved project', {exact: true}).locator('xpath=../..');
    await savedProject.getByRole('button', {name: 'Open'}).click();
    await expect(page.getByLabel('Project title')).toHaveValue('E2E saved project');
    await expect(page.getByRole('textbox', {name: 'Narration'})).toHaveValue(
      'Edited narration survives reopening.',
    );
    await expect(page.getByText('Voice ready', {exact: true})).toBeVisible();

    await page.route('**/api/studio/timing-estimate', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          estimate: {medianMs: 12_000, lowMs: 9_000, highMs: 15_000, sampleCount: 3},
        }),
      }),
    );
    await page.getByRole('button', {name: 'Generate', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Local generation'}).click();
    const localDialog = page.getByRole('dialog', {name: 'Local generation'});
    await localDialog.getByRole('button', {name: 'Estimate direct-generation time'}).click();
    await expect(localDialog.getByText(/Typical 12\.0 s; observed range 9\.0-15\.0 s/)).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', {name: 'Generate', exact: true}).click();
    await page.getByRole('menuitem', {name: 'System diagnostics'}).click();
    const diagnosticsDialog = page.getByRole('dialog', {name: 'System diagnostics'});
    await expect(diagnosticsDialog.getByText('Checks are read-only.')).toBeVisible();
    await expect(diagnosticsDialog.getByText('Node.js', {exact: true})).toBeVisible();
    await expect(diagnosticsDialog.getByText('FFmpeg', {exact: true})).toBeVisible();
    await page.keyboard.press('Escape');

    const [draftDownload] = await Promise.all([
      page.waitForEvent('download'),
      (async () => {
        await page.getByRole('button', {name: 'Project', exact: true}).click();
        await page.getByRole('menuitem', {name: 'Download editable draft'}).click();
      })(),
    ]);
    const draftPath = await draftDownload.path();
    if (!draftPath) throw new Error('Editable draft download did not produce a file.');
    const savedDraft = JSON.parse(await readFile(draftPath, 'utf8'));
    expect(savedDraft.scenes[0].narration).toBe('Edited narration survives reopening.');
    expect(savedDraft.scenes[0].voice.name).toBe('replacement-narration.wav');

    const exportStarted = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/studio/export',
    );
    await page.getByRole('button', {name: 'Export MP4'}).click();
    const response = await exportStarted;
    expect(response.status()).toBe(202);
    const body: unknown = await response.json();
    if (!body || typeof body !== 'object' || !('id' in body) || typeof body.id !== 'string')
      throw new Error('Studio did not return an export job ID.');
    jobId = body.id;
    const exportDialog = page.getByRole('dialog', {name: 'Generation and export'});
    await expect(exportDialog.getByText('Complete', {exact: true})).toBeVisible({timeout: 90_000});
    await expect(exportDialog.getByText(/Measured elapsed time:/)).toBeVisible();
    await expect(exportDialog.getByText('Stage timing (2 stages)')).toBeVisible();

    const [videoDownload] = await Promise.all([
      page.waitForEvent('download'),
      exportDialog.getByRole('link', {name: 'Download MP4'}).click(),
    ]);
    const videoPath = await videoDownload.path();
    if (!videoPath) throw new Error('MP4 download did not produce a file.');
    const {stdout: dimensions} = await run('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=s=x:p=0',
      videoPath,
    ]);
    expect(dimensions.trim()).toBe('1080x1920');
    expect(paidRequests).toEqual([]);

    await page.keyboard.press('Escape');
    await page.getByRole('button', {name: 'Generate', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Generation history'}).click({timeout: 10_000});
    const historyDialog = page.getByRole('dialog', {name: 'Generation history'});
    await expect(historyDialog.getByText('Storage usage')).toBeVisible();
    await expect(historyDialog.getByText(/Final video and subtitle outputs:/)).toBeVisible();
    await historyDialog.getByText('Storage locations').click();
    await expect(historyDialog.getByText('Reusable local-generation cache')).toBeVisible();
  } catch (problem) {
    try {
      await cleanupJob();
    } catch (cleanupProblem) {
      throw new AggregateError(
        [problem, cleanupProblem],
        'The E2E journey failed and job cleanup also failed.',
      );
    }
    throw problem;
  }
  await cleanupJob();
});
