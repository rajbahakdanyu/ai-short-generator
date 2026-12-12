import {Alert} from '@mantine/core';
import {useLocalStorage} from '@mantine/hooks';
import type {PlayerRef} from '@remotion/player';
import {lazy, Suspense, useCallback, useRef, useState} from 'react';
import {errorMessage} from '../src/errors.ts';
import {defaultKokoroVoice, kokoroVoices} from '../src/kokoro-voices.ts';
import {maxScenes} from '../src/project.ts';
import {applyPronunciations} from '../src/pronunciation.ts';
import type {PaidSelection} from '../src/providers/catalog.ts';
import {exportForm, getJson, paidBody, post, remove, startJob} from './api.ts';
import {audioDuration, sampleDraft} from './assets.ts';
import {useBrandKits} from './brand-kit-state.ts';
import {Preview} from './components/preview.tsx';
import {ProjectHeader, WelcomePanel} from './components/project-header.tsx';
import {SceneInspector} from './components/scene-inspector.tsx';
import {ScenePanel} from './components/scene-panel.tsx';
import {SceneTimeline} from './components/scene-timeline.tsx';
import {Topbar} from './components/topbar.tsx';
import {DiagnosticsDialog} from './dialogs/diagnostics-dialog.tsx';
import {ExportDialog} from './dialogs/export-dialog.tsx';
import {LocalGenerationDialog} from './dialogs/local-generation-dialog.tsx';
import {LocalReviewDialog} from './dialogs/local-review-dialog.tsx';
import {ModelManagerDialog} from './dialogs/model-manager-dialog.tsx';
import {
  HistoryDialog,
  OpenProjectDialog,
  PasteScriptDialog,
  ReplaceProjectDialog,
  SavedProjectsDialog,
} from './dialogs/project-dialogs.tsx';
import {QueueDialog} from './dialogs/queue-dialog.tsx';
import {useDraft} from './draft-state.ts';
import {failedJob, useStudioJobs} from './job-state.ts';
import {useProjectLibrary} from './library-state.ts';
import {useLocalGeneration} from './local-generation-state.ts';
import {
  type Asset,
  type Draft,
  type DraftScene,
  freshScene,
  type Job,
  type PaidInput,
  type StorageReport,
  type StudioDialog,
  secondsFor,
} from './model.ts';
import {clearSceneVersions} from './scene-history.ts';
import {
  applyBrandKit,
  exportIssue,
  newRecording,
  newVisual,
  patchSceneWithInvalidation,
  restoreSceneVersion as restoreVersion,
} from './scene-state.ts';

const PaidDialog = lazy(async () => ({default: (await import('./dialogs/paid-dialog.tsx')).PaidDialog}));
const BrandKitDialog = lazy(async () => ({
  default: (await import('./dialogs/brand-kit-dialog.tsx')).BrandKitDialog,
}));

function visualInputMatches(
  current: DraftScene | undefined,
  original: DraftScene,
  sharedArtDirection: string | undefined,
  currentArtDirection: string | undefined,
) {
  return (
    !!current &&
    current.media === original.media &&
    current.imagePrompt === original.imagePrompt &&
    current.artDirectionOverride === original.artDirectionOverride &&
    current.videoStart === original.videoStart &&
    current.videoEnd === original.videoEnd &&
    current.videoSpeed === original.videoSpeed &&
    current.videoPlayback === original.videoPlayback &&
    current.focalX === original.focalX &&
    current.focalY === original.focalY &&
    current.motion === original.motion &&
    currentArtDirection === sharedArtDirection
  );
}

