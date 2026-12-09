import {z} from 'zod';

export const defaultMusicVolume = 0.13;
export const musicFadeInFrames = 15;
export const musicFadeOutFrames = 24;

export const audioMixSchema = z.object({
  enabled: z.boolean().optional(),
  narrationVolume: z.number().min(0).max(2).optional(),
  duckMusic: z.boolean().optional(),
});
export type AudioMix = z.infer<typeof audioMixSchema>;
export type AudioMixInput = {
  scenes: {frames: number; audio?: string}[];
  music?: string;
  musicVolume?: number;
  audioMix: AudioMix;
};
