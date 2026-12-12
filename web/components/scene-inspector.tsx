import {
  ActionIcon,
  Alert,
  Button,
  Checkbox,
  Group,
  Menu,
  Modal,
  NumberInput,
  PasswordInput,
  Select,
  Slider,
  Textarea,
  TextInput,
} from '@mantine/core';
import {ArrowDown, ArrowUp, AudioLines, Check, Film, Mic, MoreHorizontal, Trash2, Upload} from 'lucide-react';
import {type Dispatch, lazy, type SetStateAction, Suspense, useEffect, useRef, useState} from 'react';
import {errorMessage} from '../../src/errors.ts';
import {defaultKokoroVoice, isKokoroVoice, kokoroVoices} from '../../src/kokoro-voices.ts';
import {type CameraMotion, FPS, maxSceneFrames} from '../../src/project.ts';
import {type PaidSelection, supportsImageReference} from '../../src/providers/catalog.ts';
import {post} from '../api.ts';
import {assetBlob, audioDuration, videoDuration} from '../assets.ts';
import {type DraftScene, framesFor, sceneNumber} from '../model.ts';
import {applySelectedRewrite, durationBudgetStatus, newRecording, newVisual} from '../scene-state.ts';
import {CaptionEditor} from './caption-editor.tsx';
import {MediaLibraryDialog} from './media-library-dialog.tsx';
import {Thumbnail} from './preview.tsx';

const voiceOptions = Object.entries(kokoroVoices).map(([value, label]) => ({value, label}));
const defaultCameraMotion: Extract<CameraMotion, {mode: 'custom'}> = {
  mode: 'custom',
  start: {x: 0, y: 0, zoom: 1.05},
  end: {x: 0, y: 0, zoom: 1.18},
  intensity: 1,
};
const ProviderFields = lazy(async () => ({
  default: (await import('../dialogs/provider-fields.tsx')).ProviderFields,
}));
const SceneVersionHistory = lazy(async () => ({
  default: (await import('./scene-version-history.tsx')).SceneVersionHistory,
}));

