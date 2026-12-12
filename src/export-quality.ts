import {z} from 'zod';
import {type AspectRatio, compositionDimensions} from './scene-layout.ts';

export const exportResolutions = [540, 720, 1080] as const;
export const minExportCrf = 14;
export const maxExportCrf = 32;

export const exportPresets = {
  compact: {label: 'Compact', resolution: 540, crf: 26},
  standard: {label: 'Standard', resolution: 1080, crf: 18},
  high: {label: 'High quality', resolution: 1080, crf: 14},
} as const;
const presetSchema = z.enum(['compact', 'standard', 'high']);
export const exportPresetNames = presetSchema.options;
const resolutionSchema = z.literal(exportResolutions);
const customQualitySchema = z.object({
  preset: z.literal('custom'),
  resolution: resolutionSchema,
  crf: z.number().int().min(minExportCrf).max(maxExportCrf),
});
export const exportQualitySchema = z.discriminatedUnion('preset', [
  z.object({preset: presetSchema}),
  customQualitySchema,
]);
export type ExportQuality = z.infer<typeof exportQualitySchema>;

export function resolveExportQuality(aspectRatio?: AspectRatio, quality?: ExportQuality) {
  const {resolution, crf} =
    quality?.preset === 'custom' ? quality : exportPresets[quality?.preset ?? 'standard'];
  const scale = resolution / 1080;
  const {width, height} = compositionDimensions(aspectRatio);
  return {scale, crf, resolution, width: Math.round(width * scale), height: Math.round(height * scale)};
}
