import {Alert, Badge, Button, Group, Modal, Stack, Text} from '@mantine/core';
import {RefreshCw} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import type {Diagnostic} from '../../server/diagnostics.ts';
import {errorMessage} from '../../src/errors.ts';
import type {localSettings} from '../../src/local-settings.ts';
import {post} from '../api.ts';

type Settings = ReturnType<typeof localSettings.parse>;
type Report = {checkedAt: string; checks: Diagnostic[]};

const statusLabel: Record<Diagnostic['status'], string> = {
  ready: 'Ready',
  missing: 'Missing',
  error: 'Check failed',
  'not-required': 'Not required',
};
const statusColor: Record<Diagnostic['status'], string> = {
  ready: 'green',
  missing: 'orange',
  error: 'red',
  'not-required': 'gray',
};

export function DiagnosticsDialog({
  opened,
  close,
  settings,
}: {
  opened: boolean;
  close: () => void;
  settings: Settings;
}) {
  const [checks, setChecks] = useState<Diagnostic[]>([]);
  const [checkedAt, setCheckedAt] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const runChecks = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await post('diagnostics', settings);
      const report = (await response.json()) as Report;
      setChecks(report.checks);
      setCheckedAt(report.checkedAt);
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setLoading(false);
    }
  }, [settings]);

  useEffect(() => {
    if (opened) void runChecks();
  }, [opened, runChecks]);

  return (
    <Modal opened={opened} onClose={close} title="System diagnostics" size="lg">
      <Stack gap="md">
        <Alert color="blue">
          Checks are read-only. They never install packages, download models, change settings, or contact paid
          providers. Review any suggested setup action and confirm it yourself before running it.
        </Alert>
        <Group justify="space-between">
          <Text size="sm" c="dimmed">
            {checkedAt
              ? `Last checked ${new Date(checkedAt).toLocaleString()}`
              : 'Checking Studio dependencies…'}
          </Text>
          <Button
            variant="default"
            leftSection={<RefreshCw size={15} />}
            loading={loading}
            onClick={() => void runChecks()}
          >
            Run checks again
          </Button>
        </Group>
        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}
        {checks.map((check) => (
          <div key={check.id}>
            <Group justify="space-between" mb={4}>
              <Text fw={600} size="sm">
                {check.label}
              </Text>
              <Badge color={statusColor[check.status]} variant="light">
                {statusLabel[check.status]}
              </Badge>
            </Group>
            <Text size="xs" c="dimmed">
              {check.category}
            </Text>
            <Text size="sm">{check.detail}</Text>
            {check.guidance && (
              <Text size="sm" c="dimmed">
                {check.guidance}
              </Text>
            )}
          </div>
        ))}
      </Stack>
    </Modal>
  );
}