function SceneActions({
  index,
  total,
  move,
  remove,
}: {
  index: number;
  total: number;
  move: (delta: number) => void;
  remove: () => void;
}) {
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" aria-label="Scene actions">
          <MoreHorizontal size={17} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item disabled={index === 0} leftSection={<ArrowUp size={15} />} onClick={() => move(-1)}>
          Move up
        </Menu.Item>
        <Menu.Item
          disabled={index === total - 1}
          leftSection={<ArrowDown size={15} />}
          onClick={() => move(1)}
        >
          Move down
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item disabled={total === 1} color="red" leftSection={<Trash2 size={15} />} onClick={remove}>
          Delete scene
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

function VisualField({
  scene,
  sharedArtDirection,
  patch,
  setError,
  selection,
  setSelection,
  regenerate,
  applyCandidate,
  busy,
  loading,
}: {
  scene: DraftScene;
  sharedArtDirection?: string;
  patch: (patch: Partial<DraftScene>) => void;
  setError: (message: string) => void;
  selection: PaidSelection;
  setSelection: Dispatch<SetStateAction<PaidSelection>>;
  regenerate: (
    scene: DraftScene,
    selection: PaidSelection,
    videoKey: string,
    signal: AbortSignal,
    referenceImage?: File,
    candidateCount?: number,
  ) => Promise<Blob[]>;
  applyCandidate: (scene: DraftScene, sharedArtDirection: string | undefined, image: Blob) => boolean;
  busy: boolean;
  loading: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [mediaLibraryOpen, setMediaLibraryOpen] = useState(false);
  const [videoKey, setVideoKey] = useState('');
  const [consent, setConsent] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const referencePicker = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | undefined>(undefined);
  const [referenceImage, setReferenceImage] = useState<File>();
  const [candidateCount, setCandidateCount] = useState(2);
  const [candidateSet, setCandidateSet] = useState<{
    scene: DraftScene;
    sharedArtDirection?: string;
    candidates: {blob: Blob; url: string}[];
  }>();
  const [clipDuration, setClipDuration] = useState<number>();
  const patchRef = useRef(patch);
  const videoEndRef = useRef(scene.videoEnd);
  patchRef.current = patch;
  videoEndRef.current = scene.videoEnd;
  const referenceSupported = supportsImageReference(selection.image?.provider, selection.image?.model);

  useEffect(() => {
    const urls = candidateSet?.candidates.map(({url}) => url) ?? [];
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [candidateSet]);

  useEffect(() => {
    setClipDuration(undefined);
    if (scene.media?.kind !== 'video') return;
    let active = true;
    void assetBlob(scene.media)
      .then(videoDuration)
      .then((duration) => {
        if (!active) return;
        setClipDuration(duration);
        if (videoEndRef.current === undefined) patchRef.current({videoEnd: duration});
      })
      .catch((problem: unknown) => {
        if (active) setError(errorMessage(problem));
      });
    return () => {
      active = false;
    };
  }, [scene.media, setError]);

  function choose(file?: File) {
    if (!file) return;
    const video = file.type === 'video/mp4' || /\.mp4$/i.test(file.name);
    if (!video && !file.type.startsWith('image/')) {
      setError('Choose an image or an MP4 clip.');
      return;
    }
    setError('');
    patch(newVisual({name: file.name, kind: video ? 'video' : 'image', source: file}));
  }

  function chooseReference(file?: File) {
    if (!file) return;
    const supportedType = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
    const supportedExtension = /\.(png|jpe?g|webp)$/i.test(file.name);
    if (file.size > 10 * 1024 * 1024) {
      setReferenceImage(undefined);
      setConsent(false);
      setError('Reference images must be 10 MB or smaller.');
      return;
    }
    if (file.type ? !supportedType : !supportedExtension) {
      setReferenceImage(undefined);
      setConsent(false);
      setError('Choose a PNG, JPEG, or WebP reference image.');
      return;
    }
    setReferenceImage(file);
    setConsent(false);
    setError('');
  }

  function closeDialog() {
    request.current?.abort();
    setDialog(false);
    setConsent(false);
    setReferenceImage(undefined);
    setCandidateSet(undefined);
  }

  return (
    <div className="field-block">
      <div className="field-title">
        <span>
          <Film size={15} /> Visual
        </span>
        <div>
          <Button
            size="compact-xs"
            variant="subtle"
            color="gray"
            disabled={busy}
            onClick={() => setMediaLibraryOpen(true)}
          >
            Media library
          </Button>
          {scene.media && (
            <>
              <Button size="compact-xs" variant="subtle" color="gray" onClick={() => picker.current?.click()}>
                Replace
              </Button>{' '}
              <Button
                size="compact-xs"
                variant="subtle"
                color="gray"
                disabled={busy || !scene.imagePrompt?.trim()}
                onClick={() => {
                  setConsent(false);
                  setReferenceImage(undefined);
                  setCandidateSet(undefined);
                  setDialog(true);
                }}
              >
                Regenerate
              </Button>
            </>
          )}
        </div>
      </div>
      <button
        className={`upload-target ${dragging ? 'dragging' : ''}`}
        type="button"
        onClick={() => picker.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          choose(event.dataTransfer.files[0]);
        }}
      >
        {scene.media ? (
          <Thumbnail media={scene.media} />
        ) : (
          <span className="icon-tile">
            <Upload size={17} />
          </span>
        )}
        <span>
          <strong>{scene.media?.name ?? 'Choose or drop a file'}</strong>
          <small>
            {scene.media?.kind === 'video' ? 'MP4 clip' : scene.media ? 'Still image' : 'Image or MP4'}
          </small>
        </span>
      </button>
      <input
        type="file"
        hidden
        ref={picker}
        accept="image/*,video/mp4,.mp4"
        aria-label="Scene visual file"
        onChange={(event) => {
          choose(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {scene.media && (
        <div className="crop-edit-points">
          <div className="field-title">
            <span>Crop focal point</span>
            <Button
              size="compact-xs"
              variant="subtle"
              color="gray"
              disabled={scene.focalX === undefined && scene.focalY === undefined}
              onClick={() => patch({focalX: undefined, focalY: undefined})}
            >
              Center
            </Button>
          </div>
          <div>
            <span>Horizontal: {scene.focalX ?? 50}%</span>
            <Slider
              thumbLabel="Horizontal crop focal point"
              thumbValueText={(value) => `${value}%`}
              min={0}
              max={100}
              step={1}
              value={scene.focalX ?? 50}
              onChange={(focalX) => patch({focalX})}
            />
          </div>
          <div>
            <span>Vertical: {scene.focalY ?? 50}%</span>
            <Slider
              thumbLabel="Vertical crop focal point"
              thumbValueText={(value) => `${value}%`}
              min={0}
              max={100}
              step={1}
              value={scene.focalY ?? 50}
              onChange={(focalY) => patch({focalY})}
            />
          </div>
        </div>
      )}
      {scene.media && (
        <Select
          label="Camera motion"
          description="Choose the per-scene pan and zoom behavior."
          data={[
            {value: 'automatic', label: 'Automatic'},
            {value: 'none', label: 'No motion'},
            {value: 'custom', label: 'Custom'},
          ]}
          value={scene.motion?.mode ?? 'automatic'}
          onChange={(value) => {
            if (value === 'automatic') patch({motion: undefined});
            else if (value === 'none') patch({motion: {mode: 'none'}});
            else if (value === 'custom') patch({motion: defaultCameraMotion});
          }}
        />
      )}
      {scene.motion?.mode === 'custom' && (
        <div className="motion-edit-points">
          {(['start', 'end'] as const).map((position) => {
            const frame = scene.motion?.mode === 'custom' ? scene.motion[position] : undefined;
            if (!frame) return null;
            return (
              <div key={position}>
                <strong>{position === 'start' ? 'Start framing' : 'End framing'}</strong>
                <span>Horizontal pan: {frame.x}%</span>
                <Slider
                  thumbLabel={`${position} horizontal pan`}
                  thumbValueText={(value) => `${value}%`}
                  min={-20}
                  max={20}
                  step={1}
                  value={frame.x}
                  onChange={(x) => {
                    const motion = scene.motion?.mode === 'custom' ? scene.motion : defaultCameraMotion;
                    patch({motion: {...motion, [position]: {...motion[position], x}}});
                  }}
                />
                <span>Vertical pan: {frame.y}%</span>
                <Slider
                  thumbLabel={`${position} vertical pan`}
                  thumbValueText={(value) => `${value}%`}
                  min={-20}
                  max={20}
                  step={1}
                  value={frame.y}
                  onChange={(y) => {
                    const motion = scene.motion?.mode === 'custom' ? scene.motion : defaultCameraMotion;
                    patch({motion: {...motion, [position]: {...motion[position], y}}});
                  }}
                />
                <span>Zoom: {Math.round(frame.zoom * 100)}%</span>
                <Slider
                  thumbLabel={`${position} zoom`}
                  thumbValueText={(value) => `${value}%`}
                  min={100}
                  max={200}
                  step={1}
                  value={Math.round(frame.zoom * 100)}
                  onChange={(zoom) => {
                    const motion = scene.motion?.mode === 'custom' ? scene.motion : defaultCameraMotion;
                    patch({motion: {...motion, [position]: {...motion[position], zoom: zoom / 100}}});
                  }}
                />
              </div>
            );
          })}
          <div>
            <span>Motion intensity: {Math.round(scene.motion.intensity * 100)}%</span>
            <Slider
              thumbLabel="Motion intensity"
              thumbValueText={(value) => `${value}%`}
              min={0}
              max={100}
              step={1}
              value={Math.round(scene.motion.intensity * 100)}
              onChange={(intensity) => {
                const motion = scene.motion?.mode === 'custom' ? scene.motion : defaultCameraMotion;
                patch({motion: {...motion, intensity: intensity / 100}});
              }}
            />
          </div>
        </div>
      )}
      <Select
        label="Transition in"
        description="Transitions use the incoming scene's first frames; audio, captions, and total duration stay unchanged."
        data={[
          {value: 'cut', label: 'Cut'},
          {value: 'fade', label: 'Fade from black'},
          {value: 'crossfade', label: 'Crossfade from previous scene'},
        ]}
        value={scene.transition?.type ?? 'cut'}
        onChange={(value) => {
          if (value === 'cut') patch({transition: undefined});
          else if (value === 'fade') {
            const durationFrames =
              scene.transition?.type === 'fade'
                ? scene.transition.durationFrames
                : Math.min(Math.round(FPS / 2), framesFor(scene));
            patch({transition: {type: 'fade', durationFrames}});
          } else if (value === 'crossfade') {
            const durationFrames =
              scene.transition?.type === 'crossfade'
                ? scene.transition.durationFrames
                : Math.min(Math.round(FPS / 2), framesFor(scene));
            patch({transition: {type: 'crossfade', durationFrames}});
          }
        }}
      />
      {scene.transition?.type !== undefined && scene.transition.type !== 'cut' && (
        <div className="transition-edit">
          <span>Duration: {(scene.transition.durationFrames / FPS).toFixed(1)} seconds</span>
          <Slider
            thumbLabel="Transition duration"
            thumbValueText={(value) => `${(value / FPS).toFixed(1)} seconds`}
            min={1}
            max={Math.min(FPS * 2, framesFor(scene))}
            step={1}
            value={Math.min(scene.transition.durationFrames, framesFor(scene))}
            onChange={(durationFrames) => {
              const transition = scene.transition;
              if (transition?.type === 'fade' || transition?.type === 'crossfade')
                patch({transition: {type: transition.type, durationFrames}});
            }}
          />
        </div>
      )}
      {scene.media?.kind === 'video' &&
        (clipDuration === undefined ? (
          <p className="modal-note" role="status">
            Reading clip duration…
          </p>
        ) : (
          <>
            <div className="video-edit-points">
              <NumberInput
                label="Clip in point (seconds)"
                min={0}
                max={clipDuration}
                step={0.01}
                decimalScale={2}
                hideControls
                value={scene.videoStart ?? 0}
                onChange={(value) => {
                  if (
                    typeof value === 'number' &&
                    value >= 0 &&
                    value < (scene.videoEnd ?? clipDuration) - 1 / FPS
                  )
                    patch({videoStart: value});
                }}
              />
              <NumberInput
                label="Clip out point (seconds)"
                min={1 / FPS}
                max={clipDuration}
                step={0.01}
                decimalScale={2}
                hideControls
                value={scene.videoEnd ?? clipDuration}
                onChange={(value) => {
                  if (
                    typeof value === 'number' &&
                    value <= clipDuration &&
                    value > (scene.videoStart ?? 0) + 1 / FPS
                  )
                    patch({videoEnd: value});
                }}
              />
            </div>
            <Select
              label="Clip speed"
              data={[
                {value: '0.5', label: '0.5×'},
                {value: '0.75', label: '0.75×'},
                {value: '1', label: '1×'},
                {value: '1.25', label: '1.25×'},
                {value: '1.5', label: '1.5×'},
                {value: '2', label: '2×'},
                {value: '3', label: '3×'},
                {value: '4', label: '4×'},
              ]}
              value={String(scene.videoSpeed ?? 1)}
              onChange={(value) => {
                if (value) patch({videoSpeed: Number(value)});
              }}
            />
            <Select
              label="When the clip ends"
              data={[
                {value: 'loop', label: 'Loop to fill the scene'},
                {value: 'freeze', label: 'Freeze on the last frame'},
              ]}
              value={scene.videoPlayback ?? 'loop'}
              onChange={(value) => {
                if (value === 'loop' || value === 'freeze') patch({videoPlayback: value});
              }}
            />
          </>
        ))}
      <Modal
        opened={dialog}
        onClose={closeDialog}
        title={`Regenerate scene ${scene.media?.kind ?? 'visual'}`}
      >
        {candidateSet ? (
          <>
            <p>
              Compare the generated options below. Your current scene visual stays unchanged unless you choose
              an option.
            </p>
            <div className="visual-candidates">
              {candidateSet.candidates.map((candidate, index) => (
                <figure key={candidate.url}>
                  <img src={candidate.url} alt={`Generated visual candidate ${index + 1}`} />
                  <figcaption>
                    <strong>Candidate {index + 1}</strong>
                    <Button
                      type="button"
                      onClick={() => {
                        applyCandidate(candidateSet.scene, candidateSet.sharedArtDirection, candidate.blob);
                        closeDialog();
                      }}
                    >
                      Use this visual
                    </Button>
                  </figcaption>
                </figure>
              ))}
            </div>
            <Button mt="md" variant="default" onClick={closeDialog}>
              Keep current visual
            </Button>
          </>
        ) : scene.media ? (
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (!scene.imagePrompt?.trim() || !consent || busy || (referenceImage && !referenceSupported))
                return;
              request.current = new AbortController();
              try {
                const mediaKind = scene.media?.kind;
                if (!mediaKind) return;
                const count = mediaKind === 'image' ? candidateCount : 1;
                const generated = await regenerate(
                  scene,
                  selection,
                  videoKey,
                  request.current.signal,
                  referenceImage,
                  count,
                );
                if (mediaKind === 'video' && generated[0]) {
                  applyCandidate(scene, sharedArtDirection, generated[0]);
                  closeDialog();
                } else if (generated.length) {
                  setCandidateSet({
                    scene,
                    sharedArtDirection,
                    candidates: generated.map((blob) => ({blob, url: URL.createObjectURL(blob)})),
                  });
                }
              } finally {
                request.current = undefined;
              }
            }}
          >
            {scene.media.kind === 'image' && (
              <Suspense fallback={<span>Loading provider settings…</span>}>
                <ProviderFields
                  visible={['image']}
                  selection={selection}
                  setSelection={(update) => {
                    setConsent(false);
                    setSelection(update);
                  }}
                />
              </Suspense>
            )}
            {scene.media.kind === 'image' && (
              <NumberInput
                mt="md"
                label="Number of image candidates"
                description="Each candidate is a separate provider image request."
                min={2}
                max={3}
                step={1}
                allowDecimal={false}
                allowNegative={false}
                value={candidateCount}
                onChange={(value) => {
                  if (typeof value === 'number' && value >= 2 && value <= 3) {
                    setCandidateCount(value);
                    setConsent(false);
                  }
                }}
              />
            )}
            {scene.media.kind === 'image' && (
              <div className="field-block">
                <p>
                  Reference images are supported only with a selected Google Gemini image-generation model.
                  Choose Google and a Gemini model whose name includes “image”; one image up to 10 MB is
                  accepted per request.
                </p>
                <Alert color="blue" title="Reference image handling">
                  The image is sent to the configured provider only after you approve generation. Studio
                  re-encodes it locally to JPEG, removing image metadata, keeps no project copy, and deletes
                  its temporary upload after the request. Only use images you own or have permission to use;
                  the provider’s privacy and retention terms apply. PNG, JPEG, and WebP are supported.
                </Alert>
                <Button
                  type="button"
                  variant="default"
                  disabled={!referenceSupported || busy}
                  onClick={() => referencePicker.current?.click()}
                >
                  {referenceImage ? 'Replace reference image' : 'Choose reference image'}
                </Button>
                <input
                  type="file"
                  hidden
                  ref={referencePicker}
                  accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                  aria-label="Reference image"
                  disabled={!referenceSupported || busy}
                  onChange={(event) => {
                    chooseReference(event.currentTarget.files?.[0]);
                    event.currentTarget.value = '';
                  }}
                />
                {referenceImage && (
                  <Group gap="xs">
                    <span>
                      {referenceImage.name} · {(referenceImage.size / 1024 / 1024).toFixed(1)} MB
                    </span>
                    <Button
                      type="button"
                      size="compact-xs"
                      variant="subtle"
                      onClick={() => {
                        setReferenceImage(undefined);
                        setConsent(false);
                      }}
                    >
                      Remove
                    </Button>
                  </Group>
                )}
              </div>
            )}
            {scene.media.kind === 'video' && (
              <PasswordInput
                mt="md"
                label="fal API key"
                placeholder="Use FAL_KEY from the local environment"
                value={videoKey}
                onChange={(event) => setVideoKey(event.currentTarget.value)}
              />
            )}
            <Alert mt="md" color="yellow" title="This may incur a charge">
              {referenceImage
                ? 'The prompt and reference image will be sent to the configured Google Gemini endpoint after you approve.'
                : 'The current visual prompt will be sent to the selected provider.'}{' '}
              {scene.media?.kind === 'image'
                ? `${candidateCount} separate image requests will be made sequentially.`
                : 'One clip request will be made.'}{' '}
              Provider billing applies. Studio does not estimate provider-specific image prices; check the
              selected provider’s rates before approving. The existing visual remains in place while you
              compare results; it changes only if you choose a candidate. Canceling may not prevent billing
              after the provider accepts the request.
            </Alert>
            <Checkbox
              mt="md"
              label={
                scene.media?.kind === 'image'
                  ? `I approve ${candidateCount} provider image requests and any resulting charges.`
                  : 'I approve this provider request and any resulting charge.'
              }
              checked={consent}
              onChange={(event) => setConsent(event.currentTarget.checked)}
            />
            <Button
              mt="md"
              type="submit"
              loading={loading}
              disabled={!consent || !scene.imagePrompt?.trim() || busy}
            >
              {scene.media?.kind === 'image'
                ? `Generate ${candidateCount} candidates`
                : 'Generate replacement'}
            </Button>
          </form>
        ) : null}
      </Modal>
      <MediaLibraryDialog
        opened={mediaLibraryOpen}
        close={() => setMediaLibraryOpen(false)}
        current={scene.media}
        applyAsset={(asset) => patch(newVisual(asset))}
      />
    </div>
  );
}

export function SceneInspector({
  scene,
  index,
  total,
  sharedArtDirection,
  scriptModel,
  hasSourceMaterial,
  patchScene,
  moveScene,
  removeScene,
  voiceBusy,
  voiceLoading,
  generateVoice,
  setError,
  pausePreview,
  imageSelection,
  setImageSelection,
  regenerateVisual,
  applyVisualCandidate,
  visualBusy,
  visualLoading,
  restoreScene,
}: {
  scene: DraftScene;
  index: number;
  total: number;
  sharedArtDirection?: string;
  scriptModel: string;
  hasSourceMaterial: boolean;
  patchScene: (id: string, patch: Partial<DraftScene>) => void;
  moveScene: (delta: number) => void;
  removeScene: () => void;
  voiceBusy: boolean;
  voiceLoading: boolean;
  generateVoice: () => Promise<void>;
  setError: (message: string) => void;
  pausePreview: () => void;
  imageSelection: PaidSelection;
  setImageSelection: Dispatch<SetStateAction<PaidSelection>>;
  applyVisualCandidate: (scene: DraftScene, sharedArtDirection: string | undefined, image: Blob) => boolean;
  regenerateVisual: (
    scene: DraftScene,
    selection: PaidSelection,
    videoKey: string,
    signal: AbortSignal,
    referenceImage?: File,
    candidateCount?: number,
  ) => Promise<Blob[]>;
  visualBusy: boolean;
  visualLoading: boolean;
  restoreScene: (scene: DraftScene) => void;
}) {
  const narrationPicker = useRef<HTMLInputElement>(null);
  const rewriteController = useRef<AbortController | undefined>(undefined);
  const [selectedRewrite, setSelectedRewrite] = useState<{
    narration: string;
    start: number;
    end: number;
    selectedText: string;
    rewrite?: string;
  }>();
  const [rewriteOpen, setRewriteOpen] = useState(false);
  const [rewriteInstruction, setRewriteInstruction] = useState('');
  const [rewriting, setRewriting] = useState(false);
  const patch = (update: Partial<DraftScene>) => patchScene(scene.id, update);
  const durationBudget = durationBudgetStatus(scene);

  useEffect(() => () => rewriteController.current?.abort(), []);

  async function replaceNarration(file?: File) {
    if (
      !file ||
      (scene.captions && !window.confirm('Replacing narration resets edited caption timings. Continue?'))
    )
      return;
    try {
      const seconds = await audioDuration(file);
      if (seconds > 119) throw new Error('Narration must be shorter than two minutes.');
      patch(newRecording({name: file.name, kind: 'audio', source: file}, seconds));
    } catch (issue) {
      setError(errorMessage(issue));
    }
  }

  async function generateSelectedRewrite() {
    if (!selectedRewrite || scene.narration !== selectedRewrite.narration) return;
    const selection = selectedRewrite;
    const controller = new AbortController();
    rewriteController.current = controller;
    setSelectedRewrite({...selection, rewrite: undefined});
    setRewriting(true);
    setError('');
    try {
      const response = await post(
        'rewrite',
        {
          selectedText: selection.selectedText,
          instruction: rewriteInstruction,
          scriptModel,
        },
        controller.signal,
      );
      const result: {rewrite: string} = await response.json();
      setSelectedRewrite((current) =>
        current &&
        current.narration === selection.narration &&
        current.start === selection.start &&
        current.end === selection.end &&
        current.selectedText === selection.selectedText
          ? {...current, rewrite: result.rewrite}
          : current,
      );
    } catch (issue) {
      if (!controller.signal.aborted) setError(errorMessage(issue));
    } finally {
      if (rewriteController.current === controller) {
        rewriteController.current = undefined;
        setRewriting(false);
      }
    }
  }

  function closeRewrite() {
    rewriteController.current?.abort();
    rewriteController.current = undefined;
    setRewriting(false);
    setRewriteOpen(false);
  }

  function applyRewrite() {
    if (!selectedRewrite?.rewrite) return;
    try {
      patch({
        narration: applySelectedRewrite(scene.narration, selectedRewrite, selectedRewrite.rewrite),
      });
      setRewriteOpen(false);
      setSelectedRewrite(undefined);
    } catch (issue) {
      setError(errorMessage(issue));
    }
  }

  return (
    <section className="panel inspector" aria-label="Scene settings">
      <div className="panel-heading">
        <div>
          <span className="inspector-number">{sceneNumber(index)}</span> <h2>Scene details</h2>
        </div>
        <SceneActions index={index} total={total} move={moveScene} remove={removeScene} />
      </div>
      <div className="inspector-body">
        <Suspense fallback={<span>Loading scene history…</span>}>
          <SceneVersionHistory scene={scene} restore={restoreScene} />
        </Suspense>
        <TextInput
          label="Scene name"
          value={scene.name}
          maxLength={85}
          onChange={(event) => patch({name: event.currentTarget.value})}
        />
        <VisualField
          scene={scene}
          sharedArtDirection={sharedArtDirection}
          patch={patch}
          setError={setError}
          selection={imageSelection}
          setSelection={setImageSelection}
          regenerate={regenerateVisual}
          applyCandidate={applyVisualCandidate}
          busy={visualBusy}
          loading={visualLoading}
        />
        <Textarea
          label="Visual prompt"
          value={scene.imagePrompt ?? ''}
          maxLength={4000}
          minRows={2}
          maxRows={5}
          autosize
          onChange={(event) => patch({imagePrompt: event.currentTarget.value || undefined})}
        />
        <Textarea
          label="Scene art direction override"
          description="Leave blank to use the shared art direction."
          value={scene.artDirectionOverride ?? ''}
          maxLength={500}
          minRows={2}
          maxRows={4}
          autosize
          onChange={(event) => patch({artDirectionOverride: event.currentTarget.value || undefined})}
        />
        <div className="field-block narration">
          <Textarea
            label={
              <span className="field-label">
                <Mic size={15} /> Narration
              </span>
            }
            placeholder="Type the words you want spoken…"
            value={scene.narration}
            minRows={4}
            autosize
            maxRows={8}
            maxLength={4000}
            onChange={(event) => patch({narration: event.currentTarget.value, sourceVerified: false})}
            onSelect={(event) => {
              const {selectionEnd, selectionStart, value} = event.currentTarget;
              if (selectionStart === selectionEnd || !value.slice(selectionStart, selectionEnd).trim()) {
                setSelectedRewrite(undefined);
                return;
              }
              setSelectedRewrite({
                narration: value,
                start: selectionStart,
                end: selectionEnd,
                selectedText: value.slice(selectionStart, selectionEnd),
              });
            }}
          />
          <Button
            type="button"
            size="compact-sm"
            variant="default"
            disabled={!selectedRewrite || scene.narration !== selectedRewrite.narration || voiceBusy}
            onClick={() => {
              setRewriteInstruction('');
              setRewriteOpen(true);
            }}
          >
            Rewrite selection
          </Button>
          <Modal opened={rewriteOpen} onClose={closeRewrite} title="Rewrite selected narration" size="lg">
            {selectedRewrite && (
              <div className="generation-fields">
                <p className="modal-note">
                  Uses the configured local script model. Nothing changes until you apply the suggestion.
                </p>
                <Textarea label="Selected text" value={selectedRewrite.selectedText} readOnly />
                <Textarea
                  label="Rewrite instruction"
                  placeholder="For example, make it more concise."
                  maxLength={1000}
                  value={rewriteInstruction}
                  onChange={(event) => setRewriteInstruction(event.currentTarget.value)}
                />
                {selectedRewrite.rewrite && (
                  <>
                    <Textarea label="Original" value={selectedRewrite.selectedText} readOnly />
                    <Textarea label="Suggested rewrite" value={selectedRewrite.rewrite} readOnly />
                  </>
                )}
                {scene.narration !== selectedRewrite.narration && (
                  <Alert color="red" title="Narration changed">
                    This suggestion is stale. Close the dialog and select the updated text before applying
                    another rewrite.
                  </Alert>
                )}
                <Group justify="space-between" mt="xs">
                  <Button
                    variant="default"
                    loading={rewriting}
                    disabled={scene.narration !== selectedRewrite.narration}
                    onClick={() => void generateSelectedRewrite()}
                  >
                    Generate rewrite locally
                  </Button>
                  <Button
                    className="primary"
                    disabled={
                      !selectedRewrite.rewrite || rewriting || scene.narration !== selectedRewrite.narration
                    }
                    onClick={applyRewrite}
                  >
                    Apply selected rewrite
                  </Button>
                </Group>
              </div>
            )}
          </Modal>
          <Select
            mt="xs"
            label="Local voice"
            data={voiceOptions}
            value={scene.kokoroVoice ?? defaultKokoroVoice}
            allowDeselect={false}
            onChange={(voice) => {
              if (!voice || !isKokoroVoice(voice) || voice === (scene.kokoroVoice ?? defaultKokoroVoice))
                return;
              patch({kokoroVoice: voice});
            }}
          />
          <div className="narration-actions">
            <span>
              {scene.voiceOutdated ? (
                'Voice outdated'
              ) : scene.voice ? (
                <>
                  <Check size={13} /> Voice ready
                </>
              ) : (
                'Voice pending'
              )}
            </span>
            <Button
              loading={voiceLoading}
              disabled={!scene.narration.trim() || voiceBusy}
              leftSection={<AudioLines size={14} />}
              size="compact-sm"
              variant="default"
              onClick={() => {
                if (
                  !scene.captions ||
                  window.confirm('Regenerating voice resets edited caption timings. Continue?')
                )
                  void generateVoice();
              }}
            >
              {scene.voice ? 'Regenerate voice' : 'Generate voice'}
            </Button>
          </div>
        </div>
        <Textarea
          label="Sources and verification notes"
          placeholder="Add references and note claims to verify"
          value={scene.sources ?? ''}
          maxLength={4000}
          onChange={(event) => patch({sources: event.currentTarget.value, sourceVerified: false})}
        />
        <Checkbox
          label="I verified this claim against the attached sources"
          checked={scene.sourceVerified ?? false}
          disabled={!scene.sources?.trim() && !hasSourceMaterial}
          onChange={(event) => patch({sourceVerified: event.currentTarget.checked})}
        />
        {!scene.sourceVerified && (
          <Alert color="yellow" title="Claim needs review">
            Compare the narration with the source material or add a source note before marking it verified.
          </Alert>
        )}
        <NumberInput
          label="Scene duration (seconds)"
          disabled={scene.voiceOutdated}
          description={scene.voiceOutdated ? 'Duration will be set from the new recording.' : undefined}
          min={1}
          hideControls
          max={maxSceneFrames / FPS}
          value={framesFor(scene) / FPS}
          decimalScale={2}
          onChange={(value) => {
            if (typeof value === 'number' && value >= 1 && value <= maxSceneFrames / FPS) {
              const frames = Math.round(value * FPS);
              patch({frames, seconds: frames / FPS});
            }
          }}
        />
        <NumberInput
          label="Planned speech budget (seconds)"
          description={
            durationBudget
              ? `Measured speech ${durationBudget.measuredSeconds.toFixed(1)}s · budget ${durationBudget.targetSeconds.toFixed(1)}s`
              : 'Soft target only; recordings are never truncated automatically.'
          }
          min={0.1}
          max={120}
          decimalScale={2}
          value={scene.targetSeconds ?? ''}
          onChange={(value) => {
            if (value === '' || (typeof value === 'number' && value >= 0.1 && value <= 120))
              patch({targetSeconds: typeof value === 'number' ? value : undefined});
          }}
        />
        {durationBudget && durationBudget.differenceSeconds > 0.5 && (
          <Alert color="orange" title="Speech exceeds its planned budget">
            The recording is {durationBudget.differenceSeconds.toFixed(1)} seconds over target. Shorten the
            narration or raise the budget; Studio will not cut off the audio.
          </Alert>
        )}
        <div>
          <Button
            type="button"
            size="compact-sm"
            variant="default"
            leftSection={<Upload size={15} />}
            disabled={voiceBusy}
            onClick={() => narrationPicker.current?.click()}
          >
            Upload replacement narration
          </Button>
          <input
            type="file"
            hidden
            ref={narrationPicker}
            accept="audio/*"
            disabled={voiceBusy}
            aria-label="Upload replacement narration"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              void replaceNarration(file);
            }}
          />
        </div>
        <CaptionEditor scene={scene} patch={patch} setError={setError} pausePreview={pausePreview} />
      </div>
    </section>
  );
}
