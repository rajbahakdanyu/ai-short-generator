import {ActionIcon, Alert, Button, Group, SegmentedControl, Text} from '@mantine/core';
import {Player, type PlayerRef} from '@remotion/player';
import {Captions, Film} from 'lucide-react';
import {memo, type RefObject, useEffect, useRef, useState} from 'react';
import type {AudioMix} from '../../src/audio-mix.ts';
import type {CaptionStyle} from '../../src/caption-style.ts';
import type {PlaybackBranding} from '../../src/composition.tsx';
import {
  type AspectRatio,
  compositionDimensions,
  defaultAspectRatio,
  sceneTimeline,
} from '../../src/scene-layout.ts';
import {FPS} from '../../src/timing.ts';
import {assetUrl} from '../assets.ts';
import {useAudioMix} from '../audio-mix-state.ts';
import {type Asset, captionsFor, type DraftBranding, type DraftScene, framesFor} from '../model.ts';
import {
  PreviewComposition,
  type PreviewCompositionProps,
  SafeAreaSettings,
  suggestedSafeArea,
} from './safe-area-guides.tsx';

export function useAsset(asset?: Asset) {
  const source = asset?.source;
  const [object, setObject] = useState<{source: Blob; url: string}>();
  useEffect(() => {
    if (!(source instanceof Blob)) return;
    const url = URL.createObjectURL(source);
    setObject({source, url});
    return () => URL.revokeObjectURL(url);
  }, [source]);
  if (typeof source === 'string') return assetUrl(source);
  return object?.source === source ? object?.url : undefined;
}

export const Thumbnail = memo(function Thumbnail({media}: {media?: Asset}) {
  const src = useAsset(media);
  return (
    <div className="thumbnail">
      {src && media?.kind === 'image' && <img src={src} alt="" />}
      {src && media?.kind === 'video' && <video src={src} muted playsInline preload="metadata" aria-hidden />}
      {!src && <Film size={17} />}
    </div>
  );
});

