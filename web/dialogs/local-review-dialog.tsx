import {Alert, Button, Checkbox, Modal, NativeSelect, NumberInput, Textarea, TextInput} from '@mantine/core';
import type {Dispatch, SetStateAction} from 'react';
import {type LocalStoryboard, replaceStoryboardOpening} from '../../src/local-storyboard.ts';
import {localReviewHookIsStale, localReviewNeedsHookApproval} from '../hook-review.ts';
import type {LocalReview} from '../local-generation-state.ts';

type ReviewScene = LocalStoryboard['scenes'][number];
type PatchScene = (patch: (scene: ReviewScene) => ReviewScene) => void;

const diagramLabelKeys = ['first', 'second', 'third'] as const;
const layoutOptions = [
  {value: 'pipeline', label: 'Pipeline'},
  {value: 'fan-out', label: 'Fan-out'},
  {value: 'fan-in', label: 'Fan-in'},
];

function DiagramFields({
  id,
  diagram,
  patch,
}: {
  id: string;
  diagram: Extract<ReviewScene, {diagram: unknown}>['diagram'];
  patch: PatchScene;
}) {
  const patchDiagram = (update: Partial<typeof diagram>) =>
    patch((scene) => ('diagram' in scene ? {...scene, diagram: {...scene.diagram, ...update}} : scene));
  return (
    <>
      <TextInput
        label="Diagram heading"
        maxLength={48}
        value={diagram.heading}
        onChange={(event) => patchDiagram({heading: event.currentTarget.value})}
      />
      <NativeSelect
        label="Diagram layout"
        data={layoutOptions}
        value={diagram.layout}
        onChange={(event) => {
          const layout = event.currentTarget.value;
          if (layout === 'pipeline' || layout === 'fan-out' || layout === 'fan-in') patchDiagram({layout});
        }}
      />
      <div className="generation-fields">
        {diagramLabelKeys.map((labelKey, labelIndex) => (
          <TextInput
            key={`${id}-${labelKey}`}
            label={`Diagram object ${labelIndex + 1}`}
            maxLength={22}
            value={diagram.labels[labelIndex]}
            onChange={(event) => {
              const value = event.currentTarget.value;
              patch((scene) =>
                'diagram' in scene
                  ? {
                      ...scene,
                      diagram: {
                        ...scene.diagram,
                        labels: scene.diagram.labels.map((current, i) =>
                          i === labelIndex ? value : current,
                        ),
                      },
                    }
                  : scene,
              );
            }}
          />
        ))}
      </div>
    </>
  );
}

function ReviewSceneFields({
  id,
  index,
  scene,
  animated,
  hasSourceMaterial,
  patch,
}: {
  id: string;
  index: number;
  scene: ReviewScene;
  animated: boolean;
  hasSourceMaterial: boolean;
  patch: PatchScene;
}) {
  return (
    <fieldset className="storyboard-review-scene">
      <legend>Scene {index + 1}</legend>
      <NumberInput
        label="Planned speech budget (seconds)"
        min={0.1}
        max={120}
        decimalScale={2}
        value={scene.targetSeconds ?? ''}
        onChange={(value) => {
          if (value === '' || (typeof value === 'number' && value >= 0.1 && value <= 120))
            patch((current) => ({...current, targetSeconds: typeof value === 'number' ? value : undefined}));
        }}
      />
      {scene.speechSeconds !== undefined &&
        scene.targetSeconds !== undefined &&
        scene.speechSeconds > scene.targetSeconds + 0.5 && (
          <p className="modal-note">
            Measured narration is {scene.speechSeconds.toFixed(1)} seconds, above this budget. Increase the
            budget or edit the narration before preparing media again.
          </p>
        )}
      <Textarea
        label="Narration"
        maxLength={4000}
        minRows={3}
        value={scene.narration}
        onChange={(event) => {
          const narration = event.currentTarget.value;
          patch((current) => ({...current, narration}));
        }}
      />
      {animated && 'diagram' in scene ? (
        <DiagramFields id={id} diagram={scene.diagram} patch={patch} />
      ) : (
        <>
          <Textarea
            label="Visual prompt"
            maxLength={4000}
            minRows={2}
            value={'imagePrompt' in scene ? scene.imagePrompt : ''}
            onChange={(event) => {
              const imagePrompt = event.currentTarget.value;
              patch((current) => ('imagePrompt' in current ? {...current, imagePrompt} : current));
            }}
          />
          <Textarea
            label="Scene art direction override"
            description="Leave blank to use the shared art direction."
            maxLength={500}
            minRows={2}
            value={scene.artDirectionOverride ?? ''}
            onChange={(event) => {
              const artDirectionOverride = event.currentTarget.value;
              patch((current) => ({...current, artDirectionOverride: artDirectionOverride || undefined}));
            }}
          />
        </>
      )}
      <Textarea
        label="Sources and verification notes"
        maxLength={4000}
        minRows={2}
        value={scene.sources ?? ''}
        onChange={(event) => {
          const sources = event.currentTarget.value;
          patch((current) => ({...current, sources}));
        }}
      />
      <Checkbox
        label="I verified this claim against the attached sources"
        checked={scene.sourceVerified ?? false}
        disabled={!scene.sources?.trim() && !hasSourceMaterial}
        onChange={(event) => {
          const sourceVerified = event.currentTarget.checked;
          patch((current) => ({...current, sourceVerified}));
        }}
      />
      {!scene.sourceVerified && (
        <p className="modal-note">
          Claim needs review. Compare it with the source material or add a source note before marking it
          verified.
        </p>
      )}
    </fieldset>
  );
}

