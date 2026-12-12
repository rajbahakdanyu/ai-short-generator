import {randomUUID} from 'node:crypto';
import {copyFile, mkdir, mkdtemp, readFile, rm} from 'node:fs/promises';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {Plugin} from 'vite';
import {z} from 'zod';
import {writeJson} from '../src/checkpoint.ts';
import {errorMessage} from '../src/errors.ts';
import {clearGenerationCache, generationCacheDirectory} from '../src/generation-cache.ts';
import {localSettings} from '../src/local-settings.ts';
import {
  type LocalStoryboard,
  localStoryboardSchema,
  upgradeQuickDraftStoryboard,
} from '../src/local-storyboard.ts';
import {generateHookAlternatives, rewriteSelectedText} from '../src/local-topic.ts';
import {normalizeReferenceImage, toWav} from '../src/media.ts';
import {mixAudio} from '../src/mix-audio.ts';
import {narrationText, projectSchema} from '../src/project.ts';
import {applyPronunciations} from '../src/pronunciation.ts';
import {supportsImageReference} from '../src/providers/catalog.ts';
import {paidImageProvider, paidProviders, setting} from '../src/providers/config.ts';
import {generateImage} from '../src/providers/image.ts';
import {generateClip, videoModel} from '../src/providers/video.ts';
import {generateNarration} from '../src/storyboard.ts';
import {subtitleText} from '../src/subtitles.ts';
import {visualGenerationPrompt} from '../src/visual-prompt.ts';
import {collectDiagnostics} from './diagnostics.ts';
import {localHardwareSuggestion} from './hardware.ts';
import {isLocalRequest, json, mediaType, readJson, serveMedia} from './http.ts';
import {createJobRunner, type PendingJob, type RestoredJob} from './job-runner.ts';
import {
  createJob,
  deleteJob,
  idPattern,
  isResumable,
  type Job,
  jobDirectory,
  jobStatus,
  listJobs,
  listQueuedJobs,
  pathSize,
  readDraft,
  readJob,
  readLocalBoard,
  readQueueOrder,
  restartJob,
  saveJob,
  saveQueueOrder,
} from './jobs.ts';
import {
  downloadManagedModel,
  inspectManagedModels,
  modelDownloadTotal,
  removeManagedModel,
} from './model-manager.ts';
import {
  prepareLocalJob,
  providerFingerprint,
  queueExport,
  queuePaid,
  renderJob,
  runLocalJob,
} from './pipelines.ts';
import {
  audioMixRequest,
  cacheClearRequest,
  hookAlternativesRequest,
  localGenerationRequest,
  localMode,
  localPrepareRequest,
  localTimingRequest,
  modelInstallRequest,
  modelRemovalRequest,
  paidPreflightRequest,
  paidRequest,
  rewriteRequest,
  sceneVisualRequest,
  voiceRequest,
} from './requests.ts';
import {collectStorageReport} from './storage.ts';
import {estimateLocalDuration, estimateProviderDurations, localTimingProfile} from './timing.ts';
import {parseUpload, type Upload, uploadPart} from './uploads.ts';

const notFound = (res: ServerResponse) => json(res, 404, {error: 'Studio resource not found.'});

function jobRoute(path: string) {
  const match = path.match(/^\/api\/studio\/jobs\/([a-f0-9-]+)(?:\/(.+))?$/);
  return {id: match && idPattern.test(match[1]) ? match[1] : undefined, resource: match?.[2]};
}

async function resumeJob(req: IncomingMessage, id: string): Promise<PendingJob> {
  const job = await readJob(id);
  if (!job || !isResumable(job)) throw new Error('This job has no resumable project.');
  if (job.local && ['direct', 'prepare'].includes(job.local.mode) && job.draft === 'local-storyboard.json') {
    const {settings} = job.local;
    const board = await readLocalBoard(id, settings);
    job.local = {...job.local, mode: 'prepare', settings};
    await restartJob(id, job, 'Preparing scenes');
    return {
      id,
      job,
      queue: {kind: 'local', input: {action: 'prepare', request: {mode: 'prepare', planId: id, board}}},
      task: (signal) => prepareLocalJob(board, settings, job, id, signal),
    };
  }
  if (!job.paid && job.draft === 'project.json') {
    await restartJob(id, job, 'Rendering video');
    return {id, job, queue: {kind: 'render'}, task: (signal) => renderJob(job, id, signal)};
  }
  if (!job.paid) throw new Error('This job has no resumable storyboard.');
  const input = paidRequest.parse(await readJson(req));
  const {mode, video, fingerprint} = job.paid;
  const providers = paidProviders(mode === 'plan', input.selection, video, mode !== 'plan');
  if (providerFingerprint(providers, video) !== fingerprint)
    throw new Error('Select the original providers and models before resuming.');
  const videoKey = video ? (input.videoKey ?? setting('FAL_KEY')) : undefined;
  if (video && !videoKey) throw new Error('Restore the fal API key before resuming.');
  if (input.resumeLimit !== undefined && job.estimate) {
    if (input.resumeLimit < job.estimate.limit)
      throw new Error('The new limit must be at least the original limit.');
    job.estimate.limit = input.resumeLimit;
  }
  await restartJob(id, job, 'Preparing scenes');
  const queueInput = paidQueueInput({...input, mode, video, board: undefined}, providers);
  return {
    id,
    job,
    queue: {kind: 'paid', input: queueInput},
    task: (signal) => queuePaid({mode}, providers, job, id, {signal, videoKey}),
  };
}

