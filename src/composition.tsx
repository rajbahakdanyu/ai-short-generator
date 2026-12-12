import {useEffect, useState} from 'react';
import {
  AbsoluteFill,
  Audio,
  Freeze,
  Html5Video,
  Img,
  interpolate,
  Loop,
  OffthreadVideo,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {defaultMusicVolume, musicFadeInFrames, musicFadeOutFrames} from './audio-mix.ts';
import type {ProjectBranding} from './branding.ts';
import {type CaptionStyle, captionCss} from './caption-style.ts';
import {DiagramClip} from './diagram.tsx';
import {FPS, type Scene} from './project.ts';
import {type AspectRatio, compositionDimensions, sceneTimeline} from './scene-layout.ts';

type PlaybackScene = Omit<Scene, 'audio'> & {audio?: string};
export type PlaybackBranding = Omit<ProjectBranding, 'logo'> & {logo?: string};
export type PlaybackProps = {
  scenes: PlaybackScene[];
  title?: string;
  branding?: PlaybackBranding;
  music?: string;
  musicVolume?: number;
  mixedAudio?: string;
  mixedAudioStartFrame?: number;
  preview?: boolean;
  aspectRatio?: AspectRatio;
  firstIndex?: number;
  sceneCount?: number;
  showCaptions?: boolean;
  captionStyle?: CaptionStyle;
};
export const shortWidth = compositionDimensions().width;
export const shortHeight = compositionDimensions().height;

function VideoVisual({
  scene,
  src,
  preview,
  onError,
}: {
  scene: PlaybackScene;
  src: string;
  preview?: boolean;
  onError?: (error: Error) => void;
}) {
  const frame = useCurrentFrame();
  const [sourceDuration, setSourceDuration] = useState<number>();
  const Video = preview ? Html5Video : OffthreadVideo;
  useEffect(() => {
    if (!preview || scene.videoEnd !== undefined) return;
    let active = true;
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      if (active && Number.isFinite(video.duration) && video.duration > 0) setSourceDuration(video.duration);
    };
    video.src = src;
    video.load();
    return () => {
      active = false;
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [preview, scene.videoEnd, src]);

  const videoStart = scene.videoStart ?? 0;
  const videoEnd = scene.videoEnd ?? sourceDuration ?? videoStart + scene.frames / FPS;
  const videoSpeed = scene.videoSpeed ?? 1;
  const trimFrames = Math.max(1, Math.ceil((videoEnd - videoStart) * FPS));
  const playbackFrames = Math.max(1, Math.ceil(trimFrames / videoSpeed));
  const video = (
    <Video
      muted
      onError={onError}
      src={src}
      trimBefore={Math.round(videoStart * FPS)}
      durationInFrames={trimFrames}
      playbackRate={videoSpeed}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        objectPosition: `${scene.focalX ?? 50}% ${scene.focalY ?? 50}%`,
      }}
    />
  );
  const playback = scene.videoPlayback ?? 'loop';
  if (playback === 'loop' && playbackFrames < scene.frames)
    return (
      <Loop durationInFrames={playbackFrames} layout="none">
        {video}
      </Loop>
    );
  if (playback === 'freeze' && playbackFrames < scene.frames)
    return (
      <Freeze frame={playbackFrames - 1} active={frame >= playbackFrames}>
        {video}
      </Freeze>
    );
  return video;
}

function visualTransform(scene: PlaybackScene, index: number, progress: number, animateByDefault: boolean) {
  if (scene.motion?.mode === 'none') return 'none';
  if (scene.motion?.mode === 'custom') {
    const {start, end, intensity} = scene.motion;
    const value = (from: number, to: number) => from + (to - from) * progress * intensity;
    return `translate(${value(start.x, end.x)}%, ${value(start.y, end.y)}%) scale(${value(start.zoom, end.zoom)})`;
  }
  if (!animateByDefault) return undefined;
  const pushIn = index % 2 === 0;
  const scale = interpolate(progress, [0, 1], pushIn ? [1.05, 1.18] : [1.18, 1.05]);
  const translate = interpolate(progress, [0, 1], pushIn ? [-20, 12] : [20, -12]);
  return `translateX(${translate}px) scale(${scale})`;
}

