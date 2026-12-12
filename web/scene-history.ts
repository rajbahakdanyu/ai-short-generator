import {del, get, set} from 'idb-keyval';
import type {Asset, DraftScene} from './model.ts';

export const maxSceneVersions = 5;

export type SceneVersion = {
  id: string;
  savedAt: number;
  scene: DraftScene;
};

const keyFor = (sceneId: string) => `short-studio-scene-versions:${sceneId}`;

export function retainRecentVersions<T>(versions: T[], limit = maxSceneVersions) {
  return versions.slice(Math.max(0, versions.length - limit));
}

async function copyAsset(asset: Asset | undefined, readAsset: (asset: Asset) => Promise<Blob>) {
  if (!asset) return;
  return {...asset, source: await readAsset(asset)};
}

export async function listSceneVersions(sceneId: string) {
  return (await get<SceneVersion[]>(keyFor(sceneId))) ?? [];
}

export async function saveSceneVersion(scene: DraftScene, readAsset: (asset: Asset) => Promise<Blob>) {
  const [media, voice] = await Promise.all([
    copyAsset(scene.media, readAsset),
    copyAsset(scene.voice, readAsset),
  ]);
  const version = {
    id: crypto.randomUUID(),
    savedAt: Date.now(),
    scene: structuredClone({...scene, media, voice}),
  };
  const previous = await listSceneVersions(scene.id);
  await set(keyFor(scene.id), retainRecentVersions([...previous, version]));
  return version;
}

export async function deleteSceneVersion(sceneId: string, versionId: string) {
  const versions = (await listSceneVersions(sceneId)).filter((version) => version.id !== versionId);
  if (versions.length) await set(keyFor(sceneId), versions);
  else await del(keyFor(sceneId));
}

export function clearSceneVersions(sceneId: string) {
  return del(keyFor(sceneId));
}