function paidQueueInput(
  input: z.infer<typeof paidRequest>,
  providers: ReturnType<typeof paidProviders>,
): z.infer<typeof paidRequest> {
  const pick = (
    original: unknown,
    config:
      | {provider: string; model: string; endpoint: string}
      | {provider: 'kokoro'; voice: string}
      | undefined,
  ) => {
    if (!config) return undefined;
    const originalObject = typeof original === 'object' && original !== null ? original : {};
    if (!('endpoint' in config))
      return {
        ...originalObject,
        provider: 'kokoro',
        apiKey: undefined,
        baseUrl: undefined,
        model: undefined,
        voice: config.voice,
      };
    return {
      ...originalObject,
      provider: config.provider,
      model: config.model,
      baseUrl: config.endpoint,
      apiKey: undefined,
    };
  };
  const {videoKey: _videoKey, ...safe} = input;
  return paidRequest.parse({
    ...safe,
    selection: {
      script: pick(input.selection?.script, providers.script),
      image: pick(input.selection?.image, providers.image),
      voice: pick(input.selection?.voice, providers.voice),
    },
  });
}

async function prepareLocal({
  planId: id,
  board: approved,
  upgradeQuickDraft,
}: z.infer<typeof localPrepareRequest>): Promise<PendingJob> {
  const job = await readJob(id);
  if (!job) throw new Error('This local storyboard no longer exists.');
  if (
    upgradeQuickDraft &&
    (!job.local?.quickDraft || job.phase !== 'Complete' || !job.file || job.draft !== 'project.json')
  )
    throw new Error('Only a completed quick-draft project with a rendered video can be upgraded.');
  if (
    !['Complete', 'Failed', 'Cancelled'].includes(job.phase) ||
    !job.local ||
    !['plan', 'prepare'].includes(job.local.mode) ||
    (!upgradeQuickDraft && job.draft !== 'local-storyboard.json')
  )
    throw new Error('Review a completed local storyboard before preparing scenes.');
  const previousSettings = localSettings.parse(job.local.settings);
  const reviewedBoard = localStoryboardSchema(previousSettings).parse(approved) as LocalStoryboard;
  const settings = upgradeQuickDraft
    ? localSettings.parse({...previousSettings, format: 'illustrated'})
    : previousSettings;
  const board = localStoryboardSchema(settings).parse(
    upgradeQuickDraft ? upgradeQuickDraftStoryboard(reviewedBoard, previousSettings.style) : reviewedBoard,
  ) as LocalStoryboard;
  job.local = {
    ...job.local,
    mode: 'prepare',
    settings,
    forceRegenerate: upgradeQuickDraft ? false : job.local.forceRegenerate,
    upgradingDraft: upgradeQuickDraft || job.local.upgradingDraft,
  };
  job.draft = 'local-storyboard.json';
  job.progress = 0;
  job.detail = upgradeQuickDraft ? 'Upgrading approved quick-draft scenes' : 'Preparing approved storyboard';
  await writeJson(join(jobDirectory(id), 'local-storyboard.json'), {...board, settings});
  await restartJob(id, job, 'Preparing scenes');
  return {
    id,
    job,
    queue: {
      kind: 'local',
      input: {action: 'prepare', request: {mode: 'prepare', planId: id, board, upgradeQuickDraft}},
    },
    task: (signal: AbortSignal) => prepareLocalJob(board, settings, job, id, signal),
  };
}

async function startLocal(req: IncomingMessage): Promise<PendingJob> {
  const decoded = await readJson(req);
  if (localMode.parse(decoded).mode === 'prepare') return prepareLocal(localPrepareRequest.parse(decoded));
  const request = localGenerationRequest.parse(decoded);
  const {topic, sourceMaterial, mode, forceRegenerate, quickDraft, ...inputSettings} = request;
  const settings = localSettings.parse({
    ...inputSettings,
    ...(quickDraft ? {format: 'animated'} : {}),
  });
  const id = randomUUID();
  const job = await createJob(id);
  job.local = {mode, settings, forceRegenerate, quickDraft};
  job.timingProfile = localTimingProfile(settings, mode, forceRegenerate);
  await saveJob(id, job);
  return {
    id,
    job,
    queue: {kind: 'local', input: {action: 'generate', request}},
    task: (signal) => runLocalJob(topic, mode, settings, job, id, signal, forceRegenerate, sourceMaterial),
  };
}

