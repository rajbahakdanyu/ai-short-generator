import {access, mkdir, mkdtemp, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {demoProject} from './demo.ts';
import {errorMessage} from './errors.ts';
import {parseKokoroVoice} from './kokoro-voices.ts';
import {localSettings} from './local-settings.ts';
import {buildLocalTopic} from './local-topic.ts';
import {run, toWav} from './media.ts';
import {buildPaidShort} from './paid.ts';
import {artDirectionSchema, FPS, projectSchema} from './project.ts';
import {paidProviders} from './providers/config.ts';
import {renderShort} from './render.ts';
import {storyBeatsSchema, storyTemplateSchema} from './story-templates.ts';
import {buildStoryboard, readStoryboard} from './storyboard.ts';

const usage = `Usage
  pnpm generate --local-topic "Your topic" [--target-duration 15-180] [--story-template question|myth|case-study|process] [--story-beats "Beat one. Beat two."] [--format illustrated|animated] [--scenes 1-6] [--style "Watercolour"] [--kokoro-voice ID] [--script-model FILE] [--image-model DIR] [--image-preset turbo|standard|sdxl] [--voice-model FILE] [--voice-bank FILE] [--prepare-only]
  pnpm generate --storyboard path/to/storyboard.json [--music path/to/track.mp3] [--prepare-only]
  pnpm generate --paid-topic "Your topic" [--target-duration 15-180] [--story-template question|myth|case-study|process] [--story-beats "Beat one. Beat two."] [--art-direction "Consistent visual style"] [--music path/to/track.mp3] [--prepare-only]
  pnpm generate --paid-topic "Your topic" --plan-only
  pnpm generate --resume-paid output/your-project [--prepare-only]
  pnpm generate --demo [--music path/to/track.mp3] [--prepare-only]
  pnpm generate --render output/your-project

--kokoro-voice ID overrides the voice for local storyboard narration or paid mode with VOICE_PROVIDER=kokoro.
`;

async function main() {
  const {values} = parseArgs({
    options: {
      scenes: {type: 'string'},
      'script-model': {type: 'string'},
      'image-model': {type: 'string'},
      'voice-model': {type: 'string'},
      'voice-bank': {type: 'string'},
      'image-preset': {type: 'string'},
      format: {type: 'string'},
      style: {type: 'string'},
      'story-template': {type: 'string'},
      'story-beats': {type: 'string'},
      'art-direction': {type: 'string'},
      'target-duration': {type: 'string'},
      demo: {type: 'boolean'},
      storyboard: {type: 'string'},
      'local-topic': {type: 'string'},
      'paid-topic': {type: 'string'},
      'resume-paid': {type: 'string'},
      'plan-only': {type: 'boolean'},
      'kokoro-voice': {type: 'string'},
      'prepare-only': {type: 'boolean'},
      render: {type: 'string'},
      music: {type: 'string'},
      help: {type: 'boolean', short: 'h'},
    },
  });

  if (values.help) {
    console.log(usage);
    return;
  }
  const topic = values['paid-topic']?.trim();
  const local = values['local-topic']?.trim();
  const resume = values['resume-paid'] && resolve(values['resume-paid']);
  const planOnly = values['plan-only'] ?? false;
  const modes = [values.storyboard, values.demo, values.render, topic, local, resume].filter(Boolean);
  if (
    modes.length !== 1 ||
    (!local &&
      (values.scenes !== undefined ||
        values.style !== undefined ||
        values.format !== undefined ||
        values['script-model'] !== undefined ||
        values['image-model'] !== undefined ||
        values['voice-model'] !== undefined ||
        values['voice-bank'] !== undefined ||
        values['image-preset'] !== undefined)) ||
    (!local &&
      !topic &&
      (values['story-template'] !== undefined ||
        values['story-beats'] !== undefined ||
        values['target-duration'] !== undefined)) ||
    (values['art-direction'] !== undefined && (!topic || local || resume)) ||
    (planOnly && !topic) ||
    (values['prepare-only'] && (planOnly || values.render)) ||
    ((values.render || planOnly || resume) && values.music !== undefined)
  ) {
    throw new Error(usage);
  }
  const voice = values['kokoro-voice'] !== undefined ? parseKokoroVoice(values['kokoro-voice']) : undefined;
  if (voice && (values.render || values.demo || planOnly))
    throw new Error('--kokoro-voice requires narration generation.');
  if (values.render) {
    console.log(await renderShort(resolve(values.render)));
    return;
  }

  const source = values.storyboard ? await readStoryboard(resolve(values.storyboard)) : undefined;
  const board =
    source && voice
      ? {...source, scenes: source.scenes.map((scene) => ({...scene, kokoroVoice: voice}))}
      : source;
  const provider =
    topic || resume
      ? paidProviders(planOnly, voice ? {voice: {voice}} : undefined, false, Boolean(resume))
      : undefined;
  if (voice && provider && provider.voice?.provider !== 'kokoro') {
    throw new Error('--kokoro-voice requires VOICE_PROVIDER=kokoro in paid mode.');
  }
  if (!planOnly) {
    await run('ffprobe', ['-version']);
    await run('ffmpeg', ['-version']);
  }

  const slug = (board?.title ?? topic ?? local)
    ?.toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  const output = resolve('output');
  await mkdir(output, {recursive: true});
  const directory = resume || (await mkdtemp(join(output, `${slug || (values.demo ? 'demo' : 'short')}-`)));
  if (resume) {
    await access(join(directory, 'storyboard.json')).catch(() => {
      throw new Error('Resume requires an existing paid storyboard.');
    });
  }
  const assets = join(directory, 'assets');
  await mkdir(assets, {recursive: true});
  console.log(`Project directory ${directory}`);
  let music: 'music.wav' | undefined;
  if (resume)
    music = await access(join(assets, 'music.wav')).then(
      () => 'music.wav' as const,
      () => undefined,
    );
  if (values.music !== undefined) {
    music = 'music.wav';
    await toWav(resolve(values.music), join(assets, music));
  }
  const result = local
    ? await buildLocalTopic(local, directory, console.log, undefined, {
        voice,
        scenes: values.scenes === undefined ? undefined : Number(values.scenes),
        style: values.style,
        format: localSettings.shape.format.parse(values.format),
        scriptModel: values['script-model'],
        imageModel: values['image-model'],
        voiceModel: values['voice-model'],
        voiceBank: values['voice-bank'],
        imagePreset: localSettings.shape.imagePreset.parse(values['image-preset']),
        storyTemplate: storyTemplateSchema.parse(values['story-template']),
        storyBeats:
          values['story-beats'] === undefined ? undefined : storyBeatsSchema.parse(values['story-beats']),
        targetDurationSeconds: localSettings.shape.targetDurationSeconds.parse(values['target-duration']),
      })
    : provider
      ? await buildPaidShort(provider, topic ?? '', directory, {
          storyTemplate: storyTemplateSchema.parse(values['story-template']),
          storyBeats:
            values['story-beats'] === undefined ? undefined : storyBeatsSchema.parse(values['story-beats']),
          artDirection:
            values['art-direction'] === undefined
              ? undefined
              : artDirectionSchema.parse(values['art-direction']),
          targetDurationSeconds: localSettings.shape.targetDurationSeconds.parse(values['target-duration']),
          async report(detail) {
            console.log(detail);
          },
        })
      : board
        ? await buildStoryboard(board, directory)
        : await demoProject(assets, music);
  if (typeof result === 'string') {
    console.log(`Storyboard saved to ${result}`);
    return;
  }
  const project = projectSchema.parse({...result, ...(music && {music})});
  await writeFile(join(directory, 'project.json'), `${JSON.stringify(project, null, 2)}\n`);
  const seconds = project.scenes.reduce((sum, scene) => sum + scene.frames, 0) / FPS;
  console.log(`${project.title} · ${seconds.toFixed(1)} seconds`);
  if (values['prepare-only']) {
    console.log(`Project ready at ${join(directory, 'project.json')}`);
    return;
  }
  console.log(await renderShort(directory));
}

main().catch((error: unknown) => {
  console.error(errorMessage(error));
  process.exitCode = 1;
});