export function Preview({
  scenes,
  selectedIndex,
  music,
  musicVolume,
  showCaptions,
  captionStyle,
  branding,
  title,
  aspectRatio = defaultAspectRatio,
  audioMix,
  generationBusy,
  onMixing,
  player,
}: {
  scenes: DraftScene[];
  selectedIndex: number;
  music?: Asset;
  musicVolume?: number;
  showCaptions?: boolean;
  captionStyle?: CaptionStyle;
  branding?: DraftBranding;
  title: string;
  aspectRatio?: AspectRatio;
  audioMix?: AudioMix;
  generationBusy: boolean;
  onMixing: (busy: boolean) => void;
  player: RefObject<PlayerRef | null>;
}) {
  const [scope, setScope] = useState<'full' | 'scene'>('full');
  const [captions, setCaptions] = useState(true);
  const [guides, setGuides] = useState(false);
  const [safeArea, setSafeArea] = useState(suggestedSafeArea);
  const [urls, setUrls] = useState<Map<Blob, string>>(new Map());
  const [stageBounds, setStageBounds] = useState<{width: number; height: number}>();
  const stage = useRef<HTMLDivElement>(null);
  const objectUrls = useRef<Map<Blob, string>>(new Map());
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setStageBounds({width: entry.contentRect.width, height: entry.contentRect.height});
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(
    () => () => {
      for (const url of objectUrls.current.values()) URL.revokeObjectURL(url);
      objectUrls.current.clear();
    },
    [],
  );
  useEffect(() => {
    const sources = new Set(
      [
        ...scenes.flatMap((scene) => [scene.media?.source, scene.voice?.source]),
        music?.source,
        branding?.logo?.source,
      ].filter((source): source is Blob => source instanceof Blob),
    );
    const previous = objectUrls.current;
    if (previous.size === sources.size && [...sources].every((source) => previous.has(source))) return;
    const next = new Map<Blob, string>();
    for (const source of sources) next.set(source, previous.get(source) ?? URL.createObjectURL(source));
    for (const [source, url] of previous) if (!next.has(source)) URL.revokeObjectURL(url);
    objectUrls.current = next;
    setUrls(next);
  }, [scenes, music, branding]);
  const urlFor = (asset?: Asset) =>
    typeof asset?.source === 'string'
      ? assetUrl(asset.source)
      : asset?.source
        ? urls.get(asset.source)
        : undefined;
  const mixingEnabled = audioMix?.enabled === true;
  const audioPending =
    (!!music && !urlFor(music)) ||
    scenes.some((scene) => !scene.voiceOutdated && !!scene.voice && !urlFor(scene.voice));
  const mix = useAudioMix(
    mixingEnabled && !audioPending
      ? {
          audioMix: {
            enabled: true,
            narrationVolume: audioMix.narrationVolume ?? 1,
            duckMusic: audioMix.duckMusic !== false,
          },
          music: urlFor(music),
          musicVolume,
          scenes: scenes.map((scene) => ({
            frames: framesFor(scene),
            audio: scene.voiceOutdated ? undefined : urlFor(scene.voice),
          })),
        }
      : undefined,
    generationBusy,
  );
  const mixedAudio = useAsset(
    mix.source ? {name: 'Audio mix', kind: 'audio', source: mix.source} : undefined,
  );
  const mixPending = mixingEnabled && !mix.error && (audioPending || mix.pending || !mixedAudio);
  useEffect(() => {
    onMixing(mixPending);
    return () => onMixing(false);
  }, [mixPending, onMixing]);
  const sceneStart =
    sceneTimeline(scenes.map((scene) => ({frames: framesFor(scene)})))[selectedIndex]?.startFrame ?? 0;
  const dimensions = compositionDimensions(aspectRatio);
  const scale = stageBounds
    ? Math.min(stageBounds.width / dimensions.width, stageBounds.height / dimensions.height)
    : 1;
  const scenePreviewStart = selectedIndex > 0 ? framesFor(scenes[selectedIndex - 1]) : 0;
  const start = scope === 'scene' ? scenePreviewStart : sceneStart;
  const visible =
    scope === 'scene' && selectedIndex > 0
      ? scenes.slice(selectedIndex - 1, selectedIndex + 1)
      : scope === 'scene'
        ? [scenes[selectedIndex]]
        : scenes;
  const inputProps: PreviewCompositionProps = {
    preview: true,
    title,
    aspectRatio,
    branding: branding ? ({...branding, logo: urlFor(branding.logo)} satisfies PlaybackBranding) : undefined,
    safeArea: guides ? safeArea : undefined,
    firstIndex: scope === 'scene' ? Math.max(0, selectedIndex - 1) : 0,
    sceneCount: scenes.length,
    showCaptions: showCaptions !== false && captions,
    captionStyle,
    music: mixingEnabled ? undefined : urlFor(music),
    musicVolume,
    mixedAudio: mixingEnabled ? mixedAudio : undefined,
    mixedAudioStartFrame: mixingEnabled && scope === 'scene' ? sceneStart - scenePreviewStart : 0,
    scenes: visible.map((scene) => ({
      narration: scene.narration,
      frames: framesFor(scene),
      captions: captionsFor(scene),
      videoStart: scene.videoStart,
      videoEnd: scene.videoEnd,
      videoSpeed: scene.videoSpeed,
      videoPlayback: scene.videoPlayback,
      focalX: scene.focalX,
      focalY: scene.focalY,
      motion: scene.motion,
      transition: scene.transition,
      audio: mixingEnabled || scene.voiceOutdated ? undefined : urlFor(scene.voice),
      image: scene.media?.kind === 'image' ? urlFor(scene.media) : undefined,
      video: scene.media?.kind === 'video' ? urlFor(scene.media) : undefined,
    })),
  };
  const playerKey = JSON.stringify([
    scope,
    aspectRatio,
    inputProps.title,
    inputProps.branding,
    inputProps.music,
    inputProps.mixedAudio,
    inputProps.mixedAudioStartFrame,
    inputProps.scenes.map(({audio, image, video, motion, transition, focalX, focalY}) => [
      audio,
      image,
      video,
      motion,
      transition,
      focalX,
      focalY,
    ]),
  ]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: A new Player must seek to the selected scene after its assets change.
  useEffect(() => {
    player.current?.pause();
    player.current?.seekTo(start);
  }, [start, playerKey, player]);
  return (
    <div className="monitor">
      <div className="monitor-head">
        <div>
          <span className="monitor-dot" /> Preview
        </div>
        <SegmentedControl
          size="xs"
          aria-label="Preview scope"
          data={[
            {label: 'Full Short', value: 'full'},
            {label: 'Scene', value: 'scene'},
          ]}
          value={scope}
          onChange={(value) => setScope(value === 'scene' ? 'scene' : 'full')}
        />
        <Group gap={4} wrap="nowrap">
          <ActionIcon
            variant="subtle"
            aria-label="Toggle preview captions"
            aria-pressed={showCaptions !== false && captions}
            disabled={showCaptions === false}
            title="Preview only. Use Burn captions into MP4 to change the exported video."
            onClick={() => setCaptions(!captions)}
          >
            <Captions size={18} />
          </ActionIcon>
          <SafeAreaSettings
            enabled={guides}
            setEnabled={setGuides}
            margins={safeArea}
            setMargins={setSafeArea}
          />
        </Group>
      </div>
      {mixingEnabled &&
        (mix.error ? (
          <Alert color="red" role="alert" title="Audio preview could not be mixed">
            {mix.error}
            <Button mt="xs" size="compact-xs" variant="default" onClick={mix.retry}>
              Retry audio mix
            </Button>
          </Alert>
        ) : (
          <Text size="xs" px="md" py="xs" role="status">
            {mixPending
              ? generationBusy
                ? 'Waiting for generation before mixing audio...'
                : 'Preparing audio preview...'
              : 'Audio mix ready'}
          </Text>
        ))}
      <div ref={stage} className="monitor-stage" inert={mixPending || !!mix.error} aria-busy={mixPending}>
        <Player
          key={playerKey}
          ref={player}
          component={PreviewComposition}
          inputProps={inputProps}
          compositionWidth={dimensions.width}
          compositionHeight={dimensions.height}
          durationInFrames={Math.max(
            1,
            inputProps.scenes.reduce((sum, scene) => sum + scene.frames, 0),
          )}
          fps={FPS}
          controls
          style={{
            width: dimensions.width * scale,
            height: dimensions.height * scale,
          }}
          errorFallback={({error}) => <p role="alert">Preview playback failed. {error.message}</p>}
        />
      </div>
    </div>
  );
}