async function startPaid(req: IncomingMessage): Promise<PendingJob> {
  const form = req.headers['content-type']?.startsWith('multipart/form-data;')
    ? await parseUpload(req)
    : undefined;
  try {
    const input = paidRequest.parse(
      form ? JSON.parse(String(form.fields.get('request'))) : await readJson(req),
    );
    const track = form?.files.has('music') ? uploadPart(form, 'music') : undefined;
    if (track && input.mode === 'plan') throw new Error('A storyboard-only run cannot include a soundtrack.');
    if (input.mode === 'plan' ? !input.topic : !input.board)
      throw new Error('Review a storyboard before preparing paid scenes.');
    const providers = paidProviders(
      input.mode === 'plan',
      input.selection,
      input.video,
      input.mode !== 'plan',
    );
    const videoKey =
      input.video && input.mode !== 'plan' ? (input.videoKey ?? setting('FAL_KEY')) : undefined;
    if (input.video && !videoKey) throw new Error('Enter a fal API key or set FAL_KEY.');
    if (input.estimate) {
      const {script, visual, voice, limit} = input.estimate;
      const estimate =
        input.mode === 'plan'
          ? script
          : (visual + (providers.voice?.provider === 'kokoro' ? 0 : voice)) *
            (input.board?.scenes.length ?? 0);
      if (estimate > limit + 1e-8) throw new Error('Estimated provider charges exceed your limit.');
    }
    const id = randomUUID();
    const job = await createJob(id, {
      mode: input.mode,
      video: input.video,
      fingerprint: providerFingerprint(providers, input.video),
    });
    job.estimate = input.estimate;
    job.usage = {script: 0, visual: 0, voice: 0};
    await saveJob(id, job);
    if (track) await copyFile(track, join(jobDirectory(id), 'soundtrack.source'));
    const queuedInput = paidQueueInput(input, providers);
    if (input.board) {
      await writeJson(join(jobDirectory(id), 'storyboard.json'), input.board);
      job.draft = 'storyboard.json';
      await saveJob(id, job);
    }
    await form?.cleanup();
    return {
      id,
      job,
      queue: {kind: 'paid', input: queuedInput},
      task: (signal) => queuePaid(input, providers, job, id, {signal, videoKey}),
    };
  } catch (error) {
    await form?.cleanup();
    throw error;
  }
}

async function startExport(req: IncomingMessage): Promise<PendingJob> {
  const form = await parseUpload(req);
  try {
    const id = randomUUID();
    const job = await createJob(id);
    const inputDirectory = join(jobDirectory(id), 'queue-input');
    await mkdir(inputDirectory, {recursive: true});
    const files: {key: string; name: string}[] = [];
    for (const [index, [key, path]] of [...form.files].entries()) {
      const name = `${index}.upload`;
      await copyFile(path, join(inputDirectory, name));
      files.push({key, name});
    }
    const fields = Object.fromEntries(form.fields);
    await form.cleanup();
    const queuedForm: Upload = {
      directory: inputDirectory,
      fields: new Map(Object.entries(fields)),
      files: new Map(files.map(({key, name}) => [key, join(inputDirectory, name)])),
      cleanup: async () => {},
    };
    return {
      id,
      job,
      queue: {kind: 'export', fields, files},
      task: (signal) =>
        queueExport(queuedForm, job, id, signal).finally(() =>
          rm(inputDirectory, {recursive: true, force: true}),
        ),
    };
  } catch (error) {
    await form.cleanup();
    throw error;
  }
}