function Slide({
  scene,
  index,
  firstScene,
  lastScene,
  title,
  branding,
  preview,
  showCaptions,
  captionStyle,
  muteAudio,
}: {
  scene: PlaybackScene;
  index: number;
  firstScene: boolean;
  lastScene: boolean;
  title: string;
  branding?: PlaybackBranding;
  preview?: boolean;
  showCaptions?: boolean;
  captionStyle?: CaptionStyle;
  muteAudio?: boolean;
}) {
  const [mediaError, setMediaError] = useState<Error>();
  if (mediaError) throw mediaError;
  const onError = preview ? setMediaError : undefined;
  const asset = preview ? (url: string) => url : staticFile;
  const frame = useCurrentFrame();
  const progress = frame / scene.frames;
  const caption = scene.captions.find(({start, end}) => start <= frame / FPS && frame / FPS < end);
  const captionAge = caption ? Math.max(0, frame - caption.start * FPS) : 0;
  const captionRise = interpolate(captionAge, [0, 4], [10, 0], {extrapolateRight: 'clamp'});
  const transform = visualTransform(scene, index, progress, !scene.video);
  const titleFrames =
    firstScene && branding?.titleCard?.enabled
      ? lastScene && branding.endCard?.enabled
        ? Math.floor(scene.frames / 2)
        : Math.min(scene.frames, FPS * 2)
      : 0;
  const endFrames =
    lastScene && branding?.endCard?.enabled
      ? firstScene && branding.titleCard?.enabled
        ? scene.frames - titleFrames
        : Math.min(scene.frames, FPS * 2)
      : 0;
  return (
    <AbsoluteFill style={{backgroundColor: '#0b0d15', overflow: 'hidden'}}>
      {scene.diagram ? (
        <div
          style={{
            position: 'absolute',
            width: 720,
            height: 1280,
            transform: 'scale(1.5)',
            transformOrigin: 'top left',
          }}
        >
          <DiagramClip {...scene.diagram} />
        </div>
      ) : scene.video ? (
        <AbsoluteFill style={{overflow: 'hidden', transform}}>
          <VideoVisual scene={scene} src={asset(scene.video)} preview={preview} onError={onError} />
        </AbsoluteFill>
      ) : (
        <AbsoluteFill style={{transform}}>
          {scene.image ? (
            <Img
              src={asset(scene.image)}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                objectPosition: `${scene.focalX ?? 50}% ${scene.focalY ?? 50}%`,
              }}
            />
          ) : (
            <AbsoluteFill
              style={{
                background:
                  'radial-gradient(ellipse at 50% 39%, #03050c 11%, #241842 15%, #d47953 17%, #592f67 23%, #101731 43%, #03050c 72%)',
              }}
            />
          )}
        </AbsoluteFill>
      )}
      <AbsoluteFill style={{background: 'linear-gradient(transparent 47%, #04050d60 70%, #04050de8 100%)'}} />
      {!muteAudio && scene.audio && <Audio src={asset(scene.audio)} onError={onError} />}
      {showCaptions !== false && caption && (
        <div data-short-caption style={captionCss(captionStyle, index, captionRise)}>
          {caption.text}
        </div>
      )}
      {branding && titleFrames > 0 && frame < titleFrames && (
        <BrandCardOverlay
          branding={branding}
          card={branding.titleCard}
          title={branding.titleCard?.title || title}
          preview={preview}
        />
      )}
      {branding && endFrames > 0 && frame >= scene.frames - endFrames && (
        <BrandCardOverlay
          branding={branding}
          card={branding.endCard}
          title={branding.endCard?.title || title}
          preview={preview}
        />
      )}
    </AbsoluteFill>
  );
}

