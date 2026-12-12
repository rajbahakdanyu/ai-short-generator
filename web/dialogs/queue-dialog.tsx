import {Alert, Button, Group, Modal, Stack, Text} from '@mantine/core';
import {useCallback, useEffect, useState} from 'react';
import {errorMessage} from '../../src/errors.ts';
import {getJson, post} from '../api.ts';

type QueueEntry = {
  id: string;
  position: number;
  kind?: 'paid' | 'local' | 'render' | 'export';
  requiresCredentials: boolean;
  startedAt: number;
};

export function QueueDialog({
  opened,
  close,
  reenterCredentials,
}: {
  opened: boolean;
  close: () => void;
  reenterCredentials: (id: string) => void;
}) {
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setQueue(await getJson<QueueEntry[]>('queue'));
      setError('');
    } catch (problem) {
      setError(errorMessage(problem));
    }
  }, []);

  useEffect(() => {
    if (!opened) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1500);
    return () => window.clearInterval(timer);
  }, [opened, refresh]);

  async function update(operation: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await operation();
      await refresh();
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal opened={opened} onClose={close} title="Job queue" size="lg">
      <Stack gap="sm">
        <Text size="sm">
          Jobs run one at a time. Queued work survives a Studio restart; paid jobs require credentials again.
        </Text>
        {error && <Alert color="red">{error}</Alert>}
        {!queue.length && <Text c="dimmed">No jobs are waiting in the queue.</Text>}
        {queue.map((entry) => (
          <div className="narration-actions" key={entry.id}>
            <div>
              <strong>
                {entry.position + 1}.{' '}
                {entry.kind === 'paid'
                  ? 'Paid generation'
                  : entry.kind === 'local'
                    ? 'Local generation'
                    : entry.kind === 'render'
                      ? 'Video render'
                      : 'Video export'}
              </strong>
              <div>{entry.requiresCredentials ? 'Re-enter provider credentials to resume' : 'Waiting'}</div>
            </div>
            {entry.requiresCredentials && (
              <Button size="compact-sm" disabled={busy} onClick={() => reenterCredentials(entry.id)}>
                Re-enter credentials
              </Button>
            )}
            <Group gap={4}>
              <Button
                size="compact-sm"
                variant="default"
                aria-label={`Move job ${entry.position + 1} up`}
                disabled={busy || entry.position === 0}
                onClick={() =>
                  void update(() => post('queue/reorder', {id: entry.id, position: entry.position - 1}))
                }
              >
                Up
              </Button>
              <Button
                size="compact-sm"
                variant="default"
                aria-label={`Move job ${entry.position + 1} down`}
                disabled={busy || entry.position === queue.length - 1}
                onClick={() =>
                  void update(() => post('queue/reorder', {id: entry.id, position: entry.position + 1}))
                }
              >
                Down
              </Button>
              <Button
                size="compact-sm"
                color="red"
                variant="subtle"
                disabled={busy}
                onClick={() => void update(() => post(`jobs/${entry.id}/cancel`))}
              >
                Cancel
              </Button>
            </Group>
          </div>
        ))}
      </Stack>
    </Modal>
  );
}
