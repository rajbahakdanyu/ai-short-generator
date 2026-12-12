import {z} from 'zod';

const color = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a six-digit hex colour.');

export const brandPaletteSchema = z.object({
  primary: color,
  secondary: color,
  accent: color,
  background: color,
});
export const brandCardSchema = z.object({
  enabled: z.boolean(),
  title: z.string().max(200).optional(),
  subtitle: z.string().max(400).optional(),
});

const brandContent = {
  name: z.string().trim().min(1).max(80).optional(),
  palette: brandPaletteSchema,
  titleCard: brandCardSchema.optional(),
  endCard: brandCardSchema.optional(),
};

export const projectBrandingSchema = z.object({
  ...brandContent,
  logo: z.literal('brand-logo.png').optional(),
});
export const storyboardBrandingSchema = z.object({
  ...brandContent,
  logo: z.string().trim().min(1).max(500).optional(),
});
export const exportBrandingSchema = projectBrandingSchema.omit({logo: true});

export type BrandPalette = z.infer<typeof brandPaletteSchema>;
export type BrandCard = z.infer<typeof brandCardSchema>;
export type ProjectBranding = z.infer<typeof projectBrandingSchema>;

export const defaultBrandPalette: BrandPalette = {
  primary: '#a3e635',
  secondary: '#ffffff',
  accent: '#7dd3fc',
  background: '#10131c',
};