export function Studio() {
  const {draft, setDraft, hydrated, saveError, canUndo, canRedo, undo, redo} = useDraft();
  const [selectedId, setSelectedId] = useState(sampleDraft.scenes[0].id);
  const [error, setError] = useState('');
  const [voiceScene, setVoiceScene] = useState<string>();
  const [visualScene, setVisualScene] = useState<string>();
  const [mixing, setMixing] = useState(false);
  const player = useRef<PlayerRef>(null);
  const [dialog, setDialog] = useState<StudioDialog>();
  const [paidSelection, setPaidSelection] = useState<PaidSelection>({});
  const [resumeId, setResumeId] = useState<string>();
  const [queuedPaidId, setQueuedPaidId] = useState<string>();
  const [queuedPaidInput, setQueuedPaidInput] = useState<PaidInput>();
  const [storage, setStorage] = useState<StorageReport>();
  const [guideDismissed, setGuideDismissed] = useLocalStorage({
    key: 'short-studio-guide-dismissed',
    defaultValue: false,
    getInitialValueInEffect: false,
  });
  const report = useCallback((problem: unknown) => setError(errorMessage(problem)), []);
  const brandKits = useBrandKits(report);
  const {job, setJob, running, pollError} = useStudioJobs();
  const generationBusy = running || !!voiceScene || !!visualScene;
  const sharedBusy = generationBusy || mixing;
  const library = useProjectLibrary({draft, hydrated, setDraft, select: setSelectedId, setDialog, setError});
  const local = useLocalGeneration({running: sharedBusy, setJob, setDialog, setError});
  const busy = sharedBusy || local.hookLoading;
  const index = Math.max(
    0,
    draft.scenes.findIndex((item) => item.id === selectedId),
  );
  const scene = draft.scenes[index];
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const issue = exportIssue(draft);
  const closeDialog = () => {
    setDialog(undefined);
    setQueuedPaidId(undefined);
    setQueuedPaidInput(undefined);
  };
  const applyKit = (branding: Draft['branding'], captionStyle: Draft['captionStyle']) =>
    setDraft((current) => applyBrandKit(current, branding, captionStyle));

  function patchScene(id: string, patch: Partial<DraftScene>) {
    setDraft((current) => ({
      ...current,
      scenes: current.scenes.map((item) => (item.id === id ? patchSceneWithInvalidation(item, patch) : item)),
    }));
  }

  function restoreSceneVersion(version: DraftScene) {
    setDraft((current) => ({
      ...current,
      scenes: current.scenes.map((item) => (item.id === version.id ? restoreVersion(item, version) : item)),
    }));
  }

  function moveScene(delta: number) {
    setDraft((current) => {
      const scenes = [...current.scenes];
      const from = scenes.findIndex((item) => item.id === scene.id);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= scenes.length) return current;
      [scenes[from], scenes[to]] = [scenes[to], scenes[from]];
      return {...current, scenes};
    });
  }

  function addScene() {
    if (draft.scenes.length >= maxScenes) return;
    const next = freshScene();
    setDraft((current) => ({
      ...current,
      scenes: [...current.scenes, {...next, name: `Scene ${current.scenes.length + 1}`}],
    }));
    setSelectedId(next.id);
  }

  async function removeScene() {
    if (draft.scenes.length === 1) return;
    if (
      !window.confirm(
        `Delete "${scene.name}" and its saved versions? Undo restores the scene, but not its version history.`,
      )
    )
      return;
    try {
      await clearSceneVersions(scene.id);
    } catch (problem) {
      report(problem);
      return;
    }
    const currentDraft = draftRef.current;
    const currentIndex = currentDraft.scenes.findIndex((item) => item.id === scene.id);
    if (currentIndex < 0) return;
    const remainder = currentDraft.scenes.filter((item) => item.id !== scene.id);
    if (!remainder.length) return;
    setSelectedId(remainder[Math.min(currentIndex, remainder.length - 1)].id);
    setDraft((current) => ({...current, scenes: current.scenes.filter((item) => item.id !== scene.id)}));
  }

  async function generateVoice() {
    const {id, narration, voice: previousVoice, captions: previousCaptions} = scene;
    const kokoroVoice = scene.kokoroVoice ?? defaultKokoroVoice;
    const pronunciations = draft.pronunciations;
    const spoken = applyPronunciations(narration, pronunciations);
    setVoiceScene(id);
    setError('');
    try {
      const source = await (await post('voice', {narration, kokoroVoice, pronunciations})).blob();
      const seconds = await audioDuration(source);
      const voice: Asset = {name: kokoroVoices[kokoroVoice], kind: 'audio', source};
      setDraft((current) => ({
        ...current,
        scenes: current.scenes.map((item) =>
          item.id === id &&
          item.narration === narration &&
          applyPronunciations(item.narration, current.pronunciations) === spoken &&
          item.voice === previousVoice &&
          item.captions === previousCaptions &&
          (item.kokoroVoice ?? defaultKokoroVoice) === kokoroVoice
            ? {...item, ...newRecording(voice, seconds), kokoroVoice}
            : item,
        ),
      }));
    } catch (problem) {
      report(problem);
    } finally {
      setVoiceScene(undefined);
    }
  }

  async function regenerateVisual(
    original: DraftScene,
    selection: PaidSelection,
    videoKey: string,
    signal: AbortSignal,
    referenceImage?: File,
    candidateCount = 1,
  ): Promise<Blob[]> {
    if (!original.media || !original.imagePrompt?.trim()) return [];
    const sharedArtDirection = draftRef.current.artDirection;
    setVisualScene(original.id);
    setError('');
    try {
      const request = {
        consent: true,
        kind: original.media.kind,
        candidateCount,
        prompt: original.imagePrompt,
        sharedArtDirection,
        artDirectionOverride: original.artDirectionOverride,
        selection: original.media.kind === 'image' ? selection.image : undefined,
        videoKey: videoKey.trim() || undefined,
      };
      let body: unknown = request;
      if (referenceImage) {
        const form = new FormData();
        form.set('request', JSON.stringify(request));
        form.set('referenceImage', referenceImage, referenceImage.name);
        body = form;
      }
      const response = await post('scene-visual', body, signal);
      let blobs: Blob[];
      if (original.media.kind === 'image' && candidateCount > 1) {
        const result: {
          candidates: {mimeType: string; data: string}[];
          warning?: string;
        } = await response.json();
        if (!Array.isArray(result.candidates) || result.candidates.length === 0)
          throw new Error('The image provider returned no candidates.');
        if (result.warning) report(new Error(result.warning));
        blobs = result.candidates.map(({mimeType, data}) => {
          if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType))
            throw new Error('The image provider returned an unsupported image format.');
          const encoded = atob(data);
          const bytes = new Uint8Array(encoded.length);
          for (let index = 0; index < encoded.length; index++) bytes[index] = encoded.charCodeAt(index);
          return new Blob([bytes.buffer], {type: mimeType});
        });
      } else {
        blobs = [await response.blob()];
      }
      const current = draftRef.current.scenes.find((item) => item.id === original.id);
      if (!visualInputMatches(current, original, sharedArtDirection, draftRef.current.artDirection))
        throw new Error('The scene changed during regeneration. The generated visual was not applied.');
      return blobs;
    } catch (problem) {
      if (!(problem instanceof DOMException && problem.name === 'AbortError')) report(problem);
      return [];
    } finally {
      setVisualScene(undefined);
    }
  }

  function applyVisualCandidate(original: DraftScene, sharedArtDirection: string | undefined, blob: Blob) {
    if (!original.media) return false;
    const currentDraft = draftRef.current;
    const current = currentDraft.scenes.find((item) => item.id === original.id);
    if (!visualInputMatches(current, original, sharedArtDirection, currentDraft.artDirection)) {
      report(new Error('The scene changed during regeneration. The generated visual was not applied.'));
      return false;
    }
    const currentIndex = currentDraft.scenes.findIndex((item) => item.id === original.id);
    const extension =
      original.media.kind === 'video'
        ? 'mp4'
        : blob.type === 'image/jpeg'
          ? 'jpg'
          : blob.type === 'image/webp'
            ? 'webp'
            : 'png';
    const replacement: Asset = {
      kind: original.media.kind,
      name: `scene-${currentIndex + 1}-regenerated.${extension}`,
      source: blob,
    };
    setDraft((draft: Draft) => ({
      ...draft,
      scenes: draft.scenes.map((item) =>
        item.id === original.id && visualInputMatches(item, original, sharedArtDirection, draft.artDirection)
          ? {...item, ...newVisual(replacement)}
          : item,
      ),
    }));
    return true;
  }

  async function exportVideo() {
    if (issue || (busy && !running)) return;
    setJob({phase: 'Uploading media', progress: 0});
    setDialog('export');
    try {
      const id = await startJob('export', await exportForm(draft));
      setJob({id, phase: 'Queued', progress: 0});
    } catch (problem) {
      setJob(failedJob(problem));
    }
  }

  async function startPaid(input: PaidInput, track?: File) {
    if (queuedPaidId) {
      const id = queuedPaidId;
      setJob({id, phase: 'Queued', progress: 0});
      setDialog('export');
      try {
        await post(`jobs/${id}/start`, {selection: input.selection, videoKey: input.videoKey});
        setQueuedPaidId(undefined);
        setQueuedPaidInput(undefined);
        setJob({id, phase: 'Queued', progress: 0});
      } catch (problem) {
        setJob(failedJob(problem, job));
      }
      return;
    }
    if (busy && !running) return;
    if (!resumeId) setJob({phase: 'Preparing scenes', progress: 0});
    setDialog('export');
    try {
      if (resumeId) {
        await post(`jobs/${resumeId}/resume`, input);
        setJob({id: resumeId, phase: 'Preparing scenes', progress: 0});
        setResumeId(undefined);
        return;
      }
      const id = await startJob('paid', paidBody(input, track));
      setJob({id, phase: 'Queued', progress: 0});
    } catch (problem) {
      setJob(failedJob(problem, resumeId ? job : undefined));
    }
  }

  function openPaid(id?: string) {
    setQueuedPaidId(undefined);
    setQueuedPaidInput(undefined);
    setResumeId(id);
    setDialog('paid');
  }

  async function reenterQueuedPaid(id: string) {
    try {
      const saved = await getJson<{kind: string; input?: PaidInput}>(`jobs/${id}/queue`);
      if (saved.kind !== 'paid' || !saved.input) throw new Error('This queue item is not a paid job.');
      setResumeId(undefined);
      setQueuedPaidId(id);
      setQueuedPaidInput(saved.input);
      setPaidSelection(saved.input.selection);
      setDialog('paid');
    } catch (problem) {
      report(problem);
    }
  }

  async function showHistory() {
    const response = await post('storage', local.settings);
    const report: StorageReport = await response.json();
    setStorage(report);
    setDialog('outputs');
  }

  async function viewJob(id: string) {
    const status = await getJson<Job>(`jobs/${id}`);
    setJob({...status, id});
    setDialog('export');
  }

  async function deleteOutput(id: string) {
    await remove(`jobs/${id}`);
    if (job?.id === id) setJob(undefined);
    await showHistory();
  }

  return (
    <div className="studio">
      <Topbar
        library={library}
        hydrated={hydrated}
        busy={busy}
        running={running}
        canUndo={canUndo}
        canRedo={canRedo}
        undo={undo}
        redo={redo}
        exportIssue={issue}
        exportVideo={exportVideo}
        openDialog={setDialog}
        openLocal={local.open}
        openPaid={() => openPaid()}
        openHistory={() => void showHistory().catch(report)}
        openQueue={() => setDialog('queue')}
        openBrandKits={() => setDialog('brand-kits')}
        showGuide={() => {
          setGuideDismissed(false);
          window.scrollTo(0, 0);
        }}
      />
      <main>
        {!guideDismissed && (
          <WelcomePanel
            disabled={busy}
            start={() => {
              setGuideDismissed(true);
              local.open('short', 'How do fireflies glow?');
            }}
            dismiss={() => setGuideDismissed(true)}
          />
        )}
        <ProjectHeader
          title={draft.title}
          setTitle={(title) => setDraft((current) => ({...current, title}))}
          job={job}
          openJob={() => setDialog('export')}
          hydrated={hydrated}
          saveError={saveError}
          totalSeconds={draft.scenes.reduce((sum, item) => sum + secondsFor(item), 0)}
        />
        {error && (
          <Alert
            className="studio-alert"
            color="red"
            withCloseButton
            onClose={() => setError('')}
            role="alert"
          >
            {error}
          </Alert>
        )}
        <div className="workbench">
          <ScenePanel
            draft={draft}
            selectedId={scene.id}
            select={setSelectedId}
            addScene={addScene}
            setDraft={setDraft}
          />
          <section className="center" aria-label="Preview and timeline">
            <Preview
              scenes={draft.scenes}
              selectedIndex={index}
              music={draft.music}
              musicVolume={draft.musicVolume}
              showCaptions={draft.showCaptions}
              captionStyle={draft.captionStyle}
              branding={draft.branding}
              title={draft.title}
              aspectRatio={draft.aspectRatio}
              audioMix={draft.audioMix}
              generationBusy={generationBusy}
              onMixing={setMixing}
              player={player}
            />
            <SceneTimeline scenes={draft.scenes} selectedId={scene.id} select={setSelectedId} />
          </section>
          <SceneInspector
            key={scene.id}
            scene={scene}
            index={index}
            total={draft.scenes.length}
            sharedArtDirection={draft.artDirection}
            scriptModel={local.settings.scriptModel}
            hasSourceMaterial={!!draft.sourceMaterial?.trim()}
            patchScene={patchScene}
            moveScene={moveScene}
            removeScene={removeScene}
            voiceBusy={busy}
            voiceLoading={voiceScene === scene.id}
            generateVoice={generateVoice}
            setError={setError}
            pausePreview={() => player.current?.pause()}
            imageSelection={paidSelection}
            setImageSelection={setPaidSelection}
            regenerateVisual={regenerateVisual}
            applyVisualCandidate={applyVisualCandidate}
            visualBusy={busy}
            visualLoading={visualScene === scene.id}
            restoreScene={restoreSceneVersion}
          />
        </div>
      </main>

      <SavedProjectsDialog
        opened={dialog === 'library'}
        close={closeDialog}
        snapshots={library.snapshots}
        saving={library.saving}
        open={(next) => void library.replaceDraft(next)}
        remove={library.removeSnapshot}
      />
      <HistoryDialog
        opened={dialog === 'outputs'}
        close={closeDialog}
        storage={storage}
        open={(id) => void viewJob(id).catch(report)}
        remove={(id) => void deleteOutput(id).catch(report)}
        busy={busy}
        clearCache={async (expectedBytes) => {
          await post('cache/clear', {expectedBytes});
          setStorage((current) =>
            current
              ? {
                  ...current,
                  caches: current.caches.map((entry) =>
                    entry.location === 'output/local-generation-cache' ? {...entry, bytes: 0} : entry,
                  ),
                  totals: {
                    ...current.totals,
                    cacheBytes: Math.max(0, current.totals.cacheBytes - expectedBytes),
                  },
                }
              : current,
          );
        }}
      />
      {dialog === 'paid' && (
        <Suspense fallback={null}>
          <PaidDialog
            resume={!!resumeId}
            queuedInput={queuedPaidInput}
            spendingLimit={resumeId ? job?.spendingLimit : undefined}
            draft={draft}
            selection={paidSelection}
            setSelection={setPaidSelection}
            opened
            close={closeDialog}
            submit={(input, track) => void startPaid(input, track)}
          />
        </Suspense>
      )}
      {dialog === 'brand-kits' && (
        <Suspense fallback={null}>
          <BrandKitDialog
            opened
            close={closeDialog}
            draft={draft}
            kits={brandKits.kits}
            loading={brandKits.loading}
            saveKit={async (kit) => {
              await brandKits.save(kit);
            }}
            removeKit={brandKits.remove}
            apply={applyKit}
          />
        </Suspense>
      )}
      <OpenProjectDialog
        incoming={library.incoming}
        opened={dialog === 'import'}
        close={library.closeIncoming}
        open={(next) => void library.replaceDraft(next)}
      />
      <LocalGenerationDialog
        opened={dialog === 'local'}
        close={closeDialog}
        local={local}
        busy={busy && !running}
      />
      <DiagnosticsDialog opened={dialog === 'diagnostics'} close={closeDialog} settings={local.settings} />
      <ModelManagerDialog
        opened={dialog === 'model-manager'}
        close={closeDialog}
        settings={local.settings}
        busy={busy}
      />
      <QueueDialog
        opened={dialog === 'queue'}
        close={closeDialog}
        reenterCredentials={(id) => void reenterQueuedPaid(id)}
      />
      <PasteScriptDialog
        opened={dialog === 'script'}
        close={closeDialog}
        create={(scenes) => void library.replaceDraft({...draft, scenes})}
        setError={setError}
      />
      <ReplaceProjectDialog
        dialog={dialog}
        close={closeDialog}
        replace={(next) => void library.replaceDraft(next)}
      />
      <LocalReviewDialog
        opened={dialog === 'local-review'}
        close={() => setDialog('export')}
        review={local.review}
        setReview={local.setReview}
        busy={busy}
        hookLoading={local.hookLoading}
        generateHooks={() => void local.generateHooks()}
        upgrade={() => void local.upgradeDraft()}
        forceRegenerate={local.forceRegenerate}
        prepare={() => void local.prepareReview()}
      />
      <ExportDialog
        opened={dialog === 'export'}
        close={closeDialog}
        job={job}
        setJob={setJob}
        running={running}
        pollError={pollError}
        opening={library.opening}
        setError={setError}
        resumePaid={openPaid}
        reviewStoryboard={(id) => void local.openReview(id)}
        openGenerated={(id) => void library.openGenerated(id)}
      />
    </div>
  );
}
