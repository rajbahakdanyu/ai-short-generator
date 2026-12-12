import {z} from 'zod';

export const aspectRatioSchema = z.enum(['portrait', 'square', 'landscape']);
export type AspectRatio = z.infer<typeof aspectRatioSchema>;
export const defaultAspectRatio: AspectRatio = 'portrait';

const dimensions: Record<AspectRatio, {width: number; height: number}> = {
  portrait: {width: 1080, height: 1920},
  square: {width: 1080, height: 1080},
  landscape: {width: 1920, height: 1080},
};

export function compositionDimensions(aspectRatio: AspectRatio = defaultAspectRatio) {
  return dimensions[aspectRatio];
}

export type TimedScene<T> = {
  scene: T;
  index: number;
  startFrame: number;
  endFrame: number;
};

export function sceneTimeline<T extends {frames: number}>(scenes: readonly T[]): TimedScene<T>[] {
  let startFrame = 0;
  return scenes.map((scene, index) => {
    const endFrame = startFrame + scene.frames;
    const timed = {scene, index, startFrame, endFrame};
    startFrame = endFrame;
    return timed;
  });
}

export function totalFramesFor(scenes: readonly {frames: number}[]) {
  return sceneTimeline(scenes).at(-1)?.endFrame ?? 0;
}
