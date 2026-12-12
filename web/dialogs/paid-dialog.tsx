import {
  Alert,
  Button,
  Checkbox,
  FileInput,
  Group,
  Modal,
  NumberInput,
  PasswordInput,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import {Sparkles} from 'lucide-react';
import {type Dispatch, type SetStateAction, useState} from 'react';
import {errorMessage} from '../../src/errors.ts';
import type {PaidSelection} from '../../src/providers/catalog.ts';
import {type StoryTemplate, storyTemplateOptions, storyTemplateSchema} from '../../src/story-templates.ts';
import {post} from '../api.ts';
import type {Draft, PaidInput} from '../model.ts';
import {cleanSelection, missingEndpointKey, ProviderFields, type Stage} from './provider-fields.tsx';

type PreflightStage = {
  stage: 'script' | 'visual' | 'voice';
  capability: string;
  provider: string;
  model?: string;
  endpointHost: string;
  destination: 'local' | 'remote';
  operations: number;
  timeEstimate?: {medianMs: number; lowMs: number; highMs: number; sampleCount: number};
};

type PaidPreflight = {stages: PreflightStage[]; reuse: string; timingWarning?: string};

export function PaidDialog({
  opened,
  resume,
  queuedInput,
  spendingLimit,
  draft,
  close,
  submit,
  selection,
  setSelection,
}: {
  opened: boolean;
  resume: boolean;
  queuedInput?: PaidInput;
  spendingLimit?: number;
  draft: Draft;
  close: () => void;
  submit: (input: PaidInput, track?: File) => void;
  selection: PaidSelection;
  setSelection: Dispatch<SetStateAction<PaidSelection>>;
}) {
  const [topic, setTopic] = useState(queuedInput?.topic ?? '');
  const [mode, setMode] = useState<PaidInput['mode']>(queuedInput?.mode ?? 'plan');
  const [soundtrack, setSoundtrack] = useState<File | null>(null);
  const [video, setVideo] = useState(queuedInput?.video ?? false);
  const [videoKey, setVideoKey] = useState('');
  const [storyTemplate, setStoryTemplate] = useState<StoryTemplate>(queuedInput?.storyTemplate ?? 'question');
  const [storyBeats, setStoryBeats] = useState(queuedInput?.storyBeats ?? '');
  const [sourceMaterial, setSourceMaterial] = useState(queuedInput?.sourceMaterial ?? '');
  const [artDirection, setArtDirection] = useState(queuedInput?.artDirection ?? '');
  const [targetDurationSeconds, setTargetDurationSeconds] = useState(
    queuedInput?.targetDurationSeconds ?? 45,
  );
  const [reviewed, setReviewed] = useState(false);
  const [resumeLimit, setResumeLimit] = useState(spendingLimit);
  const [useBudget, setUseBudget] = useState(false);
  const [prices, setPrices] = useState({script: 0, visual: 0, voice: 0, limit: 0});
  const [preflight, setPreflight] = useState<{fingerprint: string; result: PaidPreflight}>();
  const [preflightError, setPreflightError] = useState('');
  const [checkingPreflight, setCheckingPreflight] = useState(false);
  const queuedBoard = queuedInput?.board;
  const sceneCount = queuedBoard?.scenes.length ?? draft.scenes.length;
  const hasBoard = queuedBoard
    ? true
    : !!draft.title.trim() &&
      draft.scenes.length <= 8 &&
      draft.scenes.every((scene) => scene.narration.trim() && scene.imagePrompt?.trim());
  const visible: Stage[] = resume
    ? ['script', 'image', 'voice']
    : mode === 'plan'
      ? ['script']
      : video
        ? ['voice']
        : ['image', 'voice'];
  const local = selection.voice?.provider === 'kokoro';
  const estimate =
    mode === 'plan' ? prices.script : (prices.visual + (local ? 0 : prices.voice)) * sceneCount;
  const overBudget = useBudget && estimate > prices.limit + 1e-8;
  const ready =
    resume || !!queuedInput || (!overBudget && (mode === 'plan' ? !!topic.trim() : hasBoard && reviewed));
  const preflightRequest = {
    mode,
    video: !resume && mode !== 'plan' && video,
    sceneCount: mode === 'plan' ? 1 : sceneCount,
    videoKey: videoKey.trim() || undefined,
    selection: cleanSelection(selection, visible),
  };
  const preflightFingerprint = JSON.stringify({
    ...preflightRequest,
    topic,
    storyTemplate,
    storyBeats,
    artDirection,
    sourceMaterial,
    targetDurationSeconds,
    scenes: queuedBoard
      ? queuedBoard.scenes.map(({name, narration, imagePrompt}) => ({name, narration, imagePrompt}))
      : draft.scenes.map(({name, narration, imagePrompt}) => ({name, narration, imagePrompt})),
    soundtrack: soundtrack
      ? {
          name: soundtrack.name,
          size: soundtrack.size,
          lastModified: soundtrack.lastModified,
          type: soundtrack.type,
        }
      : undefined,
    useBudget,
    prices,
  });
  const currentPreflight = preflight?.fingerprint === preflightFingerprint ? preflight.result : undefined;
  function priceInput(key: keyof typeof prices, label: string) {
    return (
      <NumberInput
        key={key}
        label={label}
        min={0}
        hideControls
        value={prices[key]}
        onChange={(value) => setPrices((current) => ({...current, [key]: Number(value) || 0}))}
      />
    );
  }
  const keyMissing = missingEndpointKey(selection, visible);

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={
        resume
          ? 'Resume generation'
          : queuedInput
            ? 'Re-enter queued job credentials'
            : 'Generate from a topic'
      }
      size="lg"
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (!ready || keyMissing || checkingPreflight) return;
          if (queuedInput) {
            submit(
              {
                ...queuedInput,
                videoKey: videoKey.trim() || undefined,
                selection: cleanSelection(selection, visible),
              },
              undefined,
            );
            return;
          }
          if (!resume && !currentPreflight) {
            setPreflightError('');
            setCheckingPreflight(true);
            try {
              const response = await post('preflight', preflightRequest);
              const result: PaidPreflight = await response.json();
              setPreflight({fingerprint: preflightFingerprint, result});
            } catch (issue) {
              setPreflightError(errorMessage(issue));
            } finally {
              setCheckingPreflight(false);
            }
            return;
          }
          submit(
            {
              topic: topic.trim(),
              storyTemplate: !resume && mode === 'plan' ? storyTemplate : undefined,
              storyBeats: !resume && mode === 'plan' ? storyBeats.trim() || undefined : undefined,
              artDirection: !resume && mode === 'plan' ? artDirection.trim() || undefined : undefined,
              sourceMaterial: !resume && mode === 'plan' ? sourceMaterial || undefined : undefined,
              targetDurationSeconds: !resume && mode === 'plan' ? targetDurationSeconds : undefined,
              mode,
              video: !resume && mode !== 'plan' && video,
              videoKey: videoKey.trim() || undefined,
              board:
                !resume && mode !== 'plan'
                  ? {
                      title: draft.title,
                      artDirection: draft.artDirection,
                      sourceMaterial: draft.sourceMaterial,
                      scenes: draft.scenes.map(
                        ({
                          name,
                          narration,
                          imagePrompt,
                          artDirectionOverride,
                          sources,
                          sourceVerified,
                          targetSeconds,
                          speechSeconds,
                        }) => ({
                          name,
                          narration,
                          imagePrompt,
                          artDirectionOverride,
                          sources,
                          sourceVerified,
                          targetSeconds,
                          speechSeconds,
                        }),
                      ),
                    }
                  : undefined,
              resumeLimit: resume ? resumeLimit : undefined,
              estimate: !resume && useBudget ? prices : undefined,
              selection: cleanSelection(selection, visible),
            },
            mode === 'plan' ? undefined : (soundtrack ?? undefined),
          );
        }}
      >
        <Stack gap="md">
          {queuedInput && (
            <Alert color="blue" title="Saved paid job">
              Credentials were not stored. Re-enter the credentials below to continue the approved request.
              {queuedInput.topic && <Text size="sm">Topic: {queuedInput.topic}</Text>}
            </Alert>
          )}
          {!resume && !queuedInput && mode === 'plan' && (
            <>
              <TextInput
                label="Topic"
                placeholder="Why do black holes look bright?"
                value={topic}
                maxLength={4000}
                onChange={(event) => setTopic(event.currentTarget.value)}
              />
              <NumberInput
                label="Target total duration (seconds)"
                min={15}
                max={180}
                value={targetDurationSeconds}
                onChange={(value) => setTargetDurationSeconds(typeof value === 'number' ? value : 45)}
              />
              <Select
                label="Story structure"
                data={storyTemplateOptions}
                value={storyTemplate}
                allowDeselect={false}
                onChange={(value) => {
                  const parsed = storyTemplateSchema.safeParse(value);
                  if (parsed.success) setStoryTemplate(parsed.data);
                }}
              />
              <Textarea
                label="Edit the story beats"
                description="Optional. These beats guide a new storyboard; they never overwrite reviewed scenes."
                maxLength={1000}
                value={storyBeats}
                onChange={(event) => setStoryBeats(event.currentTarget.value)}
              />
              <Textarea
                label="Source passages and links"
                description="Paste sources to guide the script. URLs are not fetched; this text is sent to the selected script provider."
                maxLength={8000}
                value={sourceMaterial}
                onChange={(event) => setSourceMaterial(event.currentTarget.value)}
              />
              <Textarea
                label="Shared art direction"
                description="Used for every visual unless a scene has its own override."
                maxLength={500}
                value={artDirection}
                onChange={(event) => setArtDirection(event.currentTarget.value)}
              />
            </>
          )}
          {!resume && !queuedInput && (
            <Select
              label="What to generate"
              value={mode}
              allowDeselect={false}
              data={[
                {value: 'plan', label: 'Storyboard only'},
                {value: 'prepare', label: 'Prepare the current storyboard'},
                {value: 'export', label: 'Generate from current storyboard and export MP4'},
              ]}
              onChange={(choice) => {
                if (choice === 'plan' || choice === 'prepare' || choice === 'export') setMode(choice);
              }}
            />
          )}
          {!resume && mode !== 'plan' && (
            <>
              <Text size="sm">
                {queuedInput
                  ? `Resume the saved ${sceneCount}-scene storyboard.`
                  : hasBoard
                    ? `Use the ${draft.scenes.length} scenes open in Studio.`
                    : 'Generate and open a storyboard with visual prompts before preparing scenes.'}
              </Text>
              {!queuedInput && (
                <>
                  <Checkbox
                    label="I reviewed the storyboard and checked its educational claims"
                    checked={reviewed}
                    onChange={(event) => setReviewed(event.currentTarget.checked)}
                  />
                  <Select
                    label="Visuals"
                    value={video ? 'video' : 'image'}
                    allowDeselect={false}
                    data={[
                      {value: 'image', label: 'Still illustrations'},
                      {value: 'video', label: 'Cinematic video · fal WAN 2.7'},
                    ]}
                    onChange={(value) => setVideo(value === 'video')}
                  />
                </>
              )}
              {video && (
                <Text size="sm">
                  Each scene requests a five-second portrait clip. Video generation can take several minutes.
                </Text>
              )}
            </>
          )}
          {(resume || (mode !== 'plan' && video)) && (
            <PasswordInput
              label="fal video API key"
              placeholder="Use FAL_KEY from .env"
              maxLength={1500}
              value={videoKey}
              onChange={(event) => setVideoKey(event.currentTarget.value)}
            />
          )}
          {resume || queuedInput ? (
            <Stack gap="xs">
              {!queuedInput && spendingLimit !== undefined && (
                <NumberInput
                  label="Total estimated spending limit (USD)"
                  min={spendingLimit}
                  hideControls
                  value={resumeLimit}
                  onChange={(value) => setResumeLimit(typeof value === 'number' ? value : undefined)}
                />
              )}
              <Text size="sm">
                {queuedInput
                  ? 'The saved storyboard and media inputs are reused. Only explicit provider credentials are needed.'
                  : 'Select the original providers and models. Studio reuses downloaded assets and completed scenes.'}
              </Text>
            </Stack>
          ) : (
            <>
              <Text size="sm">
                {mode === 'plan'
                  ? 'One script generation request.'
                  : `${draft.scenes.length} ${video ? 'video' : 'visual'} requests and ${local ? 'local Kokoro narration' : `up to ${draft.scenes.length} remote voice requests`}.`}
              </Text>
              <Checkbox
                label="Use my provider prices to enforce an estimated spending limit"
                checked={useBudget}
                onChange={(event) => setUseBudget(event.currentTarget.checked)}
              />
              {useBudget ? (
                <>
                  {mode === 'plan' ? (
                    priceInput('script', 'Estimated script charge (USD)')
                  ) : (
                    <>
                      {priceInput('visual', `Estimated ${video ? 'video' : 'visual'} charge per scene (USD)`)}
                      {!local && priceInput('voice', 'Estimated voice charge per scene (USD)')}
                    </>
                  )}
                  {priceInput('limit', 'Estimated spending limit (USD)')}
                  <Text size="sm" c={overBudget ? 'red' : undefined}>
                    Estimated total ${estimate.toFixed(2)} USD.{' '}
                    {overBudget ? 'This exceeds your limit.' : 'Actual charges come from your provider.'}
                  </Text>
                </>
              ) : (
                <Text size="sm">Provider price unavailable. Check provider pricing before proceeding.</Text>
              )}
            </>
          )}
          <ProviderFields visible={visible} selection={selection} setSelection={setSelection} />
          {!queuedInput && currentPreflight && (
            <Alert color="blue" title="Preflight · no generation has started">
              <ul>
                {currentPreflight.stages.map((stage) => (
                  <li key={stage.capability}>
                    {stage.capability}: {stage.operations} operation{stage.operations === 1 ? '' : 's'} ·{' '}
                    {stage.destination} · {stage.provider}
                    {stage.model ? ` / ${stage.model}` : ''} · {stage.endpointHost}
                    {stage.timeEstimate
                      ? ` · Typical ${(stage.timeEstimate.medianMs / 1000).toFixed(1)} s per operation (observed ${(stage.timeEstimate.lowMs / 1000).toFixed(1)}-${(stage.timeEstimate.highMs / 1000).toFixed(1)} s; ${stage.timeEstimate.sampleCount} matching sample${stage.timeEstimate.sampleCount === 1 ? '' : 's'})`
                      : ' · No matching timing history'}
                  </li>
                ))}
              </ul>
              <Text size="sm">{currentPreflight.reuse}</Text>
              <Text size="sm">
                Timing is a rough historical guide for the selected provider and model, not a guarantee.
                Multiple operations may overlap.
              </Text>
              {currentPreflight.timingWarning && (
                <Text size="sm" c="dimmed">
                  {currentPreflight.timingWarning}
                </Text>
              )}
              {soundtrack && (
                <Text size="sm">
                  Soundtrack: one audio file will be prepared locally and is not included in provider cost
                  estimates.
                </Text>
              )}
              <Text size="sm">
                {useBudget
                  ? `Estimated total $${estimate.toFixed(2)} USD using your entered per-request prices; actual provider charges may differ.`
                  : 'Cost is unknown because no per-request prices were provided. Check provider pricing before starting.'}
              </Text>
            </Alert>
          )}
          {!queuedInput && preflightError && (
            <Alert color="red" title="Preflight could not be completed">
              {preflightError}
            </Alert>
          )}
          {!resume && !queuedInput && mode !== 'plan' && (
            <FileInput
              label="Soundtrack"
              placeholder="Choose optional background audio"
              clearable
              accept="audio/*"
              value={soundtrack}
              onChange={setSoundtrack}
            />
          )}
          <Text size="sm" c="dimmed">
            {queuedInput
              ? 'Credentials are required again after a restart and will not be saved with the queued job.'
              : 'Keys you enter stay in this tab until you reload it. Blank fields use configured defaults. The selected providers may charge for this run.'}
          </Text>
          <div className="paid-dialog-actions">
            <Button
              type="button"
              variant="subtle"
              color="gray"
              disabled={queuedInput !== undefined || Object.keys(selection).length === 0}
              onClick={() => setSelection({})}
            >
              Clear overrides
            </Button>
            <Group className="paid-dialog-buttons">
              <Button type="button" variant="default" onClick={close}>
                Cancel
              </Button>
              <Button
                type="submit"
                className="primary"
                leftSection={<Sparkles size={16} />}
                disabled={!ready || keyMissing || checkingPreflight}
              >
                {checkingPreflight
                  ? 'Checking preflight...'
                  : queuedInput
                    ? 'Start queued job'
                    : resume
                      ? 'Resume'
                      : !currentPreflight
                        ? 'Review preflight'
                        : mode === 'plan'
                          ? 'Generate storyboard'
                          : mode === 'prepare'
                            ? 'Prepare scenes'
                            : 'Generate and export'}
              </Button>
            </Group>
          </div>
        </Stack>
      </form>
    </Modal>
  );
}