export function LocalReviewDialog({
  opened,
  close,
  review,
  setReview,
  prepare,
  busy,
  upgrade,
  hookLoading,
  generateHooks,
  forceRegenerate,
}: {
  opened: boolean;
  close: () => void;
  review?: LocalReview;
  setReview: Dispatch<SetStateAction<LocalReview | undefined>>;
  prepare: () => void;
  busy: boolean;
  upgrade: () => void;
  hookLoading: boolean;
  generateHooks: () => void;
  forceRegenerate: boolean;
}) {
  function patchScene(index: number, patch: (scene: ReviewScene) => ReviewScene) {
    setReview(
      (current) =>
        current && {
          ...current,
          board: {
            ...current.board,
            scenes: current.board.scenes.map((scene, i) => {
              if (i !== index) return scene;
              const updated = patch(scene);
              return updated.narration !== scene.narration || updated.sources !== scene.sources
                ? {...updated, sourceVerified: false}
                : updated;
            }),
          },
        },
    );
  }

  function chooseHook(choice: 'current' | number) {
    if (!review || localReviewHookIsStale(review)) return;
    const narration = choice === 'current' ? review.hookOriginal : review.hookAlternatives?.[choice];
    if (!narration) return;
    setReview((current) =>
      current?.id === review.id
        ? {
            ...current,
            board: choice === 'current' ? current.board : replaceStoryboardOpening(current.board, narration),
            hookChoice: choice,
          }
        : current,
    );
  }

  return (
    <Modal opened={opened} onClose={close} title="Review local storyboard" size="lg">
      {review && (
        <div className="generation-fields">
          <p className="modal-note">
            Target: about {review.targetDurationSeconds} seconds · Audience:{' '}
            {review.audience === 'general' ? 'general audience' : review.audience}. Edit the script and
            visuals before local media generation starts.
          </p>
          {review.quickDraft && (
            <Alert
              color="blue"
              title={
                !review.upgradingDraft
                  ? 'Quick draft · animated diagrams · Compact 540p'
                  : 'Quick-draft upgrade interrupted'
              }
            >
              {review.upgradingDraft
                ? 'The upgrade stopped before completion. The reviewed storyboard and completed local stages are preserved; close this dialog and resume the job to continue.'
                : review.canUpgrade
                  ? `This draft avoids image generation. Upgrade to replace all ${review.board.scenes.length} diagrams with ${review.imagePreset === 'turbo' ? 'SD-Turbo' : review.imagePreset} illustrations. Narration and its timing are reused; the final project renders at Standard 1080p. Upgrade uses local compute and storage, not paid provider requests.`
                  : 'This storyboard will first generate animated diagrams and a 540p preview. After reviewing that draft, reopen its storyboard to upgrade all scenes to illustrations and render at 1080p.'}
            </Alert>
          )}
          {forceRegenerate && (
            <p className="modal-note">
              Force regenerate is enabled. Shared cached media will be bypassed for this job.
            </p>
          )}
          <TextInput
            label="Short title"
            maxLength={200}
            value={review.board.title}
            onChange={(event) => {
              const title = event.currentTarget.value;
              setReview((current) => current && {...current, board: {...current.board, title}});
            }}
          />
          <Textarea
            label="Source passages and links"
            description="Saved with this project; URLs are not fetched. Review the cited passages for each claim."
            maxLength={8000}
            value={review.board.sourceMaterial ?? ''}
            onChange={(event) => {
              const sourceMaterial = event.currentTarget.value;
              setReview(
                (current) =>
                  current && {
                    ...current,
                    board: {
                      ...current.board,
                      sourceMaterial,
                      scenes: current.board.scenes.map((scene) => ({...scene, sourceVerified: false})),
                    },
                  },
              );
            }}
          />
          {review.format !== 'animated' && (
            <Textarea
              label="Shared art direction"
              description="Used for every visual unless a scene has its own override."
              maxLength={500}
              minRows={2}
              value={review.board.artDirection ?? ''}
              onChange={(event) => {
                const artDirection = event.currentTarget.value;
                setReview((current) => current && {...current, board: {...current.board, artDirection}});
              }}
            />
          )}
          <fieldset className="storyboard-review-scene">
            <legend>Opening alternatives</legend>
            <p className="modal-note">
              Generate three local options, compare them with the current opening, then explicitly choose one
              before preparing media. Later scenes stay unchanged.
            </p>
            <Button
              variant="default"
              loading={hookLoading}
              disabled={busy || hookLoading}
              onClick={generateHooks}
            >
              Generate hook alternatives
            </Button>
            {review.hookAlternatives && (
              <>
                <Textarea label="Current opening" value={review.hookOriginal ?? ''} readOnly />
                <Button
                  className={review.hookChoice === 'current' ? 'primary' : undefined}
                  variant={review.hookChoice === 'current' ? undefined : 'default'}
                  disabled={busy || hookLoading || localReviewHookIsStale(review)}
                  onClick={() => chooseHook('current')}
                >
                  Keep current opening
                </Button>
                {review.hookAlternatives.map((hook, index) => (
                  <div key={`${review.id}-hook-${hook}`} className="generation-fields">
                    <Textarea label={`Alternative ${index + 1}`} value={hook} readOnly />
                    <Button
                      className={review.hookChoice === index ? 'primary' : undefined}
                      variant={review.hookChoice === index ? undefined : 'default'}
                      disabled={busy || hookLoading || localReviewHookIsStale(review)}
                      onClick={() => chooseHook(index)}
                    >
                      Use alternative {index + 1}
                    </Button>
                  </div>
                ))}
                {localReviewHookIsStale(review) && (
                  <p className="modal-note">
                    The storyboard changed after these alternatives were generated. Generate new options
                    before choosing an opening.
                  </p>
                )}
                {!localReviewHookIsStale(review) && review.hookChoice === undefined && (
                  <p className="modal-note">Choose one opening before preparing media.</p>
                )}
              </>
            )}
          </fieldset>
          {review.board.scenes.map((scene, index) => (
            <ReviewSceneFields
              key={review.sceneIds[index]}
              id={review.sceneIds[index]}
              index={index}
              scene={scene}
              animated={review.format === 'animated'}
              hasSourceMaterial={!!review.board.sourceMaterial?.trim()}
              patch={(update) => patchScene(index, update)}
            />
          ))}
          {review.upgradingDraft ? null : review.canUpgrade ? (
            <Button className="primary" onClick={upgrade} disabled={busy || hookLoading}>
              Upgrade approved storyboard
            </Button>
          ) : (
            <Button
              className="primary"
              onClick={prepare}
              disabled={busy || hookLoading || localReviewNeedsHookApproval(review)}
            >
              {review.quickDraft
                ? 'Generate quick-draft visuals, narration, and 540p MP4'
                : 'Generate visuals, narration, and MP4'}
            </Button>
          )}
        </div>
      )}
    </Modal>
  );
}