function BrandCardOverlay({
  branding,
  card,
  title,
  preview,
}: {
  branding: PlaybackBranding;
  card: ProjectBranding['titleCard'];
  title: string;
  preview?: boolean;
}) {
  const logo = branding.logo ? (preview ? branding.logo : staticFile(branding.logo)) : undefined;
  return (
    <AbsoluteFill
      style={{
        boxSizing: 'border-box',
        zIndex: 5,
        justifyContent: 'center',
        alignItems: 'flex-start',
        padding: '100px',
        backgroundColor: branding.palette.background,
        color: branding.palette.primary,
        fontFamily: 'Arial, Helvetica, sans-serif',
      }}
    >
      {logo && (
        <Img
          src={logo}
          style={{width: 320, height: 180, objectFit: 'contain', objectPosition: 'left center'}}
        />
      )}
      <div style={{width: 100, height: 10, backgroundColor: branding.palette.accent, marginBottom: 48}} />
      <div
        style={{
          maxWidth: '100%',
          maxHeight: 600,
          overflow: 'hidden',
          fontSize: title.length > 100 ? 64 : title.length > 50 ? 82 : 104,
          fontWeight: 800,
          lineHeight: 1.04,
          overflowWrap: 'anywhere',
          whiteSpace: 'pre-wrap',
        }}
      >
        {title}
      </div>
      {card?.subtitle && (
        <div
          style={{
            maxWidth: '100%',
            maxHeight: 500,
            overflow: 'hidden',
            marginTop: 32,
            color: branding.palette.secondary,
            fontSize: 44,
            lineHeight: 1.2,
            overflowWrap: 'anywhere',
            whiteSpace: 'pre-wrap',
          }}
        >
          {card.subtitle}
        </div>
      )}
    </AbsoluteFill>
  );
}

export function Short({
  scenes,
  title = 'Untitled video',
  branding,
  music,
  musicVolume = defaultMusicVolume,
  mixedAudio,
  mixedAudioStartFrame = 0,
  preview,
  firstIndex = 0,
  sceneCount = scenes.length,
  showCaptions,
  captionStyle,
}: PlaybackProps) {
  const {durationInFrames} = useVideoConfig();
  const frame = useCurrentFrame();
  const [musicError, setMusicError] = useState<Error>();
  if (musicError) throw musicError;
  const timeline = sceneTimeline(scenes);
  return (
    <AbsoluteFill style={{backgroundColor: '#0b0d15'}}>
      {mixedAudio && (
        <Audio
          src={preview ? mixedAudio : staticFile(mixedAudio)}
          startFrom={mixedAudioStartFrame}
          onError={preview ? setMusicError : undefined}
        />
      )}
      {!mixedAudio && music && (
        <Audio
          src={preview ? music : staticFile(music)}
          onError={preview ? setMusicError : undefined}
          loop
          loopVolumeCurveBehavior="extend"
          volume={(frame) =>
            musicVolume *
            Math.max(
              0,
              Math.min(1, frame / musicFadeInFrames, (durationInFrames - frame) / musicFadeOutFrames),
            )
          }
        />
      )}
      {timeline.map(({scene, index, startFrame}) => {
        const transition = scene.transition;
        const durationFrames =
          transition?.type === 'fade' || transition?.type === 'crossfade'
            ? Math.min(transition.durationFrames, scene.frames)
            : 0;
        const transitionElapsed = frame - startFrame;
        const transitionActive = transitionElapsed >= 0 && transitionElapsed < durationFrames;
        const opacity =
          durationFrames > 0
            ? durationFrames === 1
              ? 1
              : interpolate(
                  Math.min(durationFrames - 1, transitionElapsed),
                  [0, durationFrames - 1],
                  [0, 1],
                  {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'},
                )
            : 1;
        const slide = (
          <Slide
            scene={scene}
            index={index + firstIndex}
            firstScene={index + firstIndex === 0}
            lastScene={index + firstIndex === sceneCount - 1}
            title={title}
            branding={branding}
            preview={preview}
            showCaptions={showCaptions}
            captionStyle={captionStyle}
            muteAudio={!!mixedAudio}
          />
        );
        return (
          <Sequence
            key={`${startFrame}-${scene.audio ?? 'silent'}`}
            from={startFrame}
            durationInFrames={scene.frames}
          >
            {transition?.type === 'crossfade' && index > 0 && transitionActive ? (
              <AbsoluteFill>
                <Freeze frame={timeline[index - 1].scene.frames - 1} active>
                  <Slide
                    scene={timeline[index - 1].scene}
                    index={index - 1 + firstIndex}
                    firstScene={index - 1 + firstIndex === 0}
                    lastScene={index - 1 + firstIndex === sceneCount - 1}
                    title={title}
                    branding={branding}
                    preview={preview}
                    showCaptions={false}
                    captionStyle={captionStyle}
                    muteAudio
                  />
                </Freeze>
                <AbsoluteFill style={{opacity}}>{slide}</AbsoluteFill>
              </AbsoluteFill>
            ) : transition?.type === 'fade' || (transition?.type === 'crossfade' && index === 0) ? (
              <AbsoluteFill style={{opacity}}>{slide}</AbsoluteFill>
            ) : (
              slide
            )}
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}
