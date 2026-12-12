import {ActionIcon, Button, NumberInput, Select, Switch, Textarea, Tooltip} from '@mantine/core';
import {Film, Image as ImageIcon, Layers, Music2, Plus, X} from 'lucide-react';
import {memo, useRef} from 'react';
import {defaultMusicVolume} from '../../src/audio-mix.ts';
import {aspectRatioSchema, defaultAspectRatio} from '../../src/scene-layout.ts';
import {type Asset, type Draft, type DraftScene, sceneNumber, secondsFor} from '../model.ts';
import {AudioMixSettings} from './audio-mix-settings.tsx';
import {CaptionSettings} from './caption-settings.tsx';
import {ExportQualitySettings} from './export-quality-settings.tsx';
import {Thumbnail} from './preview.tsx';
import {PronunciationSettings} from './pronunciation-settings.tsx';

const SceneRow = memo(function SceneRow({
  scene,
  index,
  selected,
  select,
}: {
  scene: DraftScene;
  index: number;
  selected: boolean;
  select: (id: string) => void;
}) {
  const video = scene.media?.kind === 'video';
  return (
    <button
      type="button"
      className={`scene-row ${selected ? 'selected' : ''}`}
      onClick={() => select(scene.id)}
      aria-pressed={selected}
    >
      <Thumbnail media={scene.media} />
      <span className="row-content">
        <span className="row-title">
          <span className="row-index">{sceneNumber(index)}</span>
          {scene.name}
        </span>
        <span className="row-copy">{scene.narration || 'Add narration'}</span>
        <span className="row-meta">
          {video ? <Film size={12} /> : <ImageIcon size={12} />}
          {video ? 'Video' : scene.media ? 'Image' : 'No visual'} <span>·</span>{' '}
          {secondsFor(scene).toFixed(1)}s
        </span>
      </span>
    </button>
  );
});

function Soundtrack({
  music,
  volume = defaultMusicVolume,
  setDraft,
}: {
  music?: Asset;
  volume?: number;
  setDraft: (update: (draft: Draft) => Draft) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <div className="music-box">
      <div className="icon-tile">
        <Music2 size={17} />
      </div>
      <div>
        <strong>Soundtrack</strong>
        <span>{music?.name ?? 'Optional background audio'}</span>
      </div>
      <ActionIcon
        variant="subtle"
        color="gray"
        aria-label={music ? 'Remove soundtrack' : 'Upload soundtrack'}
        onClick={() =>
          music ? setDraft((current) => ({...current, music: undefined})) : picker.current?.click()
        }
      >
        {music ? <X size={16} /> : <Plus size={17} />}
      </ActionIcon>
      {music && (
        <NumberInput
          label="Soundtrack volume (%)"
          min={0}
          hideControls
          max={100}
          value={Math.round(volume * 100)}
          onChange={(value) => {
            if (typeof value === 'number' && value >= 0 && value <= 100)
              setDraft((current) => ({...current, musicVolume: value / 100}));
          }}
        />
      )}
      <input
        type="file"
        accept="audio/*"
        hidden
        ref={picker}
        aria-label="Soundtrack file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file)
            setDraft((current) => ({...current, music: {name: file.name, kind: 'audio', source: file}}));
          event.target.value = '';
        }}
      />
    </div>
  );
}

export function ScenePanel({
  draft,
  selectedId,
  select,
  addScene,
  setDraft,
}: {
  draft: Draft;
  selectedId: string;
  select: (id: string) => void;
  addScene: () => void;
  setDraft: (update: (draft: Draft) => Draft) => void;
}) {
  return (
    <section className="panel scene-panel" aria-label="Storyboard scenes">
      <div className="panel-heading">
        <div>
          <Layers size={16} /> <h2>Scenes</h2> <span className="count">{draft.scenes.length}</span>
        </div>
        <Tooltip label="Add scene">
          <ActionIcon variant="default" aria-label="Add scene" onClick={addScene}>
            <Plus size={17} />
          </ActionIcon>
        </Tooltip>
      </div>
      <div className="scene-list">
        {draft.scenes.map((scene, i) => (
          <SceneRow
            key={scene.id}
            scene={scene}
            index={i}
            selected={scene.id === selectedId}
            select={select}
          />
        ))}
        <Button
          fullWidth
          variant="subtle"
          color="gray"
          className="add-scene"
          leftSection={<Plus size={15} />}
          onClick={addScene}
        >
          Add scene
        </Button>
      </div>
      <Switch
        m="md"
        label="Burn captions into MP4"
        description="Applies to preview and export. SRT/VTT downloads remain available."
        checked={draft.showCaptions !== false}
        onChange={(event) => {
          const showCaptions = event.currentTarget.checked;
          setDraft((current) => ({...current, showCaptions}));
        }}
      />
      <Select
        mx="md"
        label="Canvas aspect ratio"
        description="Applies to preview and exported video."
        data={[
          {value: 'portrait', label: 'Portrait (9:16)'},
          {value: 'square', label: 'Square (1:1)'},
          {value: 'landscape', label: 'Landscape (16:9)'},
        ]}
        value={draft.aspectRatio ?? defaultAspectRatio}
        onChange={(value) => {
          const parsed = aspectRatioSchema.safeParse(value);
          if (parsed.success) setDraft((current) => ({...current, aspectRatio: parsed.data}));
        }}
      />
      <Textarea
        mx="md"
        label="Shared art direction"
        description="Used for generated visuals unless a scene has its own override."
        maxLength={500}
        value={draft.artDirection ?? ''}
        onChange={(event) => {
          const artDirection = event.currentTarget.value;
          setDraft((current) => ({...current, artDirection: artDirection || undefined}));
        }}
      />
      <Textarea
        mx="md"
        label="Source material"
        description="Passages and links saved with this project. URLs are not fetched."
        maxLength={8000}
        value={draft.sourceMaterial ?? ''}
        onChange={(event) => {
          const sourceMaterial = event.currentTarget.value;
          setDraft((current) => ({
            ...current,
            sourceMaterial: sourceMaterial || undefined,
            scenes:
              sourceMaterial === current.sourceMaterial
                ? current.scenes
                : current.scenes.map((scene) => ({...scene, sourceVerified: false})),
          }));
        }}
      />
      <ExportQualitySettings
        aspectRatio={draft.aspectRatio}
        value={draft.exportQuality}
        change={(exportQuality) => setDraft((current) => ({...current, exportQuality}))}
      />
      <CaptionSettings
        value={draft.captionStyle}
        change={(captionStyle) => setDraft((current) => ({...current, captionStyle}))}
      />
      <PronunciationSettings draft={draft} selectedId={selectedId} setDraft={setDraft} />
      <Soundtrack music={draft.music} volume={draft.musicVolume} setDraft={setDraft} />
      <AudioMixSettings
        value={draft.audioMix}
        change={(patch) => setDraft((current) => ({...current, audioMix: {...current.audioMix, ...patch}}))}
      />
    </section>
  );
}
