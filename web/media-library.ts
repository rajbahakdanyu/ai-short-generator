import {get, update} from 'idb-keyval';
import {z} from 'zod';
import type {Asset} from './model.ts';

const mediaLibraryKey = 'short-studio-media-library';
export const maxMediaLibraryAssetBytes = 100 * 1024 * 1024;
const mediaLibraryEntrySchema = z.object({
  id: z.uuid(),
  savedAt: z.number().nonnegative(),
  name: z.string().trim().min(1).max(200),
  kind: z.enum(['image', 'video']),
  blob: z.instanceof(Blob),
  tags: z.array(z.string().trim().min(1).max(40)).max(20),
  attribution: z.string().trim().max(500),
  license: z.string().trim().max(500),
});

export type MediaLibraryEntry = z.infer<typeof mediaLibraryEntrySchema>;
export type MediaLibraryMetadata = Pick<MediaLibraryEntry, 'name' | 'tags' | 'attribution' | 'license'>;

export async function listMediaLibrary() {
  const entries = mediaLibraryEntrySchema.array().parse((await get<unknown>(mediaLibraryKey)) ?? []);
  return entries.sort((a, b) => b.savedAt - a.savedAt);
}

export async function saveMediaLibraryAsset(
  asset: Asset,
  metadata: MediaLibraryMetadata,
  readAsset: (asset: Asset) => Promise<Blob>,
) {
  if (asset.kind !== 'image' && asset.kind !== 'video')
    throw new Error('Only scene images and videos can be saved to the media library.');
  const parsed = mediaLibraryEntrySchema.omit({id: true, savedAt: true, blob: true}).parse({
    ...metadata,
    tags: [...new Set(metadata.tags.map((tag) => tag.trim()).filter(Boolean))],
    kind: asset.kind,
  });
  const blob = await readAsset(asset);
  if (blob.size === 0) throw new Error('Cannot save an empty media file to the library.');
  if (blob.size > maxMediaLibraryAssetBytes)
    throw new Error('Media library files must be 100 MB or smaller.');
  const entry: MediaLibraryEntry = {
    ...parsed,
    id: crypto.randomUUID(),
    savedAt: Date.now(),
    blob: blob.slice(0, blob.size, blob.type),
  };
  await update<MediaLibraryEntry[]>(mediaLibraryKey, (entries) => [entry, ...(entries ?? [])]);
  return entry;
}

export async function deleteMediaLibraryAsset(id: string) {
  await update<MediaLibraryEntry[]>(mediaLibraryKey, (entries) =>
    (entries ?? []).filter((entry) => entry.id !== id),
  );
}

export function searchMediaLibrary(entries: MediaLibraryEntry[], query: string) {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return entries;
  return entries.filter((entry) =>
    [entry.name, ...entry.tags, entry.attribution, entry.license].some((value) =>
      value.toLocaleLowerCase().includes(term),
    ),
  );
}

export function mediaLibraryAsset(entry: MediaLibraryEntry): Asset {
  return {
    name: entry.name,
    kind: entry.kind,
    tags: [...entry.tags],
    attribution: entry.attribution,
    license: entry.license,
    source: entry.blob.slice(0, entry.blob.size, entry.blob.type),
  };
}
