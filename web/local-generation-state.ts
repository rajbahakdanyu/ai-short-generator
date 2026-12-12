import {useLocalStorage} from '@mantine/hooks';
import {useState} from 'react';
import {errorMessage} from '../src/errors.ts';
import {localSettings} from '../src/local-settings.ts';
import type {LocalStoryboard} from '../src/local-storyboard.ts';
import {getJson, post, startJob} from './api.ts';
import {type HookReview, localReviewNeedsHookApproval} from './hook-review.ts';
import {failedJob} from './job-state.ts';
import type {Job, StudioDialog} from './model.ts';

export type LocalTab = 'short' | 'models';
export type LocalReview = HookReview & {
  id: string;
  sceneIds: string[];
  format: 'illustrated' | 'animated';
  targetDurationSeconds: number;
  audience: 'general' | 'beginner' | 'intermediate';
};
type Manifest = LocalStoryboard & {
  settings: Pick<LocalReview, 'format' | 'targetDurationSeconds' | 'audience'> & {style: string};
};

export function useLocalGeneration({
  running,
  setJob,
  setDialog,
  setError,
}: {
  running: boolean;
  setJob: (job: Job) => void;
  setDialog: (dialog?: StudioDialog) => void;
  setError: (message: string) => void;
}) {
  const [settings, setSettings] = useLocalStorage({
    key: 'short-studio-local-settings',
    defaultValue: localSettings.parse({}),
  });
  const [tab, setTab] = useState<string | null>('short');
  const [topic, setTopic] = useState('');
  const [sourceMaterial, setSourceMaterial] = useState('');
  const [factChecked, setFactChecked] = useState(false);
  const [forceRegenerate, setForceRegenerate] = useState(false);
  const [review, setReview] = useState<LocalReview>();
  const [hookLoading, setHookLoading] = useState(false);

  function open(next: LocalTab, suggestedTopic?: string) {
    if (suggestedTopic) setTopic((current) => current || suggestedTopic);
    setTab(next);
    setDialog('local');
  }

  async function start(reviewFirst: boolean) {
    setJob({phase: 'Preparing scenes', progress: 0});
    setDialog('export');
    try {
      const id = await startJob('local', {
        mode: reviewFirst ? 'plan' : 'direct',
        topic,
        sourceMaterial: sourceMaterial || undefined,
        forceRegenerate,
        ...settings,
        style: settings.style.trim() || undefined,
      });
      setJob({id, phase: 'Preparing scenes', progress: 0});
      if (!reviewFirst) setForceRegenerate(false);
    } catch (issue) {
      setJob(failedJob(issue));
    }
  }

  async function openReview(id: string) {
    if (review?.id === id) {
      setDialog('local-review');
      return;
    }
    try {
      const [{manifest}, status] = await Promise.all([
        getJson<{manifest: Manifest}>(`jobs/${id}/draft`),
        getJson<Job>(`jobs/${id}`),
      ]);
      setForceRegenerate(status.forceRegenerate ?? false);
      setReview({
        id,
        board: {
          title: manifest.title,
          artDirection:
            manifest.artDirection ??
            (manifest.settings.format === 'illustrated' ? manifest.settings.style : undefined),
          sourceMaterial: manifest.sourceMaterial,
          scenes: manifest.scenes,
          pronunciations: manifest.pronunciations,
        },
        sceneIds: manifest.scenes.map(() => crypto.randomUUID()),
        format: manifest.settings.format,
        targetDurationSeconds: manifest.settings.targetDurationSeconds,
        audience: manifest.settings.audience,
      });
      setDialog('local-review');
    } catch (issue) {
      setError(errorMessage(issue));
    }
  }

  async function prepareReview() {
    if (!review || running || hookLoading) return;
    if (localReviewNeedsHookApproval(review)) return;
    setDialog('export');
    try {
      await post('local', {mode: 'prepare', planId: review.id, board: review.board});
      setJob({id: review.id, phase: 'Preparing scenes', progress: 0});
      setReview(undefined);
      setForceRegenerate(false);
    } catch (issue) {
      setJob(failedJob(issue, {id: review.id, hasStoryboard: true}));
    }
  }

  async function generateHooks() {
    if (!review || running || hookLoading) return;
    const current = review;
    const narrations = current.board.scenes.map((scene) => scene.narration);
    if (!narrations[0]) {
      setError('Add an opening scene before generating hook alternatives.');
      return;
    }
    setHookLoading(true);
    setError('');
    setReview((value) =>
      value?.id === current.id
        ? {
            ...value,
            hookAlternatives: undefined,
            hookOriginal: undefined,
            hookContext: undefined,
            hookChoice: undefined,
          }
        : value,
    );
    try {
      const response = await post('hooks', {narrations, scriptModel: settings.scriptModel});
      const result: {hooks: string[]} = await response.json();
      setReview((value) =>
        value && value.id === current.id
          ? {
              ...value,
              hookAlternatives: result.hooks,
              hookOriginal: narrations[0],
              hookContext: narrations.slice(1),
              hookChoice: undefined,
            }
          : value,
      );
    } catch (issue) {
      setError(errorMessage(issue));
    } finally {
      setHookLoading(false);
    }
  }

  return {
    settings,
    setSettings,
    tab,
    setTab,
    topic,
    setTopic,
    sourceMaterial,
    setSourceMaterial,
    factChecked,
    setFactChecked,
    forceRegenerate,
    setForceRegenerate,
    review,
    setReview,
    hookLoading,
    open,
    start,
    openReview,
    generateHooks,
    prepareReview,
  };
}

export type LocalGeneration = ReturnType<typeof useLocalGeneration>;
