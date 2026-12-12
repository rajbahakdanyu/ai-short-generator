import {Alert, Button, Group, Modal, Stack, Text} from '@mantine/core';
import {useCallback, useEffect, useState} from 'react';
import {FPS} from '../../src/timing.ts';
import {assetBlob} from '../assets.ts';
import type {DraftScene} from '../model.ts';
import {
  clearSceneVersions,
  deleteSceneVersion,
  listSceneVersions,
  maxSceneVersions,
  type SceneVersion,
  saveSceneVersion,
} from '../scene-history.ts';

function mediaName(scene: DraftScene) {
  return scene.media ? `${scene.media.kind}: ${scene.media.name}` : 'No visual';
}

function voiceName(scene: DraftScene) {
  return scene.voice ? `${scene.voice.name}${scene.voiceOutdated ? ' (outdated)' : ''}` : 'No recording';
}

function captions(scene: DraftScene) {
  return JSON.stringify(scene.captions ?? []);
}

function duration(scene: DraftScene) {
  return scene.frames !== undefined
    ? `${(scene.frames / FPS).toFixed(2)} s (${scene.frames} frames)`
    : `${scene.seconds?.toFixed(2) ?? 'automatic'} s`;
}

export function SceneVersionHistory({
  scene,
  restore,
}: {
  scene: DraftScene;
  restore: (scene: DraftScene) => void;
}) {
  const [opened, setOpened] = useState(false);
  const [versions, setVersions] = useState<SceneVersion[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const selected = versions.find((version) => version.id === selectedId);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const saved = await listSceneVersions(scene.id);
      setVersions(saved);
      setSelectedId((current) =>
        saved.some((version) => version.id === current) ? current : saved.at(-1)?.id,
      );
      setError('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setLoading(false);
    }
  }, [scene.id]);

  useEffect(() => {
    if (opened) void refresh();
  }, [opened, refresh]);

  async function save() {
    setLoading(true);
    try {
      const version = await saveSceneVersion(scene, assetBlob);
      const saved = await listSceneVersions(scene.id);
      setVersions(saved);
      setSelectedId(version.id);
      setError('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setLoading(false);
    }
  }

  async function remove(version: SceneVersion) {
    setLoading(true);
    try {
      await deleteSceneVersion(scene.id, version.id);
      const saved = await listSceneVersions(scene.id);
      setVersions(saved);
      setSelectedId((current) => (saved.some((item) => item.id === current) ? current : saved.at(-1)?.id));
      setError('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setLoading(false);
    }
  }

  async function clear() {
    if (!window.confirm('Delete all saved versions for this scene and their retained media?')) return;
    setLoading(true);
    try {
      await clearSceneVersions(scene.id);
      setVersions([]);
      setSelectedId(undefined);
      setError('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Button size="compact-xs" variant="default" onClick={() => setOpened(true)}>
        Scene history
      </Button>
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title={`Scene history · ${scene.name}`}
        size="lg"
      >
        <Stack gap="sm">
          <Text size="sm">
            Save up to {maxSceneVersions} complete versions for this scene. Saved versions include private
            copies of its image/video and narration so restoring still works after the original changes.
          </Text>
          <Group>
            <Button onClick={() => void save()} loading={loading} disabled={loading}>
              Save current version
            </Button>
            <Button
              variant="default"
              color="red"
              onClick={() => void clear()}
              disabled={loading || !versions.length}
            >
              Clear history and media
            </Button>
          </Group>
          {error && (
            <Alert color="red" role="alert" title="Scene history">
              {error}
            </Alert>
          )}
          {!versions.length && !loading && <Text size="sm">No saved versions yet.</Text>}
          {versions.map((version, index) => (
            <div className="scene-version" key={version.id}>
              <Group justify="space-between">
                <Button
                  variant={selectedId === version.id ? 'light' : 'subtle'}
                  onClick={() => setSelectedId(version.id)}
                >
                  Version {index + 1} · {new Date(version.savedAt).toLocaleString()}
                </Button>
                <Group gap="xs">
                  <Button
                    size="compact-xs"
                    disabled={loading}
                    onClick={() => {
                      if (
                        window.confirm('Restore this complete scene version? Use Project > Undo to reverse.')
                      ) {
                        restore(version.scene);
                        setOpened(false);
                      }
                    }}
                  >
                    Restore
                  </Button>
                  <Button
                    size="compact-xs"
                    color="red"
                    variant="subtle"
                    disabled={loading}
                    onClick={() => void remove(version)}
                  >
                    Delete
                  </Button>
                </Group>
              </Group>
            </div>
          ))}
          {selected && (
            <Stack gap={4}>
              <Text fw={600}>Saved version compared with current scene</Text>
              {(
                [
                  ['Narration', selected.scene.narration, scene.narration],
                  ['Visual prompt', selected.scene.imagePrompt ?? '', scene.imagePrompt ?? ''],
                  ['Visual asset', mediaName(selected.scene), mediaName(scene)],
                  ['Voice asset', voiceName(selected.scene), voiceName(scene)],
                  ['Duration', duration(selected.scene), duration(scene)],
                  ['Caption cues', captions(selected.scene), captions(scene)],
                ] as const
              ).map(([label, savedValue, currentValue]) => (
                <div className="scene-version-diff" key={label}>
                  <Text size="xs" fw={600}>
                    {label}
                  </Text>
                  <Text size="xs" className="scene-version-value">
                    Saved: {savedValue || '(empty)'}
                  </Text>
                  <Text size="xs" className="scene-version-value">
                    Current: {currentValue || '(empty)'}
                  </Text>
                </div>
              ))}
            </Stack>
          )}
        </Stack>
      </Modal>
    </>
  );
}