async function previewVoice(req: IncomingMessage, res: ServerResponse) {
  const {narration, kokoroVoice, pronunciations} = voiceRequest.parse(await readJson(req));
  const spoken = narrationText.parse(applyPronunciations(narration, pronunciations));
  const directory = await mkdtemp(join(tmpdir(), 'short-studio-'));
  try {
    await generateNarration([{index: 1, narration: spoken, kokoroVoice}], directory, directory);
    const audio = await readFile(join(directory, 'scene-1.wav'));
    res.writeHead(200, {'Content-Type': 'audio/wav', 'Cache-Control': 'no-store'});
    res.end(audio);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
}

function preflightStage(
  stage: 'script' | 'visual' | 'voice',
  capability: string,
  provider: string,
  model: string | undefined,
  endpoint: string,
  operations: number,
) {
  const {hostname} = new URL(endpoint);
  const destination = ['localhost', '127.0.0.1', '[::1]'].includes(hostname) ? 'local' : 'remote';
  return {stage, capability, provider, model, endpointHost: hostname, destination, operations};
}

async function paidPreflight(req: IncomingMessage, res: ServerResponse) {
  const input = paidPreflightRequest.parse(await readJson(req));
  const providers = paidProviders(input.mode === 'plan', input.selection, input.video, input.mode !== 'plan');
  const stages = [];
  if (providers.script)
    stages.push(
      preflightStage(
        'script',
        'Storyboard writing',
        providers.script.provider,
        providers.script.model,
        providers.script.endpoint,
        1,
      ),
    );
  if (providers.image)
    stages.push(
      preflightStage(
        'visual',
        'Scene image generation',
        providers.image.provider,
        providers.image.model,
        providers.image.endpoint,
        input.sceneCount,
      ),
    );
  if (input.video) {
    if (!(input.videoKey ?? setting('FAL_KEY'))) throw new Error('Enter a fal API key or set FAL_KEY.');
    stages.push(
      preflightStage(
        'visual',
        'Scene video generation',
        'fal',
        videoModel,
        'https://fal.run',
        input.sceneCount,
      ),
    );
  }
  if (providers.voice) {
    if (providers.voice.provider === 'kokoro') {
      stages.push(
        preflightStage(
          'voice',
          'Local narration synthesis',
          'kokoro',
          providers.voice.voice,
          'http://localhost',
          input.sceneCount,
        ),
      );
    } else {
      stages.push(
        preflightStage(
          'voice',
          'Narration synthesis',
          providers.voice.provider,
          providers.voice.model,
          providers.voice.endpoint,
          input.sceneCount,
        ),
      );
    }
  }
  const timing = await estimateProviderDurations(stages);
  json(res, 200, {
    stages: stages.map((stage, index) => ({...stage, timeEstimate: timing.estimates[index]})),
    timingWarning: timing.warning,
    reuse:
      input.mode === 'plan'
        ? 'This run creates a storyboard only; media generation happens after review.'
        : 'A new run regenerates scene media; resuming this job reuses completed scenes and downloaded assets.',
  });
}

const maxReferenceImageBytes = 10 * 1024 * 1024;

async function readSceneVisualRequest(req: IncomingMessage) {
  const contentType = req.headers['content-type'] ?? '';
  if (!contentType.startsWith('multipart/form-data;'))
    return {
      input: sceneVisualRequest.parse(await readJson(req)),
      referencePath: undefined,
      upload: undefined,
    };
  const upload = await parseUpload(req, {
    maxUploadBytes: maxReferenceImageBytes + 512_000,
    maxFileBytes: maxReferenceImageBytes,
    maxFiles: 1,
    maxFields: 1,
    maxParts: 2,
  });
  try {
    const request = upload.fields.get('request');
    const referencePath = upload.files.get('referenceImage');
    if (!request || upload.fields.size !== 1 || upload.files.size > 1)
      throw new Error('Scene visual upload must contain a request and at most one reference image.');
    if ([...upload.files.keys()].some((key) => key !== 'referenceImage'))
      throw new Error('Unexpected file in scene visual upload.');
    return {input: sceneVisualRequest.parse(JSON.parse(request)), referencePath, upload};
  } catch (error) {
    await upload.cleanup();
    throw error;
  }
}

function referenceImageMimeType(image: Buffer) {
  if (image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (image.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return 'image/jpeg';
  if (image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP')
    return 'image/webp';
  throw new Error('Reference image must be a PNG, JPEG, or WebP file.');
}

function generatedImageMimeType(image: Buffer) {
  if (image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (image.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return 'image/jpeg';
  if (image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP')
    return 'image/webp';
  throw new Error('The image provider returned an unsupported image format.');
}

async function regenerateSceneVisual(req: IncomingMessage, res: ServerResponse) {
  let upload: Upload | undefined;
  let directory: string | undefined;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  res.once('close', cancel);
  try {
    const visual = await readSceneVisualRequest(req);
    upload = visual.upload;
    const {kind, candidateCount, prompt, sharedArtDirection, artDirectionOverride, selection, videoKey} =
      visual.input;
    const visualPrompt = visualGenerationPrompt({
      imagePrompt: prompt,
      sharedArtDirection,
      artDirectionOverride,
    });
    directory = await mkdtemp(join(tmpdir(), 'short-studio-visual-'));
    if (kind === 'image') {
      const config = paidImageProvider(selection);
      let reference: {data: Buffer; mimeType: string} | undefined;
      if (visual.referencePath) {
        if (!supportsImageReference(config.provider, config.model))
          throw new Error('Reference images require a Google Gemini image-generation model.');
        referenceImageMimeType(await readFile(visual.referencePath));
        const normalized = join(directory, 'reference.jpg');
        await normalizeReferenceImage(visual.referencePath, normalized, controller.signal);
        reference = {data: await readFile(normalized), mimeType: 'image/jpeg'};
      }
      const candidates: {mimeType: string; data: string}[] = [];
      let warning: string | undefined;
      for (let index = 0; index < candidateCount; index++) {
        try {
          const image = await generateImage({...config, signal: controller.signal}, visualPrompt, reference);
          const mimeType = generatedImageMimeType(image);
          controller.signal.throwIfAborted();
          if (candidateCount === 1) {
            res.writeHead(200, {'Content-Type': mimeType, 'Cache-Control': 'no-store'});
            res.end(image);
            return;
          }
          candidates.push({mimeType, data: image.toString('base64')});
        } catch (problem) {
          if (controller.signal.aborted || candidates.length === 0) throw problem;
          warning = `Generated ${candidates.length} of ${candidateCount} candidates. ${errorMessage(problem)}`;
          break;
        }
      }
      controller.signal.throwIfAborted();
      json(res, 200, {candidates, warning});
      return;
    }
    if (visual.referencePath) throw new Error('Reference images are only supported for image generation.');
    const key = videoKey ?? setting('FAL_KEY');
    if (!key) throw new Error('Enter a fal API key to regenerate this clip.');
    const clip = await generateClip(key, visualPrompt, join(directory, 'request'), {
      signal: controller.signal,
    });
    controller.signal.throwIfAborted();
    res.writeHead(200, {'Content-Type': 'video/mp4', 'Cache-Control': 'no-store'});
    res.end(clip);
  } finally {
    res.off('close', cancel);
    await upload?.cleanup();
    if (directory) await rm(directory, {recursive: true, force: true});
  }
}

async function rewriteSelection(req: IncomingMessage, res: ServerResponse) {
  const {selectedText, instruction, scriptModel} = rewriteRequest.parse(await readJson(req));
  const controller = new AbortController();
  const cancel = () => controller.abort();
  req.once('aborted', cancel);
  res.once('close', cancel);
  if (req.aborted || res.destroyed) controller.abort();
  try {
    const rewrite = await rewriteSelectedText(selectedText, instruction, scriptModel, controller.signal);
    controller.signal.throwIfAborted();
    json(res, 200, {rewrite});
  } finally {
    req.off('aborted', cancel);
    res.off('close', cancel);
  }
}

async function hookAlternatives(req: IncomingMessage, res: ServerResponse) {
  const {narrations, scriptModel} = hookAlternativesRequest.parse(await readJson(req));
  const controller = new AbortController();
  const cancel = () => controller.abort();
  req.once('aborted', cancel);
  res.once('close', cancel);
  if (req.aborted || res.destroyed) controller.abort();
  try {
    const hooks = await generateHookAlternatives(narrations, scriptModel, controller.signal);
    controller.signal.throwIfAborted();
    json(res, 200, {hooks});
  } finally {
    req.off('aborted', cancel);
    res.off('close', cancel);
  }
}

async function previewAudioMix(req: IncomingMessage, res: ServerResponse) {
  const form = await parseUpload(req);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  res.once('close', cancel);
  try {
    if (res.destroyed) controller.abort();
    const input = audioMixRequest.parse(JSON.parse(String(form.fields.get('request'))));
    const scenes = [];
    for (const [index, scene] of input.scenes.entries()) {
      controller.signal.throwIfAborted();
      let audio: string | undefined;
      if (form.files.has(`voice-${index}`)) {
        audio = join(form.directory, `voice-${index}.wav`);
        await toWav(uploadPart(form, `voice-${index}`), audio, 120, controller.signal);
      }
      scenes.push({...scene, audio});
    }
    let music: string | undefined;
    if (form.files.has('music')) {
      music = join(form.directory, 'music.wav');
      await toWav(uploadPart(form, 'music'), music, 600, controller.signal);
    }
    const output = join(form.directory, 'mix.wav');
    await mixAudio({...input, scenes, music}, output, controller.signal);
    const audio = await readFile(output);
    controller.signal.throwIfAborted();
    res.writeHead(200, {'Content-Type': 'audio/wav', 'Cache-Control': 'no-store'});
    res.end(audio);
  } finally {
    res.off('close', cancel);
    await form.cleanup();
  }
}

async function sendJobResource(
  req: IncomingMessage,
  res: ServerResponse,
  id: string,
  job: Job,
  resource: string | undefined,
) {
  if (!resource) return json(res, 200, jobStatus(job));
  if (resource === 'video' && job.phase === 'Complete' && job.file)
    return serveMedia(req, res, job.file, 'video/mp4');
  if (resource === 'storyboard' && job.local?.quickDraft)
    return json(res, 200, {
      kind: 'local-storyboard',
      manifest: {
        ...(await readLocalBoard(id, job.local.settings)),
        settings: job.local.settings,
      },
    });
  if (!job.draft) return notFound(res);
  if (resource === 'draft') return json(res, 200, await readDraft(id, job.draft, job.local));
  if (job.draft === 'project.json' && (resource === 'captions.srt' || resource === 'captions.vtt')) {
    const {manifest} = await readDraft(id, job.draft, job.local);
    const project = projectSchema.parse(manifest);
    const format = resource === 'captions.srt' ? 'srt' : 'vtt';
    const text = subtitleText(project.scenes, format);
    res.writeHead(200, {
      'Content-Type': `${format === 'srt' ? 'application/x-subrip' : 'text/vtt'}; charset=utf-8`,
      'Content-Disposition': `${format === 'srt' ? 'attachment' : 'inline'}; filename="short.${format}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.end(text);
  }
  const asset = resource.match(/^assets\/((?:scene-\d+\.(?:jpg|mp4|wav))|music\.wav)$/);
  if (!asset) return notFound(res);
  return serveMedia(req, res, join(jobDirectory(id), 'assets', asset[1]), mediaType(asset[1]));
}

export function studioApi(): Plugin {
  const runner = createJobRunner(saveJob, saveQueueOrder);
  const busy = (res: ServerResponse) => json(res, 409, {error: 'Another generation is running.'});
  type ModelDownloadRecord = {
    status: 'downloading' | 'complete' | 'failed' | 'cancelled';
    totalBytes: number;
    transferredBytes: number;
    error?: string;
  };
  const modelDownloads = new Map<string, ModelDownloadRecord>();
  const modelDownloadControllers = new Map<string, AbortController>();
  const modelBusy = (res: ServerResponse) => json(res, 409, {error: 'Another Studio task is running.'});
  const restoredLocalRequest = z.discriminatedUnion('action', [
    z.object({action: z.literal('generate'), request: localGenerationRequest}),
    z.object({action: z.literal('prepare'), request: localPrepareRequest}),
  ]);
  const restoredExportRequest = z.object({
    fields: z.record(z.string(), z.string()),
    files: z.array(
      z.object({
        key: z.string().regex(/^(?:visual|voice)-\d+$|^(?:music|brand-logo)$/),
        name: z.string().regex(/^\d+\.upload$/),
      }),
    ),
  });

  async function restoreTask(id: string, job: Job): Promise<RestoredJob> {
    const queue = job.queue;
    if (!queue) throw new Error(`Queued job ${id} is missing its saved request.`);
    if (queue.kind === 'paid') return {id, job};
    if (queue.kind === 'render') return {id, job, task: (signal) => renderJob(job, id, signal)};
    if (queue.kind === 'local') {
      const restored = restoredLocalRequest.parse(queue.input);
      if (restored.action === 'generate') {
        const {topic, sourceMaterial, mode, forceRegenerate, quickDraft, ...inputSettings} = restored.request;
        const settings = localSettings.parse({...inputSettings, ...(quickDraft ? {format: 'animated'} : {})});
        return {
          id,
          job,
          task: (signal) =>
            runLocalJob(topic, mode, settings, job, id, signal, forceRegenerate, sourceMaterial),
        };
      }
      const request = restored.request;
      const settings = localSettings.parse(job.local?.settings);
      const board = localStoryboardSchema(settings).parse(request.board) as LocalStoryboard;
      return {
        id,
        job,
        task: (signal) => prepareLocalJob(board, settings, job, id, signal),
      };
    }
    const restored = restoredExportRequest.parse(queue);
    const directory = join(jobDirectory(id), 'queue-input');
    const form: Upload = {
      directory,
      fields: new Map(Object.entries(restored.fields)),
      files: new Map(restored.files.map(({key, name}) => [key, join(directory, name)])),
      cleanup: async () => {},
    };
    return {
      id,
      job,
      task: (signal) =>
        queueExport(form, job, id, signal).finally(() => rm(directory, {recursive: true, force: true})),
    };
  }

  let queueRestoration: Promise<void> | undefined;
  function ensureQueueRestored() {
    queueRestoration ??= (async () => {
      const savedOrder = await readQueueOrder();
      const onDisk = await listQueuedJobs();
      const byId = new Map(onDisk.map(({id, job}) => [id, job]));
      const orderedIds = [
        ...savedOrder.filter((id) => byId.has(id)),
        ...onDisk.map(({id}) => id).filter((id) => !savedOrder.includes(id)),
      ];
      const entries: RestoredJob[] = [];
      for (const id of orderedIds) {
        const job = byId.get(id);
        if (job) entries.push(await restoreTask(id, job));
      }
      await runner.restore(entries);
    })();
    return queueRestoration;
  }

  async function launch(res: ServerResponse, prepare: () => Promise<PendingJob>) {
    await ensureQueueRestored();
    const pending = await prepare();
    json(res, 202, {id: await runner.enqueue(pending)});
  }

  async function startQueuedPaid(req: IncomingMessage, id: string) {
    const queued = runner.queuedJobs().find((entry) => entry.id === id);
    if (!queued?.requiresCredentials) throw new Error('This queued job is not waiting for credentials.');
    const job = runner.queuedJob(id);
    if (job?.queue?.kind !== 'paid' || !job.paid)
      throw new Error('This paid queue item is no longer available.');
    const credentials = z
      .object({
        selection: paidRequest.shape.selection,
        videoKey: paidRequest.shape.videoKey,
      })
      .parse(await readJson(req));
    const savedInput = paidRequest.parse(job.queue.input);
    const input = paidRequest.parse({
      ...savedInput,
      selection: credentials.selection,
      videoKey: credentials.videoKey,
    });
    const selection = input.selection;
    if (
      (input.mode === 'plan' && !selection?.script?.apiKey) ||
      (input.mode !== 'plan' &&
        ((!input.video && !selection?.image?.apiKey) ||
          (selection?.voice?.provider !== 'kokoro' && !selection?.voice?.apiKey))) ||
      (input.video && !input.videoKey)
    )
      throw new Error('Re-enter the API key for every remote provider used by this queued job.');
    const providers = paidProviders(
      input.mode === 'plan',
      input.selection,
      input.video,
      input.mode !== 'plan',
    );
    if (providerFingerprint(providers, input.video) !== job.paid.fingerprint)
      throw new Error('The saved provider or model settings changed. Restore the original settings.');
    const videoKey = input.video ? input.videoKey : undefined;
    if (!(await runner.attach(id, (signal) => queuePaid(input, providers, job, id, {signal, videoKey}))))
      throw new Error('This queued job is no longer waiting for credentials.');
    return id;
  }

  async function preview(
    req: IncomingMessage,
    res: ServerResponse,
    prepare: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  ) {
    await ensureQueueRestored();
    if (!runner.claim()) return busy(res);
    try {
      await prepare(req, res);
    } finally {
      runner.release();
    }
  }

  async function removeJob(res: ServerResponse, id: string) {
    if (runner.activeId === id) return json(res, 409, {error: 'Stop the generation before deleting it.'});
    if (runner.queuedJobs().some((entry) => entry.id === id))
      return json(res, 409, {error: 'Cancel the queued job before deleting it.'});
    if (!(await readJob(id))) return json(res, 404, {error: 'Job not found.'});
    await deleteJob(id);
    json(res, 200, {});
  }

  function modelIdFromPath(path: string, suffix?: string) {
    const pattern = suffix
      ? new RegExp(`^/api/studio/models/([a-z0-9-]+)/${suffix}$`)
      : /^\/api\/studio\/models\/([a-z0-9-]+)$/;
    return path.match(pattern)?.[1];
  }

  async function startModelDownload(res: ServerResponse, id: string, licenseAccepted: boolean) {
    const totalBytes = modelDownloadTotal(id);
    await ensureQueueRestored();
    if (!runner.claim()) return modelBusy(res);
    const controller = new AbortController();
    const state: ModelDownloadRecord = {status: 'downloading', totalBytes, transferredBytes: 0};
    modelDownloads.set(id, state);
    modelDownloadControllers.set(id, controller);
    void downloadManagedModel(id, licenseAccepted, controller.signal, (bytes) => {
      state.transferredBytes += bytes;
    })
      .then(() => {
        state.status = 'complete';
      })
      .catch((error: unknown) => {
        state.status = controller.signal.aborted ? 'cancelled' : 'failed';
        state.error = controller.signal.aborted ? 'Model download cancelled.' : errorMessage(error);
      })
      .finally(() => {
        modelDownloadControllers.delete(id);
        runner.release();
      });
    return json(res, 202, {id});
  }

  async function route(req: IncomingMessage, res: ServerResponse, path: string) {
    const {id, resource} = jobRoute(path);
    if (req.method === 'GET') {
      if (path === '/api/studio/hardware') return json(res, 200, localHardwareSuggestion());
      if (path === '/api/studio/models/downloads') return json(res, 200, Object.fromEntries(modelDownloads));
      if (path === '/api/studio/jobs') return json(res, 200, await listJobs(runner.activeId));
      if (path !== '/api/studio/queue' && !id) return notFound(res);
      await ensureQueueRestored();
      if (path === '/api/studio/queue') return json(res, 200, runner.queuedJobs());
      const job = id && (runner.activeJob(id) ?? (await readJob(id)));
      if (id && resource === 'queue' && job) return json(res, 200, job.queue);
      if (id && !resource && job) {
        const queued = runner.queuedJobs().find((entry) => entry.id === id);
        return json(res, 200, {
          ...jobStatus(job),
          queuePosition: queued ? queued.position + 1 : undefined,
          requiresCredentials: queued?.requiresCredentials ?? false,
        });
      }
      return id && job ? sendJobResource(req, res, id, job, resource) : notFound(res);
    }
    if (req.method !== 'POST' && req.method !== 'DELETE') return notFound(res);
    if (req.headers['x-short-studio'] !== '1')
      return json(res, 403, {error: 'Studio request header missing.'});
    if (req.method === 'POST' && path === '/api/studio/diagnostics')
      return json(res, 200, await collectDiagnostics(await readJson(req)));
    if (req.method === 'POST' && path === '/api/studio/models')
      return json(res, 200, {
        models: await inspectManagedModels(await readJson(req)),
        downloads: Object.fromEntries(modelDownloads),
      });
    const modelInstallId = req.method === 'POST' && modelIdFromPath(path, 'install');
    if (modelInstallId) {
      const {licenseAccepted} = modelInstallRequest.parse(await readJson(req));
      return startModelDownload(res, modelInstallId, licenseAccepted);
    }
    const modelCancelId = req.method === 'POST' && modelIdFromPath(path, 'cancel');
    if (modelCancelId) {
      modelDownloadTotal(modelCancelId);
      const controller = modelDownloadControllers.get(modelCancelId);
      if (!controller) return json(res, 409, {error: 'This model has no active download.'});
      controller.abort();
      return json(res, 202, {});
    }
    if (req.method === 'DELETE') {
      const modelId = modelIdFromPath(path);
      if (modelId) {
        modelDownloadTotal(modelId);
        await ensureQueueRestored();
        if (!runner.claim()) return modelBusy(res);
        try {
          const input = modelRemovalRequest.parse(await readJson(req));
          return json(res, 200, await removeManagedModel(modelId, input.settings, input.confirmUsage));
        } finally {
          runner.release();
        }
      }
    }
    if (req.method === 'POST' && path === '/api/studio/storage')
      return json(res, 200, await collectStorageReport(await readJson(req), runner.activeId));
    if (req.method === 'POST' && path === '/api/studio/timing-estimate') {
      const input = localTimingRequest.parse(await readJson(req));
      const profile = localTimingProfile(input.settings, input.mode, input.forceRegenerate);
      return json(res, 200, await estimateLocalDuration(profile));
    }
    if (req.method === 'POST' && path === '/api/studio/cache/clear') {
      await ensureQueueRestored();
      if (!runner.claim()) return busy(res);
      try {
        const {expectedBytes} = cacheClearRequest.parse(await readJson(req));
        if ((await pathSize(generationCacheDirectory())) !== expectedBytes)
          return json(res, 409, {
            error:
              'Reusable generation cache changed since preview. Refresh Generation history and review the cleanup target.',
          });
        await clearGenerationCache();
        return json(res, 200, {});
      } finally {
        runner.release();
      }
    }
    if (req.method === 'DELETE') {
      await ensureQueueRestored();
      return id && !resource ? removeJob(res, id) : json(res, 404, {error: 'Job not found.'});
    }
    if (id && resource === 'cancel') {
      await ensureQueueRestored();
      if (runner.cancel(id)) return json(res, 202, {});
      if (await runner.cancelQueued(id)) {
        await rm(join(jobDirectory(id), 'queue-input'), {recursive: true, force: true});
        return json(res, 202, {});
      }
      if (!(await readJob(id))) return notFound(res);
      return json(res, 409, {error: 'This job is no longer running or queued.'});
    }
    if (req.method === 'POST' && path === '/api/studio/queue/reorder') {
      await ensureQueueRestored();
      const {id: jobId, position} = z
        .object({id: z.string().regex(idPattern), position: z.number().int().nonnegative()})
        .parse(await readJson(req));
      if (!(await runner.reorder(jobId, position)))
        return json(res, 409, {error: 'That queue position is no longer available.'});
      return json(res, 200, {});
    }
    if (req.method === 'POST' && id && resource === 'start') {
      await ensureQueueRestored();
      return json(res, 202, {id: await startQueuedPaid(req, id)});
    }
    if (id && resource === 'resume') return launch(res, () => resumeJob(req, id));
    if (path === '/api/studio/voice') return preview(req, res, previewVoice);
    if (path === '/api/studio/audio-mix') return preview(req, res, previewAudioMix);
    if (path === '/api/studio/rewrite') return preview(req, res, rewriteSelection);
    if (path === '/api/studio/hooks') return preview(req, res, hookAlternatives);
    if (path === '/api/studio/preflight') return paidPreflight(req, res);
    if (path === '/api/studio/scene-visual') return preview(req, res, regenerateSceneVisual);
    if (path === '/api/studio/local') return launch(res, () => startLocal(req));
    if (path === '/api/studio/paid') return launch(res, () => startPaid(req));
    if (path === '/api/studio/export') return launch(res, () => startExport(req));
    return notFound(res);
  }

  const handle = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = req.url?.split('?')[0] ?? '';
    if (!path.startsWith('/api/studio/')) return next();
    if (!isLocalRequest(req)) return json(res, 403, {error: 'Open Short Studio using its local address.'});
    try {
      await route(req, res, path);
    } catch (error) {
      if (!res.headersSent) return json(res, 400, {error: errorMessage(error)});
      res.end();
    }
  };

  return {
    name: 'short-studio-api',
    configureServer(server) {
      server.middlewares.use(handle);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle);
    },
  };
}
