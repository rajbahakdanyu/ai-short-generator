import {Select, Slider, Stack, Text} from '@mantine/core';
import {
  type ExportQuality,
  exportPresetNames,
  exportPresets,
  exportResolutions,
  maxExportCrf,
  minExportCrf,
  resolveExportQuality,
} from '../../src/export-quality.ts';
import type {AspectRatio} from '../../src/scene-layout.ts';

export function ExportQualitySettings({
  value,
  aspectRatio,
  change,
}: {
  value?: ExportQuality;
  aspectRatio?: AspectRatio;
  change: (value: ExportQuality) => void;
}) {
  const {width, height, crf, resolution} = resolveExportQuality(aspectRatio, value);
  const options = exportPresetNames.map((preset) => {
    const dimensions = resolveExportQuality(aspectRatio, {preset});
    return {
      value: preset,
      label: `${exportPresets[preset].label} (${dimensions.width} × ${dimensions.height}, CRF ${dimensions.crf})`,
    };
  });
  return (
    <Stack gap="xs" mx="md" mt="sm">
      <Select
        label="Export quality"
        description={`${width} × ${height} · H.264 / AAC · CRF ${crf}. Applies to MP4 only.`}
        data={[...options, {value: 'custom', label: 'Custom (advanced)'}]}
        allowDeselect={false}
        value={value?.preset ?? 'standard'}
        onChange={(preset) => {
          if (preset === 'custom') {
            change({preset, resolution, crf});
          } else {
            const name = exportPresetNames.find((name) => name === preset);
            if (name) change({preset: name});
          }
        }}
      />
      {value?.preset === 'custom' && (
        <>
          <Select
            label="Export short edge"
            data={exportResolutions.map((size) => ({value: String(size), label: `${size} pixels`}))}
            allowDeselect={false}
            value={String(value.resolution)}
            onChange={(selected) => {
              const resolution = exportResolutions.find((size) => String(size) === selected);
              if (resolution) change({...value, resolution});
            }}
          />
          <Text size="sm">H.264 CRF: {crf}. Lower values retain more detail.</Text>
          <Slider
            thumbLabel="H.264 CRF"
            min={minExportCrf}
            max={maxExportCrf}
            value={value.crf}
            onChange={(crf) => change({...value, crf})}
          />
        </>
      )}
    </Stack>
  );
}
