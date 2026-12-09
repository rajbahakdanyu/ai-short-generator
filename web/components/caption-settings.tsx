import {Box, Button, ColorInput, Select, Slider, Stack, Text} from '@mantine/core';
import {ChevronDown} from 'lucide-react';
import {
  type CaptionStyle,
  captionFont,
  captionPosition,
  captionPreset,
  resolveCaptionStyle,
} from '../../src/caption-style.ts';

export function CaptionSettings({
  value,
  change,
}: {
  value?: CaptionStyle;
  change: (style: CaptionStyle | undefined) => void;
}) {
  const look = resolveCaptionStyle(value);
  const update = (patch: CaptionStyle) => change({...value, ...patch});
  return (
    <Box component="details" className="caption-panel" mx="md" mb="md">
      <summary>
        Caption appearance <ChevronDown size={13} />
      </summary>
      <Stack gap="sm" mt="sm">
        <Text size="xs" c="dimmed">
          Applies to all scenes in preview and export. Subtitle files keep plain text. Choosing a preset
          resets the overrides below.
        </Text>
        <Select
          label="Caption preset"
          value={look.preset}
          allowDeselect={false}
          data={[
            {value: 'classic', label: 'Classic (original)'},
            {value: 'documentary', label: 'Documentary'},
            {value: 'bold', label: 'Bold social'},
            {value: 'minimal', label: 'Minimal subtitles'},
          ]}
          onChange={(preset) => change({preset: captionPreset.parse(preset)})}
        />
        {look.preset === 'classic' && (
          <Text size="xs" c="dimmed">
            Classic emphasises the opening scene. Setting a size or text colour overrides that emphasis.
          </Text>
        )}
        <Select
          label="Caption font"
          value={look.fontFamily}
          allowDeselect={false}
          data={[
            {value: 'sans', label: 'Sans serif'},
            {value: 'serif', label: 'Serif'},
            {value: 'mono', label: 'Monospace'},
          ]}
          onChange={(fontFamily) => update({fontFamily: captionFont.parse(fontFamily)})}
        />
        <div>
          <Text size="xs">Font size: {look.fontSize}px</Text>
          <Slider
            thumbLabel="Caption font size"
            min={28}
            max={120}
            value={look.fontSize}
            onChange={(fontSize) => update({fontSize})}
          />
        </div>
        <ColorInput
          label="Caption text colour"
          format="hex"
          disallowInput
          withEyeDropper={false}
          value={look.color}
          onChange={(color) => update({color})}
          swatches={['#ffffff', '#ffdfa0', '#ffdf00', '#a3e635', '#000000']}
        />
        <div>
          <Text size="xs">Outline: {look.outlineWidth}px</Text>
          <Slider
            thumbLabel="Caption outline width"
            min={0}
            max={8}
            step={0.5}
            value={look.outlineWidth}
            onChange={(outlineWidth) => update({outlineWidth})}
          />
        </div>
        <ColorInput
          label="Caption outline colour"
          format="hex"
          disallowInput
          withEyeDropper={false}
          value={look.outlineColor}
          onChange={(outlineColor) => update({outlineColor})}
          swatches={['#03050c', '#000000', '#ffffff']}
        />
        <Select
          label="Caption position"
          value={look.position}
          allowDeselect={false}
          data={[
            {value: 'bottom', label: 'Bottom'},
            {value: 'middle', label: 'Middle'},
            {value: 'top', label: 'Top'},
          ]}
          onChange={(position) => update({position: captionPosition.parse(position)})}
        />
        {look.position !== 'middle' && (
          <div>
            <Text size="xs">
              Distance from {look.position} edge: {look.edgeOffset}px
            </Text>
            <Slider
              thumbLabel="Caption edge distance"
              min={0}
              max={800}
              step={1}
              value={look.edgeOffset}
              onChange={(edgeOffset) => update({edgeOffset})}
            />
          </div>
        )}
        <Text size="xs" c="dimmed">
          Font sizes use the 1080 x 1920 output canvas. Fonts use system fallbacks; no downloads are needed.
          Review custom colours against each scene.
        </Text>
        <Button size="compact-xs" variant="subtle" onClick={() => change(undefined)}>
          Reset caption appearance
        </Button>
      </Stack>
    </Box>
  );
}
