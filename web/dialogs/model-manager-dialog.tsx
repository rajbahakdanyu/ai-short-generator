import {Alert, Anchor, Badge, Button, Checkbox, Group, Modal, Progress, Stack, Text} from '@mantine/core';
import {useCallback, useEffect, useState} from 'react';
import type {inspectManagedModels} from '../../server/model-manager.ts';
import {errorMessage} from '../../src/errors.ts';
import type {localSettings} from '../../src/local-settings.ts';
import {getJson, post, remove} from '../api.ts';

type Settings = ReturnType<typeof localSettings.parse>;
type ModelInfo = Awaited<ReturnType<typeof inspectManagedModels>>[number];
type DownloadState = {
  status: 'downloading' | 'complete' | 'failed' | 'cancelled';
  totalBytes: number;
  transferredBytes: number;
  error?: string;
};
type ModelReport = {models: ModelInfo[]; downloads: Record<string, DownloadState>};

function formatBytes(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function statusLabel(status: ModelInfo['status']) {
  if (status === 'present') return 'Files present';
  if (status === 'partial') return 'Partially installed';
  if (status === 'modified') return 'Review existing files';
  if (status === 'symlink') return 'Symlink detected';
  return 'Not installed';
}

function statusColor(status: ModelInfo['status']) {
  if (status === 'present') return 'green';
  if (status === 'partial') return 'yellow';
  if (status === 'modified' || status === 'symlink') return 'red';
  return 'gray';
}

export function ModelManagerDialog({
  opened,
  close,
  settings,
  busy,
}: {
  opened: boolean;
  close: () => void;
  settings: Settings;
  busy: boolean;
}) {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [downloads, setDownloads] = useState<Record<string, DownloadState>>({});
  const [accepted, setAccepted] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{color: 'green' | 'yellow'; text: string}>();

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const report = await post('models', settings).then(
        (response) => response.json() as Promise<ModelReport>,
      );
      setModels(report.models);
      setDownloads(report.downloads);
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setLoading(false);
    }
  }, [settings]);

  useEffect(() => {
    if (opened) void refresh();
  }, [opened, refresh]);

  const hasActiveDownload = Object.values(downloads).some((download) => download.status === 'downloading');
  const actionsBusy = busy || hasActiveDownload;
  useEffect(() => {
    if (!opened || !hasActiveDownload) return;
    const timer = setInterval(() => {
      void getJson<Record<string, DownloadState>>('models/downloads')
        .then((next) => {
          setDownloads(next);
          if (!Object.values(next).some((download) => download.status === 'downloading')) void refresh();
        })
        .catch((problem: unknown) => setError(errorMessage(problem)));
    }, 1000);
    return () => clearInterval(timer);
  }, [opened, hasActiveDownload, refresh]);

  async function install(model: ModelInfo) {
    setWorking(model.id);
    setError('');
    setNotice(undefined);
    try {
      await post(`models/${model.id}/install`, {licenseAccepted: accepted[model.id] === true});
      await refresh();
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setWorking('');
    }
  }

  async function cancelDownload(model: ModelInfo) {
    setWorking(model.id);
    setError('');
    try {
      await post(`models/${model.id}/cancel`, {});
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setWorking('');
    }
  }

  async function removeModel(model: ModelInfo) {
    const usage = model.configured.length
      ? ` It is currently configured for ${model.configured.join(' and ')}.`
      : '';
    const confirmation = `Remove the verified managed files for ${model.name}? Unrecognized or modified files will be kept.${usage}`;
    if (!window.confirm(confirmation)) return;
    setWorking(model.id);
    setError('');
    setNotice(undefined);
    try {
      const result = await remove(`models/${model.id}`, {
        settings,
        confirmUsage: model.configured.length > 0,
      }).then((response) => response.json() as Promise<{removed: string[]; kept: string[]}>);
      const removed =
        result.removed.length > 0
          ? `Removed ${result.removed.length} verified file${result.removed.length === 1 ? '' : 's'}.`
          : 'No verified managed files were removed.';
      const kept = result.kept.length ? ` Kept unverified or unsafe paths: ${result.kept.join(', ')}.` : '';
      setNotice({color: result.kept.length ? 'yellow' : 'green', text: `${removed}${kept}`});
      await refresh();
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setWorking('');
    }
  }

  return (
    <Modal opened={opened} onClose={close} title="Model manager" size="xl">
      <Stack gap="md">
        <Alert color="blue">
          Review each model's source and licence before installing. Nothing downloads until you accept its
          terms and choose Verify / install. Downloads are pinned to specific revisions and checked against
          published integrity metadata. Removing a model only removes files that still match those pinned
          checksums.
        </Alert>
        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}
        {notice && <Alert color={notice.color}>{notice.text}</Alert>}
        <Group justify="space-between">
          <Text size="sm" c="dimmed">
            Model files are stored in the project's managed local model folders. Unknown files are not cleaned
            up.
          </Text>
          <Button variant="default" loading={loading} onClick={() => void refresh()}>
            Refresh
          </Button>
        </Group>
        {models.map((model) => {
          const download = downloads[model.id];
          const isDownloading = download?.status === 'downloading';
          const progress = download
            ? Math.min(100, (download.transferredBytes / Math.max(1, download.totalBytes)) * 100)
            : 0;
          return (
            <section key={model.id} className="provider-block">
              <Group justify="space-between" align="flex-start">
                <div>
                  <Text fw={650}>{model.name}</Text>
                  <Text size="sm" c="dimmed">
                    {model.capability} · {formatBytes(model.expectedBytes)} download
                  </Text>
                </div>
                <Badge color={statusColor(model.status)} variant="light">
                  {statusLabel(model.status)}
                </Badge>
              </Group>
              <Text size="sm" mt="xs">
                {model.provenance}
              </Text>
              <Text size="sm">
                Licence:{' '}
                <Anchor href={model.licenseUrl} target="_blank" rel="noreferrer">
                  {model.license}
                </Anchor>
              </Text>
              <Text size="sm">
                Source:{' '}
                <Anchor href={model.source} target="_blank" rel="noreferrer">
                  {model.source}
                </Anchor>
              </Text>
              <Text size="xs" c="dimmed">
                Pinned revision: {model.revision}
              </Text>
              <Text size="sm" c={model.configured.length ? 'orange' : 'dimmed'}>
                {model.configured.length
                  ? `Currently used by ${model.configured.join(' and ')}.`
                  : 'Not selected in the current local model settings.'}
              </Text>
              <Text size="xs" c="dimmed">
                {formatBytes(model.installedBytes)} on disk · {model.files.length} pinned file
                {model.files.length === 1 ? '' : 's'}. Existing files are checksum-verified during
                install/removal.
              </Text>
              {model.status === 'modified' && (
                <Alert color="yellow" mt="xs">
                  One or more paths contain a file with an unexpected size or type. The manager will not
                  overwrite or remove those files.
                </Alert>
              )}
              {model.status === 'symlink' && (
                <Alert color="yellow" mt="xs">
                  A model path is a symlink. The manager will not follow, overwrite, or remove it.
                </Alert>
              )}
              {download?.status === 'downloading' && (
                <Stack gap={4} mt="xs">
                  <Text size="sm">
                    Downloading: {formatBytes(download.transferredBytes)} of{' '}
                    {formatBytes(download.totalBytes)}
                  </Text>
                  <Progress value={progress} />
                </Stack>
              )}
              {download?.status === 'failed' || download?.status === 'cancelled' ? (
                <Text size="sm" c={download.status === 'failed' ? 'red' : 'dimmed'}>
                  {download.error}
                </Text>
              ) : null}
              <Checkbox
                mt="sm"
                label={`I have reviewed the ${model.license} and will comply with its terms.`}
                checked={accepted[model.id] === true}
                onChange={(event) =>
                  setAccepted((current) => ({...current, [model.id]: event.currentTarget.checked}))
                }
              />
              <Group mt="sm">
                {isDownloading ? (
                  <Button
                    color="red"
                    variant="light"
                    loading={working === model.id}
                    onClick={() => void cancelDownload(model)}
                  >
                    Cancel download
                  </Button>
                ) : (
                  <Button
                    loading={working === model.id}
                    disabled={actionsBusy || !accepted[model.id]}
                    onClick={() => void install(model)}
                  >
                    Verify / install
                  </Button>
                )}
                <Button
                  color="red"
                  variant="light"
                  disabled={actionsBusy || isDownloading || model.installedBytes === 0}
                  loading={working === model.id}
                  onClick={() => void removeModel(model)}
                >
                  Remove verified files
                </Button>
              </Group>
            </section>
          );
        })}
      </Stack>
    </Modal>
  );
}
