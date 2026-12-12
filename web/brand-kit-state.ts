import {get, update} from 'idb-keyval';
import {useCallback, useEffect, useState} from 'react';
import {z} from 'zod';
import {exportBrandingSchema} from '../src/branding.ts';
import type {CaptionStyle} from '../src/caption-style.ts';
import {captionStyleSchema} from '../src/caption-style.ts';
import {assetBlob} from './assets.ts';
import type {DraftBranding} from './model.ts';

const brandKitKey = 'short-studio-brand-kits';
const savedBrandKitSchema = z.object({
  id: z.uuid(),
  createdAt: z.number().nonnegative(),
  name: z.string().trim().min(1).max(80),
  branding: exportBrandingSchema.extend({
    logo: z
      .object({name: z.string().min(1), kind: z.literal('image'), source: z.instanceof(Blob)})
      .optional(),
  }),
  captionStyle: captionStyleSchema.optional(),
});

export type SavedBrandKit = {
  id: string;
  createdAt: number;
  name: string;
  branding: DraftBranding;
  captionStyle?: CaptionStyle;
};

export async function listBrandKits() {
  return z.array(savedBrandKitSchema).parse((await get<unknown>(brandKitKey)) ?? []);
}

export async function saveBrandKit(input: Omit<SavedBrandKit, 'id' | 'createdAt'>): Promise<SavedBrandKit> {
  const name = z.string().trim().min(1).max(80).parse(input.name);
  const {branding} = input;
  const content = exportBrandingSchema.parse({
    name,
    palette: branding.palette,
    titleCard: branding.titleCard,
    endCard: branding.endCard,
  });
  const captionStyle = captionStyleSchema.optional().parse(input.captionStyle);
  const logo = input.branding.logo
    ? {...input.branding.logo, source: await assetBlob(input.branding.logo)}
    : undefined;
  const kit = {
    name,
    captionStyle,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    branding: {...content, logo},
  };
  await update<SavedBrandKit[]>(brandKitKey, (kits) => [kit, ...(kits ?? [])]);
  return kit;
}

export async function deleteBrandKit(id: string) {
  await update<SavedBrandKit[]>(brandKitKey, (kits) => (kits ?? []).filter((kit) => kit.id !== id));
}

export function useBrandKits(reportError: (error: unknown) => void) {
  const [kits, setKits] = useState<SavedBrandKit[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void listBrandKits()
      .then((items) => {
        if (active) setKits(items);
      })
      .catch(reportError)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reportError]);

  const save = useCallback(async (input: Omit<SavedBrandKit, 'id' | 'createdAt'>) => {
    const kit = await saveBrandKit(input);
    setKits((current) => [kit, ...current]);
    return kit;
  }, []);
  const remove = useCallback(async (id: string) => {
    await deleteBrandKit(id);
    setKits((current) => current.filter((kit) => kit.id !== id));
  }, []);
  return {kits, loading, save, remove};
}
