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
import {type CaptionStyle, captionCss} from './caption-style.ts';
import {DiagramClip} from './diagram.tsx';
import {FPS, type Scene} from './project.ts';

type PlaybackScene = Omit<Scene, 'audio'> & {audio?: string};
export type PlaybackProps = {
  scenes: PlaybackScene[];
  music?: string;
  musicVolume?: number;
  mixedAudio?: string;
  mixedAudioStartFrame?: number;
  preview?: boolean;
  firstIndex?: number;
  showCaptions?: boolean;
  captionStyle?: CaptionStyle;
};
export const shortWidth = 1080;
export const shortHeight = 1920;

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
      style={{width: '100%', height: '100%', objectFit: 'cover'}}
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

function Slide({
  scene,
  index,
  preview,
  showCaptions,
  captionStyle,
  muteAudio,
}: {
  scene: PlaybackScene;
  index: number;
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
  const pushIn = index % 2 === 0;
  const scale = interpolate(progress, [0, 1], pushIn ? [1.05, 1.18] : [1.18, 1.05]);
  const translate = interpolate(progress, [0, 1], pushIn ? [-20, 12] : [20, -12]);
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
        <VideoVisual scene={scene} src={asset(scene.video)} preview={preview} onError={onError} />
      ) : (
        <AbsoluteFill style={{transform: `translateX(${translate}px) scale(${scale})`}}>
          {scene.image ? (
            <Img src={asset(scene.image)} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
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
    </AbsoluteFill>
  );
}

export function Short({
  scenes,
  music,
  musicVolume = defaultMusicVolume,
  mixedAudio,
  mixedAudioStartFrame = 0,
  preview,
  firstIndex = 0,
  showCaptions,
  captionStyle,
}: PlaybackProps) {
  const {durationInFrames} = useVideoConfig();
  const [musicError, setMusicError] = useState<Error>();
  if (musicError) throw musicError;
  let start = 0;
  return (
    <AbsoluteFill>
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
      {scenes.map((scene, index) => {
        const from = start;
        start += scene.frames;
        return (
          <Sequence key={`${from}-${scene.audio ?? 'silent'}`} from={from} durationInFrames={scene.frames}>
            <Slide
              scene={scene}
              index={index + firstIndex}
              preview={preview}
              showCaptions={showCaptions}
              captionStyle={captionStyle}
              muteAudio={!!mixedAudio}
            />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}
