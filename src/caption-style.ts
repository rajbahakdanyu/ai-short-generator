import type {CSSProperties} from 'react';
import {z} from 'zod';

export const captionPreset = z.enum(['classic', 'documentary', 'bold', 'minimal']);
export const captionFont = z.enum(['sans', 'serif', 'mono']);
export const captionPosition = z.enum(['bottom', 'middle', 'top']);
const color = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a six-digit hex colour.');

export const captionStyleSchema = z.object({
  preset: captionPreset.optional(),
  fontFamily: captionFont.optional(),
  fontSize: z.number().int().min(28).max(120).optional(),
  color: color.optional(),
  outlineWidth: z.number().min(0).max(8).optional(),
  outlineColor: color.optional(),
  position: captionPosition.optional(),
  edgeOffset: z.number().int().min(0).max(800).optional(),
});
export type CaptionStyle = z.infer<typeof captionStyleSchema>;

const fonts = {
  sans: 'Helvetica Neue, Arial, sans-serif',
  serif: 'Georgia, Times New Roman, serif',
  mono: 'Courier New, monospace',
};
const presets = {
  classic: {},
  documentary: {
    fontSize: 64,
    fontWeight: 650,
    letterSpacing: 0,
    lineHeight: 1.2,
    textAlign: 'center',
    backgroundColor: '#03050dcc',
    padding: '16px 24px',
    right: 80,
    edgeOffset: 300,
  },
  bold: {
    fontSize: 92,
    fontWeight: 900,
    letterSpacing: 0,
    lineHeight: 1.1,
    textAlign: 'center',
    outlineWidth: 4,
    right: 80,
  },
  minimal: {
    fontSize: 48,
    fontWeight: 500,
    letterSpacing: 0,
    lineHeight: 1.25,
    textAlign: 'center',
    backgroundColor: '#03050dcc',
    padding: '10px 18px',
    right: 80,
    edgeOffset: 200,
  },
} as const;

export function resolveCaptionStyle(style: CaptionStyle = {}, index = 1) {
  const preset = style.preset ?? 'classic';
  const base = {
    fontSize: preset === 'classic' && index === 0 ? 87 : 74,
    color: preset === 'classic' && index === 0 ? '#ffdfa0' : '#ffffff',
    fontWeight: 850,
    letterSpacing: -2,
    lineHeight: 1.02,
    textAlign: 'left' as const,
    backgroundColor: 'transparent',
    padding: '0',
    outlineWidth: 0,
    right: 144,
    edgeOffset: 352,
    ...presets[preset],
  };
  const position = style.position ?? 'bottom';
  return {
    ...base,
    preset,
    position,
    fontFamily: style.fontFamily ?? 'sans',
    fontSize: style.fontSize ?? base.fontSize,
    color: style.color ?? base.color,
    outlineWidth: style.outlineWidth ?? base.outlineWidth,
    outlineColor: style.outlineColor ?? '#03050c',
    edgeOffset: style.edgeOffset ?? (position === 'top' ? 160 : base.edgeOffset),
  };
}

export function captionCss(style: CaptionStyle | undefined, index: number, rise = 0): CSSProperties {
  const look = resolveCaptionStyle(style, index);
  return {
    position: 'absolute',
    bottom: look.position === 'bottom' ? look.edgeOffset : undefined,
    top: look.position === 'top' ? look.edgeOffset : look.position === 'middle' ? '50%' : undefined,
    left: 80,
    right: look.right,
    textAlign: look.textAlign,
    color: look.color,
    fontFamily: fonts[look.fontFamily],
    fontWeight: look.fontWeight,
    fontSize: look.fontSize,
    letterSpacing: look.letterSpacing,
    lineHeight: look.lineHeight,
    textWrap: 'balance',
    whiteSpace: 'pre-line',
    overflowWrap: 'anywhere',
    textShadow: '0 3px 10px #03050c, 0 0 28px #03050c',
    WebkitTextStroke: `${look.outlineWidth}px ${look.outlineColor}`,
    paintOrder: 'stroke fill',
    backgroundColor: look.backgroundColor,
    padding: look.padding,
    borderRadius: 12,
    transform: `${look.position === 'middle' ? 'translateY(-50%) ' : ''}translateY(${rise}px)`,
  };
}
