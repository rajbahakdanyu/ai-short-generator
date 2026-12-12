import type {Scene} from './project.ts';
import {sceneTimeline} from './scene-layout.ts';
import {FPS} from './timing.ts';

export type SubtitleFormat = 'srt' | 'vtt';

function timestamp(milliseconds: number, format: SubtitleFormat) {
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor(milliseconds / 60_000) % 60;
  const seconds = Math.floor(milliseconds / 1000) % 60;
  const clock = [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
  return `${clock}${format === 'srt' ? ',' : '.'}${String(milliseconds % 1000).padStart(3, '0')}`;
}

export function subtitleText(scenes: Pick<Scene, 'frames' | 'captions'>[], format: SubtitleFormat) {
  const cues: string[] = [];
  for (const {scene, startFrame} of sceneTimeline(scenes)) {
    for (const caption of scene.captions) {
      const start = Math.round((startFrame / FPS + caption.start) * 1000);
      const end = Math.round((startFrame / FPS + caption.end) * 1000);
      if (end <= start)
        throw new Error(`Caption ${cues.length + 1} is too short for millisecond subtitle timing.`);
      const plain = caption.text
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .join('\n');
      if (!plain) throw new Error(`Caption ${cues.length + 1} needs text before exporting subtitles.`);
      // SRT readers do not consistently decode entities; WebVTT requires escaping.
      const text =
        format === 'vtt'
          ? plain.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
          : plain;
      cues.push(`${cues.length + 1}\n${timestamp(start, format)} --> ${timestamp(end, format)}\n${text}\n\n`);
    }
  }
  return `${format === 'vtt' ? 'WEBVTT\n\n' : ''}${cues.join('')}`;
}
