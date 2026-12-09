import {Fieldset, NumberInput, Stack, Switch, Text} from '@mantine/core';
import type {AudioMix} from '../../src/audio-mix.ts';

export function AudioMixSettings({
  value,
  change,
}: {
  value?: AudioMix;
  change: (patch: Partial<AudioMix>) => void;
}) {
  return (
    <Fieldset legend="Audio mix" mx="md" mb="md">
      <Stack gap="sm">
        <Switch
          label="Enable audio mixing"
          checked={value?.enabled === true}
          onChange={(event) => change({enabled: event.currentTarget.checked})}
        />
        {value?.enabled && (
          <>
            <NumberInput
              label="Narration volume (%)"
              min={0}
              max={200}
              step={5}
              hideControls
              value={Math.round((value.narrationVolume ?? 1) * 100)}
              onChange={(level) => {
                if (typeof level === 'number' && level >= 0 && level <= 200)
                  change({narrationVolume: level / 100});
              }}
            />
            <Switch
              label="Duck music during speech"
              description="Lower music automatically; recover during pauses."
              checked={value.duckMusic !== false}
              onChange={(event) => change({duckMusic: event.currentTarget.checked})}
            />
            <Text size="xs" c="dimmed">
              Clipping protection is on. Preview processing takes a moment; export uses the same mix. Missing
              or outdated recordings stay silent in preview until regenerated.
            </Text>
          </>
        )}
        <Text size="xs" c="dimmed">
          Original recordings are preserved. Switch off to bypass mix processing.
        </Text>
      </Stack>
    </Fieldset>
  );
}
