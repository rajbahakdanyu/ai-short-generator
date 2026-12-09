import {ActionIcon, Alert, Box, Button, Group, Modal, Stack, Text, Textarea, TextInput} from '@mantine/core';
import {Plus, Speech, Trash2} from 'lucide-react';
import {useState} from 'react';
import {narrationText} from '../../src/project.ts';
import {
  applyPronunciations,
  maxPronunciationAlias,
  maxPronunciations,
  maxPronunciationText,
  type Pronunciation,
  pronunciationsSchema,
} from '../../src/pronunciation.ts';
import type {Draft} from '../model.ts';
import {withPronunciations} from '../scene-state.ts';

export function PronunciationSettings({
  draft,
  selectedId,
  setDraft,
}: {
  draft: Draft;
  selectedId: string;
  setDraft: (update: (draft: Draft) => Draft) => void;
}) {
  const [opened, setOpened] = useState(false);
  const [rows, setRows] = useState<(Pronunciation & {id: string})[]>([]);
  const validation = pronunciationsSchema.safeParse(rows);
  const next = validation.success ? validation.data : undefined;
  const affected = next
    ? draft.scenes.filter(
        (scene) =>
          applyPronunciations(scene.narration, draft.pronunciations) !==
          applyPronunciations(scene.narration, next),
      )
    : [];
  const recordings = affected.filter((scene) => scene.voice).length;
  const oversized =
    next !== undefined &&
    draft.scenes.some(
      (scene) =>
        scene.narration.trim() &&
        !narrationText.safeParse(applyPronunciations(scene.narration, next)).success,
    );
  const selected = draft.scenes.find((scene) => scene.id === selectedId);
  function update(id: string, patch: Partial<Pronunciation>) {
    setRows((current) => current.map((row) => (row.id === id ? {...row, ...patch} : row)));
  }
  return (
    <>
      <Box mx="md" mb="md">
        <Button
          fullWidth
          size="compact-xs"
          variant="subtle"
          leftSection={<Speech size={15} />}
          aria-label="Pronunciation dictionary"
          onClick={() => {
            setRows((draft.pronunciations ?? []).map((entry) => ({...entry, id: crypto.randomUUID()})));
            setOpened(true);
          }}
        >
          Pronunciations{draft.pronunciations?.length ? ` (${draft.pronunciations.length})` : ''}
        </Button>
      </Box>
      <Modal opened={opened} onClose={() => setOpened(false)} title="Pronunciation dictionary" size="lg">
        <Stack gap="md">
          <Text size="sm">
            Keep the written narration, but say a word or phrase differently. For example, write SQL and say
            sequel. Matches ignore case and use whole terms; the leftmost, longest matching phrase wins.
          </Text>
          {rows.map((row, index) => (
            <Group key={row.id} align="end" wrap="nowrap" gap="xs">
              <TextInput
                label={`Written text ${index + 1}`}
                placeholder="SQL"
                value={row.text}
                maxLength={maxPronunciationText}
                flex={1}
                miw={0}
                onChange={(event) => update(row.id, {text: event.currentTarget.value})}
              />
              <TextInput
                label={`Say as ${index + 1}`}
                placeholder="sequel"
                value={row.sayAs}
                maxLength={maxPronunciationAlias}
                flex={1}
                miw={0}
                onChange={(event) => update(row.id, {sayAs: event.currentTarget.value})}
              />
              <ActionIcon
                variant="subtle"
                color="red"
                aria-label={`Remove pronunciation ${index + 1}`}
                onClick={() => setRows((current) => current.filter((entry) => entry.id !== row.id))}
              >
                <Trash2 size={16} />
              </ActionIcon>
            </Group>
          ))}
          <Button
            variant="default"
            leftSection={<Plus size={15} />}
            disabled={rows.length >= maxPronunciations}
            onClick={() => setRows((current) => [...current, {id: crypto.randomUUID(), text: '', sayAs: ''}])}
          >
            Add pronunciation
          </Button>
          {!validation.success && (
            <Alert color="red" title="Check dictionary entries">
              {validation.error.issues[0]?.message}
            </Alert>
          )}
          {oversized && (
            <Alert color="red">
              Spoken narration must fit 4,000 characters per scene, including pronunciation overrides.
            </Alert>
          )}
          {next && !oversized && selected && (
            <Textarea
              label="Spoken preview for the selected scene"
              value={applyPronunciations(selected.narration, next)}
              readOnly
              autosize
              minRows={2}
              maxRows={4}
            />
          )}
          {recordings > 0 && (
            <Alert color="yellow" title={`${recordings} existing recording(s) will become out of date`}>
              Regenerate voice or export to use the selected local Kokoro voices. Custom caption edits will be
              replaced with captions from the written narration. Existing recordings are kept in the draft
              until replaced; Project &gt; Undo restores the previous draft.
            </Alert>
          )}
          <Text size="xs" c="dimmed">
            Up to {maxPronunciations} entries. Aliases are plain text, not IPA or SSML; pronunciation still
            depends on the speech provider. Matching does not change your written script.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setOpened(false)}>
              Cancel
            </Button>
            <Button
              disabled={!validation.success || oversized}
              onClick={() => {
                if (validation.success && !oversized) {
                  setDraft((current) => withPronunciations(current, validation.data));
                  setOpened(false);
                }
              }}
            >
              Apply pronunciations
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
