import {type AudioMixInput, defaultMusicVolume, musicFadeInFrames, musicFadeOutFrames} from './audio-mix.ts';
import {localMedia, run} from './media.ts';
import {FPS} from './timing.ts';

export async function mixAudio(
  {scenes, music, musicVolume = defaultMusicVolume, audioMix}: AudioMixInput,
  output: string,
  signal?: AbortSignal,
) {
  const sampleRate = 48_000;
  const samplesPerFrame = sampleRate / FPS;
  const totalFrames = scenes.reduce((sum, scene) => sum + scene.frames, 0);
  const totalSamples = totalFrames * samplesPerFrame;
  const args = ['-v', 'error', '-nostdin', '-y', '-filter_complex_threads', '1'];
  const filters: string[] = [];
  let inputs = 0;
  for (const [index, scene] of scenes.entries()) {
    signal?.throwIfAborted();
    let source: string;
    if (scene.audio) {
      args.push(...localMedia, '-i', scene.audio);
      source = `[${inputs++}:a:0]aresample=${sampleRate},aformat=sample_fmts=fltp:channel_layouts=stereo,apad`;
    } else {
      source = `anullsrc=r=${sampleRate}:cl=stereo`;
    }
    filters.push(
      `${source},atrim=end_sample=${scene.frames * samplesPerFrame},asetpts=PTS-STARTPTS[scene${index}]`,
    );
  }
  filters.push(
    `${scenes.map((_, index) => `[scene${index}]`).join('')}concat=n=${scenes.length}:v=0:a=1,volume=${audioMix.narrationVolume ?? 1}[voice]`,
  );
  let combined = 'voice';
  if (music) {
    args.push(...localMedia, '-stream_loop', '-1', '-i', music);
    const fade = `max(0,min(1,min(t/${musicFadeInFrames / FPS},(${totalFrames / FPS}-t)/${musicFadeOutFrames / FPS})))`;
    filters.push(
      `[${inputs}:a:0]aresample=${sampleRate},aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=end_sample=${totalSamples},asetpts=PTS-STARTPTS,volume='${musicVolume}*${fade}':eval=frame[music]`,
    );
    if (audioMix.duckMusic !== false) {
      filters.push(
        '[voice]asplit=2[narration][sidechain]',
        '[music][sidechain]sidechaincompress=threshold=0.02:ratio=6:attack=20:release=250:detection=rms[ducked]',
        '[narration][ducked]amix=inputs=2:normalize=0[combined]',
      );
    } else {
      filters.push('[voice][music]amix=inputs=2:normalize=0[combined]');
    }
    combined = 'combined';
  }
  // Keep 2 dB of headroom without shifting the narration's timeline for lookahead.
  filters.push(
    `[${combined}]alimiter=limit=0.794328:level=0:latency=1,atrim=end_sample=${totalSamples}[mixed]`,
  );
  await run(
    'ffmpeg',
    [
      ...args,
      '-filter_complex',
      filters.join(';'),
      '-map',
      '[mixed]',
      '-ac',
      '2',
      '-ar',
      String(sampleRate),
      '-c:a',
      'pcm_s16le',
      output,
    ],
    signal,
  );
}
