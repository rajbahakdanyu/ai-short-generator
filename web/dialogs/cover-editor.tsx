import {Alert, Button, Slider, Stack, Text, TextInput} from '@mantine/core';
import {useLayoutEffect, useRef, useState} from 'react';
import {errorMessage} from '../../src/errors.ts';
import {FPS} from '../../src/timing.ts';

function paintCover(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  zoom: number,
  x: number,
  y: number,
  title: string,
) {
  const {videoWidth: width, videoHeight: height} = video;
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser could not draw the cover.');
  const cropWidth = width / zoom;
  const cropHeight = height / zoom;
  context.drawImage(
    video,
    ((width - cropWidth) * x) / 100,
    ((height - cropHeight) * y) / 100,
    cropWidth,
    cropHeight,
    0,
    0,
    width,
    height,
  );
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return;

  const fontSize = Math.round(Math.min(width, height) * 0.075);
  const lineHeight = fontSize * 1.15;
  const maxWidth = width * 0.84;
  context.font = `bold ${fontSize}px system-ui, sans-serif`;
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  lines.push(line);
  const bottom = height * 0.93;
  const top = bottom - lineHeight * lines.length;
  context.fillStyle = '#000b';
  context.fillRect(width * 0.05, top - fontSize * 0.3, width * 0.9, bottom - top + fontSize * 0.6);
  context.fillStyle = '#fff';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  lines.forEach((text, index) => {
    context.fillText(text, width / 2, top + (index + 0.5) * lineHeight, maxWidth);
  });
}

export function CoverEditor({videoUrl}: {videoUrl: string}) {
  const player = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [dimensions, setDimensions] = useState<{width: number; height: number; frames: number}>();
  const [frame, setFrame] = useState(0);
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [x, setX] = useState(50);
  const [y, setY] = useState(50);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    if (!ready || !player.current || !canvas.current) return;
    try {
      paintCover(canvas.current, player.current, zoom / 100, x, y, title);
    } catch (problem) {
      setReady(false);
      setError(errorMessage(problem));
    }
  }, [ready, zoom, x, y, title]);

  function seek(next: number) {
    const video = player.current;
    if (!video || next === frame) return;
    setFrame(next);
    setReady(false);
    // Sample within the selected frame rather than at its timestamp boundary.
    video.currentTime = (next + 0.5) / FPS;
  }

  async function download() {
    const image = canvas.current;
    if (!image || !ready || player.current?.seeking) return;
    setSaving(true);
    setError('');
    try {
      const png = await new Promise<Blob>((resolve, reject) =>
        image.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the cover PNG.')))),
      );
      const url = URL.createObjectURL(png);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'short-cover.png';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Stack gap="sm" role="region" aria-label="Cover editor">
      <video
        ref={player}
        src={videoUrl}
        hidden
        muted
        playsInline
        preload="auto"
        onLoadedMetadata={({currentTarget: video}) => {
          if (!Number.isFinite(video.duration) || !video.videoWidth || !video.videoHeight) {
            setError('This video does not have readable dimensions or duration.');
            return;
          }
          setDimensions({
            width: video.videoWidth,
            height: video.videoHeight,
            frames: Math.max(1, Math.round(video.duration * FPS)),
          });
        }}
        onLoadedData={({currentTarget}) => {
          if (!currentTarget.seeking) setReady(true);
        }}
        onSeeked={() => setReady(true)}
        onError={() => {
          setReady(false);
          setError('Could not load the exported MP4 for cover editing.');
        }}
      />
      <Text size="sm">Choose a frame, crop it and add optional text. The MP4 is not changed.</Text>
      {error && (
        <Alert color="red" role="alert">
          {error}
        </Alert>
      )}
      {!dimensions && !error && <Text role="status">Loading video frames…</Text>}
      <canvas className="cover-preview" ref={canvas} hidden={!ready} role="img" aria-label="Cover preview" />
      {dimensions && (
        <>
          <Text size="sm">
            Frame {frame + 1} of {dimensions.frames} · {dimensions.width} × {dimensions.height} PNG
          </Text>
          {dimensions.frames > 1 && (
            <Slider
              thumbLabel="Cover frame"
              min={1}
              max={dimensions.frames}
              value={frame + 1}
              onChange={(value) => seek(value - 1)}
            />
          )}
          <Text size="sm">Crop zoom: {zoom}%</Text>
          <Slider thumbLabel="Cover crop zoom" min={100} max={300} value={zoom} onChange={setZoom} />
          {zoom > 100 && (
            <>
              <Text size="sm">Horizontal crop: {x}%</Text>
              <Slider thumbLabel="Horizontal cover crop" value={x} onChange={setX} />
              <Text size="sm">Vertical crop: {y}%</Text>
              <Slider thumbLabel="Vertical cover crop" value={y} onChange={setY} />
            </>
          )}
          <TextInput
            label="Cover text"
            maxLength={100}
            value={title}
            onChange={(event) => setTitle(event.currentTarget.value)}
          />
          <Button variant="default" disabled={!ready} loading={saving} onClick={() => void download()}>
            Download cover PNG
          </Button>
        </>
      )}
    </Stack>
  );
}
