import {ActionIcon, Button, Popover, Slider, Stack, Switch, Text} from '@mantine/core';
import {ScanLine} from 'lucide-react';
import {type PlaybackProps, Short} from '../../src/composition.tsx';

const sides = ['top', 'right', 'bottom', 'left'] as const;
export type SafeAreaMargins = Record<(typeof sides)[number], number>;
export const suggestedSafeArea: SafeAreaMargins = {top: 10, right: 15, bottom: 20, left: 6};
export type PreviewCompositionProps = PlaybackProps & {safeArea?: SafeAreaMargins};

// Keep guides in the browser-only wrapper, not the composition used for export.
export function PreviewComposition({safeArea, ...props}: PreviewCompositionProps) {
  return (
    <>
      <Short {...props} />
      {safeArea && (
        <div className="safe-area-overlay" aria-hidden>
          <div
            data-safe-area-guide
            className="safe-area-frame"
            style={{
              top: `${safeArea.top}%`,
              right: `${safeArea.right}%`,
              bottom: `${safeArea.bottom}%`,
              left: `${safeArea.left}%`,
            }}
          >
            <span>Safe area</span>
          </div>
        </div>
      )}
    </>
  );
}

export function SafeAreaSettings({
  enabled,
  setEnabled,
  margins,
  setMargins,
}: {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  margins: SafeAreaMargins;
  setMargins: (margins: SafeAreaMargins) => void;
}) {
  return (
    <Popover width={280} position="bottom-end" shadow="md" trapFocus>
      <Popover.Target>
        <ActionIcon
          variant={enabled ? 'light' : 'subtle'}
          aria-label="Safe-area guide settings"
          title="Configure preview-only safe-area guides"
        >
          <ScanLine size={18} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="sm">
          <Switch
            label="Show safe-area guides"
            checked={enabled}
            onChange={(event) => setEnabled(event.currentTarget.checked)}
          />
          <Text size="xs" c="dimmed">
            Starting margins, not official platform limits. Check the target app's current overlays.
          </Text>
          {sides.map((side) => (
            <div key={side}>
              <Text size="xs" tt="capitalize">
                {side}: {margins[side]}%
              </Text>
              <Slider
                thumbLabel={`${side} safe-area margin`}
                thumbValueText={(value) => `${value}%`}
                label={(value) => `${value}%`}
                min={0}
                max={45}
                step={1}
                value={margins[side]}
                disabled={!enabled}
                onChange={(value) => setMargins({...margins, [side]: value})}
              />
            </div>
          ))}
          <Button size="compact-xs" variant="subtle" onClick={() => setMargins(suggestedSafeArea)}>
            Reset guide margins
          </Button>
          <Text size="xs" c="dimmed">
            Preview only, including fullscreen. Guides never appear in exports. These settings reset on
            reload.
          </Text>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
