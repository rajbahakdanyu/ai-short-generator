import {
  Alert,
  Button,
  Checkbox,
  Group,
  Modal,
  NativeSelect,
  NumberInput,
  Tabs,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import {useEffect, useState} from 'react';
import type {HardwareSuggestion} from '../../server/hardware.ts';
import type {TimeEstimate} from '../../server/timing.ts';
import {errorMessage} from '../../src/errors.ts';
import {kokoroVoices} from '../../src/kokoro-voices.ts';
import {localModelDefaults} from '../../src/local-settings.ts';
import {storyTemplateOptions, storyTemplateSchema} from '../../src/story-templates.ts';
import {getJson, post} from '../api.ts';
import type {LocalGeneration} from '../local-generation-state.ts';

type Settings = LocalGeneration['settings'];
type SetSettings = LocalGeneration['setSettings'];

const voiceOptions = Object.entries(kokoroVoices).map(([value, label]) => ({value, label}));
const formatOptions = [
  {value: 'illustrated', label: 'Illustrated Short'},
  {value: 'animated', label: 'Animated explainer · moving diagrams'},
];
const audienceOptions = [
  {value: 'general', label: 'General audience'},
  {value: 'beginner', label: 'Beginner'},
  {value: 'intermediate', label: 'Intermediate'},
];
const presetOptions = [
  {value: 'turbo', label: 'SD-Turbo'},
  {value: 'standard', label: 'Standard Stable Diffusion'},
  {value: 'sdxl', label: 'Standard SDXL'},
];

function ModelInput({
  field,
  label,
  settings,
  setSettings,
}: {
  field: keyof typeof localModelDefaults;
  label: string;
  settings: Settings;
  setSettings: SetSettings;
}) {
  return (
    <TextInput
      label={label}
      placeholder={localModelDefaults[field]}
      value={settings[field] ?? localModelDefaults[field]}
      onChange={(event) => setSettings({...settings, [field]: event.currentTarget.value})}
      onBlur={() => {
        if (!settings[field]?.trim()) setSettings({...settings, [field]: localModelDefaults[field]});
      }}
    />
  );
}

function ShortSettings({local, busy}: {local: LocalGeneration; busy: boolean}) {
  const {settings, setSettings, topic, sourceMaterial, factChecked, quickDraft} = local;
  const [timing, setTiming] = useState<{key: string; estimate?: TimeEstimate; warning?: string}>();
  const [timingError, setTimingError] = useState<{key: string; message: string}>();
  const [checkingTiming, setCheckingTiming] = useState(false);
  const illustrated = settings.format !== 'animated' && !quickDraft;
  const disabled = !topic.trim() || !factChecked || (illustrated && !settings.style.trim()) || busy;
  const selectedPreset = presetOptions.find(({value}) => value === settings.imagePreset)?.label;
  const timingSettings = quickDraft ? {...settings, format: 'animated' as const} : settings;
  const timingInput = {
    mode: 'direct' as const,
    settings: timingSettings,
    forceRegenerate: local.forceRegenerate,
  };
  const timingKey = JSON.stringify(timingInput);
  const currentTiming = timing?.key === timingKey ? timing : undefined;
  const currentTimingError = timingError?.key === timingKey ? timingError.message : undefined;

  async function estimateTime() {
    setCheckingTiming(true);
    setTimingError(undefined);
    try {
      const response = await post('timing-estimate', timingInput);
      setTiming({key: timingKey, ...(await response.json())});
    } catch (problem) {
      setTimingError({key: timingKey, message: errorMessage(problem)});
    } finally {
      setCheckingTiming(false);
    }
  }

  return (
    <div className="local-short-form">
      <NativeSelect
        label="Video format"
        description={
          quickDraft
            ? 'Quick draft uses animated diagrams; upgrading converts them to illustrations.'
            : undefined
        }
        disabled={quickDraft}
        data={formatOptions}
        value={settings.format ?? 'illustrated'}
        onChange={(event) =>
          setSettings({...settings, format: event.currentTarget.value as Settings['format']})
        }
      />
      <Checkbox
        label="Quick draft"
        description="Use animated diagrams and a compact 540p preview first. Upgrade after review to generate illustrations and a Standard 1080p render."
        checked={quickDraft}
        onChange={(event) => local.setQuickDraft(event.currentTarget.checked)}
      />
      <Textarea
        label="Topic"
        value={topic}
        maxLength={500}
        placeholder="How do fireflies glow?"
        onChange={(event) => local.setTopic(event.currentTarget.value)}
      />
      <Textarea
        label="Source passages and links"
        description="Optional. Paste evidence for the script; URLs are not fetched."
        maxLength={8000}
        value={sourceMaterial}
        onChange={(event) => local.setSourceMaterial(event.currentTarget.value)}
      />
      <div className="generation-pair">
        <NativeSelect
          label="Scenes"
          data={['1', '2', '3', '4', '5', '6']}
          value={settings.scenes}
          onChange={(event) => setSettings({...settings, scenes: Number(event.currentTarget.value)})}
        />
        <NumberInput
          label="Target duration (seconds)"
          min={15}
          max={180}
          value={settings.targetDurationSeconds ?? 45}
          onChange={(value) =>
            setSettings({...settings, targetDurationSeconds: typeof value === 'number' ? value : 45})
          }
        />
      </div>
      <NativeSelect
        label="Story structure"
        data={storyTemplateOptions}
        value={settings.storyTemplate ?? 'question'}
        onChange={(event) => {
          const parsed = storyTemplateSchema.safeParse(event.currentTarget.value);
          if (parsed.success) setSettings({...settings, storyTemplate: parsed.data});
        }}
      />
      <Textarea
        label="Edit the story beats"
        description="Optional. These beats guide new storyboards; they never overwrite a reviewed storyboard."
        maxLength={1000}
        value={settings.storyBeats ?? ''}
        onChange={(event) => {
          const storyBeats = event.currentTarget.value;
          setSettings({...settings, storyBeats: storyBeats.trim() ? storyBeats : undefined});
        }}
      />
      <div className="generation-pair">
        <NativeSelect
          label="Narrator"
          data={voiceOptions}
          value={settings.voice}
          onChange={(event) =>
            setSettings({...settings, voice: event.currentTarget.value as Settings['voice']})
          }
        />
        <NativeSelect
          label="Audience"
          data={audienceOptions}
          value={settings.audience ?? 'general'}
          onChange={(event) =>
            setSettings({...settings, audience: event.currentTarget.value as Settings['audience']})
          }
        />
      </div>
      {illustrated && (
        <TextInput
          label="Illustration style"
          maxLength={150}
          value={settings.style}
          onChange={(event) => setSettings({...settings, style: event.currentTarget.value})}
        />
      )}
      <Checkbox
        label="Force regenerate local media"
        description="Bypass the shared generation cache. Completed stages in this job can still resume after interruption."
        checked={local.forceRegenerate}
        onChange={(event) => local.setForceRegenerate(event.currentTarget.checked)}
      />
      <Checkbox
        label="I will fact-check the generated narration before publishing"
        description="Local models can state incorrect facts. Studio does not verify claims."
        checked={factChecked}
        onChange={(event) => local.setFactChecked(event.currentTarget.checked)}
      />
      <Alert color="blue" title="Preflight · local models only">
        {quickDraft && (
          <Text size="sm">
            Quick draft skips image-model generation and renders at Compact 540p. Upgrading the reviewed
            storyboard later replaces its diagrams with {selectedPreset ?? 'configured-model'} illustrations,
            reuses narration, and renders at Standard 1080p. This uses additional local compute and storage,
            with no paid provider requests.
          </Text>
        )}
        <Text size="sm">
          Create storyboard: 1 local script generation; no media or MP4 is generated yet. Skip review: 1
          script generation, {settings.scenes} scene{settings.scenes === 1 ? '' : 's'} of{' '}
          {illustrated ? 'local illustrations' : 'moving diagrams'}, {settings.scenes} local narration
          synthesis operation{settings.scenes === 1 ? '' : 's'}, then a local {quickDraft ? '540p' : 'MP4'}{' '}
          render.
        </Text>
        <Text size="sm">
          Script: {settings.scriptModel}; narration: {settings.voiceModel} with Kokoro
          {illustrated
            ? `; illustrations: ${settings.imageModel} using ${settings.imagePreset}.`
            : '; animated diagrams do not use an image model.'}
          {!local.forceRegenerate
            ? ' Matching cached scene media may be reused; exact matches are checked during generation.'
            : ' Force regenerate is on, so cached scene media will be bypassed.'}
        </Text>
        <Text size="sm">
          No paid provider requests are made. Processing time can only be estimated after matching completed
          runs; storage use is not estimated. Direct MP4 generation requires FFmpeg.
        </Text>
        <Group align="center">
          <Button
            type="button"
            size="xs"
            variant="default"
            loading={checkingTiming}
            onClick={() => void estimateTime()}
          >
            Estimate direct-generation time
          </Button>
          {currentTiming?.estimate && (
            <Text size="sm">
              Typical {(currentTiming.estimate.medianMs / 1000).toFixed(1)} s; observed range{' '}
              {(currentTiming.estimate.lowMs / 1000).toFixed(1)}-
              {(currentTiming.estimate.highMs / 1000).toFixed(1)} s across{' '}
              {currentTiming.estimate.sampleCount} matching run
              {currentTiming.estimate.sampleCount === 1 ? '' : 's'} on this hardware.
            </Text>
          )}
          {currentTiming && !currentTiming.estimate && (
            <Text size="sm">No matching completed runs are available yet.</Text>
          )}
        </Group>
        {currentTiming?.warning && (
          <Text size="sm" c="dimmed">
            {currentTiming.warning}
          </Text>
        )}
        {currentTimingError && (
          <Alert color="red" role="alert">
            {currentTimingError}
          </Alert>
        )}
      </Alert>
      <div className="generation-actions">
        <Button className="primary" disabled={disabled} onClick={() => void local.start(true)}>
          {quickDraft ? 'Create quick-draft storyboard to review' : 'Create storyboard to review'}
        </Button>
        <Button variant="default" disabled={disabled} onClick={() => void local.start(false)}>
          {quickDraft ? 'Skip review and generate quick draft' : 'Skip review and generate MP4'}
        </Button>
      </div>
    </div>
  );
}

function ModelSettings({settings, setSettings}: {settings: Settings; setSettings: SetSettings}) {
  const [hardware, setHardware] = useState<HardwareSuggestion>();
  const [hardwareError, setHardwareError] = useState('');
  const [loadingHardware, setLoadingHardware] = useState(true);
  useEffect(() => {
    let active = true;
    void getJson<HardwareSuggestion>('hardware')
      .then((suggestion) => {
        if (active) setHardware(suggestion);
      })
      .catch((problem: unknown) => {
        if (active) setHardwareError(errorMessage(problem));
      })
      .finally(() => {
        if (active) setLoadingHardware(false);
      });
    return () => {
      active = false;
    };
  }, []);
  const model = (field: keyof typeof localModelDefaults, label: string) => (
    <ModelInput field={field} label={label} settings={settings} setSettings={setSettings} />
  );
  return (
    <div className="generation-fields">
      <Alert color={hardware?.compatibility === 'documented-baseline' ? 'blue' : 'yellow'}>
        <Group justify="space-between" align="flex-start">
          <div>
            <Text fw={600}>{hardware?.title ?? 'Hardware-aware starting point'}</Text>
            {hardware && (
              <>
                <Text size="sm">
                  Detected {hardware.facts.platform}/{hardware.facts.architecture} ·{' '}
                  {hardware.facts.memoryGiB} GiB memory · {hardware.facts.logicalProcessors} logical
                  processors.
                </Text>
                <Text size="sm">{hardware.guidance}</Text>
                <Text size="sm" c="dimmed">
                  Trade-off: {hardware.tradeoff}
                </Text>
                <Text size="xs" c="dimmed">
                  {hardware.caveat} You can keep or manually change every setting below.
                </Text>
              </>
            )}
            {hardwareError && (
              <Text size="sm" c="red" role="alert">
                Could not load hardware suggestions: {hardwareError}
              </Text>
            )}
            {loadingHardware && <Text size="sm">Measuring local hardware…</Text>}
          </div>
          <Button
            variant="default"
            loading={loadingHardware}
            disabled={!hardware}
            onClick={() =>
              hardware &&
              setSettings({
                ...settings,
                ...hardware.recommendation,
              })
            }
          >
            Apply suggestion
          </Button>
        </Group>
      </Alert>
      <fieldset>
        <legend>Script</legend>
        {model('scriptModel', 'Instruction model (.gguf)')}
      </fieldset>
      <fieldset>
        <legend>Illustrations</legend>
        {model('imageModel', 'Diffusers model folder')}
        <NativeSelect
          label="Image generation preset"
          data={presetOptions}
          value={settings.imagePreset ?? 'turbo'}
          onChange={(event) =>
            setSettings({...settings, imagePreset: event.currentTarget.value as Settings['imagePreset']})
          }
        />
      </fieldset>
      <fieldset>
        <legend>Narration</legend>
        {model('voiceModel', 'Kokoro model (.onnx)')}
        {model('voiceBank', 'Voice bank (.bin)')}
      </fieldset>
    </div>
  );
}

export function LocalGenerationDialog({
  opened,
  close,
  local,
  busy,
}: {
  opened: boolean;
  close: () => void;
  local: LocalGeneration;
  busy: boolean;
}) {
  return (
    <Modal
      opened={opened}
      classNames={{body: 'local-generation-modal-body', content: 'local-generation-modal-content'}}
      onClose={close}
      title="Local generation"
      size="lg"
    >
      <Tabs value={local.tab} onChange={local.setTab}>
        <Tabs.List>
          <Tabs.Tab value="short">Short settings</Tabs.Tab>
          <Tabs.Tab value="models">Local models</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="short">
          <ShortSettings local={local} busy={busy} />
        </Tabs.Panel>
        <Tabs.Panel value="models">
          <ModelSettings settings={local.settings} setSettings={local.setSettings} />
        </Tabs.Panel>
      </Tabs>
    </Modal>
  );
}
