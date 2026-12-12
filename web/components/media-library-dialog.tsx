import {Alert, Button, Group, Modal, TextInput} from '@mantine/core';
import {Trash2} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {errorMessage} from '../../src/errors.ts';
import {assetBlob} from '../assets.ts';
import {
  deleteMediaLibraryAsset,
  listMediaLibrary,
  type MediaLibraryEntry,
  maxMediaLibraryAssetBytes,
  mediaLibraryAsset,
  saveMediaLibraryAsset,
  searchMediaLibrary,
} from '../media-library.ts';
import type {Asset} from '../model.ts';
import {Thumbnail} from './preview.tsx';

export function MediaLibraryDialog({
  opened,
  close,
  current,
  applyAsset,
}: {
  opened: boolean;
  close: () => void;
  current?: Asset;
  applyAsset: (asset: Asset) => void;
}) {
  const [entries, setEntries] = useState<MediaLibraryEntry[]>([]);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<Asset>();
  const [name, setName] = useState('');
  const [tags, setTags] = useState('');
  const [attribution, setAttribution] = useState('');
  const [license, setLicense] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setEntries(await listMediaLibrary());
      setError('');
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (opened) void refresh();
  }, [opened, refresh]);

  function chooseFile(file?: File) {
    if (!file) return;
    const isVideo = file.type === 'video/mp4' || /\.mp4$/i.test(file.name);
    if (!isVideo && !file.type.startsWith('image/')) {
      setError('Choose an image or an MP4 clip.');
      return;
    }
    if (file.size > maxMediaLibraryAssetBytes) {
      setError('Media library files must be 100 MB or smaller.');
      return;
    }
    setSource({name: file.name, kind: isVideo ? 'video' : 'image', source: file});
    setName(file.name);
    setTags('');
    setAttribution('');
    setLicense('');
    setError('');
  }

  function chooseCurrent() {
    if (!current) return;
    setSource(current);
    setName(current.name);
    setTags(current.tags?.join(', ') ?? '');
    setAttribution(current.attribution ?? '');
    setLicense(current.license ?? '');
    setError('');
  }

  async function save() {
    if (!source) return;
    setLoading(true);
    try {
      await saveMediaLibraryAsset(source, {name, tags: tags.split(','), attribution, license}, assetBlob);
      setEntries(await listMediaLibrary());
      setSource(undefined);
      setName('');
      setTags('');
      setAttribution('');
      setLicense('');
      setError('');
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setLoading(false);
    }
  }

  async function remove(entry: MediaLibraryEntry) {
    if (
      !window.confirm(
        `Delete "${entry.name}" from the media library? Projects already using it are unaffected.`,
      )
    )
      return;
    setLoading(true);
    try {
      await deleteMediaLibraryAsset(entry.id);
      setEntries(await listMediaLibrary());
      setError('');
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setLoading(false);
    }
  }

  const visibleEntries = searchMediaLibrary(entries, query);

  return (
    <Modal opened={opened} onClose={close} title="Media library" size="lg">
      <p className="modal-note">
        The library stores a separate local copy. Reusing an item copies it into this project, so deleting the
        library entry later will not affect the project. Attribution and licence notes travel with reused
        media.
      </p>
      <Group>
        <Button variant="default" disabled={loading} onClick={() => picker.current?.click()}>
          Add media file
        </Button>
        {current && (
          <Button variant="default" disabled={loading} onClick={chooseCurrent}>
            Save current scene visual
          </Button>
        )}
      </Group>
      <input
        type="file"
        hidden
        ref={picker}
        accept="image/*,video/mp4,.mp4"
        aria-label="Media library file"
        onChange={(event) => {
          chooseFile(event.currentTarget.files?.[0]);
          event.currentTarget.value = '';
        }}
      />
      {source && (
        <div className="media-library-form">
          <TextInput
            label="Name"
            maxLength={200}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <TextInput
            label="Search tags"
            description="Separate tags with commas."
            maxLength={800}
            value={tags}
            onChange={(event) => setTags(event.currentTarget.value)}
          />
          <TextInput
            label="Attribution"
            maxLength={500}
            value={attribution}
            onChange={(event) => setAttribution(event.currentTarget.value)}
          />
          <TextInput
            label="Licence"
            maxLength={500}
            value={license}
            onChange={(event) => setLicense(event.currentTarget.value)}
          />
          <Button loading={loading} disabled={!name.trim()} onClick={() => void save()}>
            Save copy to library
          </Button>
        </div>
      )}
      <TextInput
        mt="md"
        label="Search media"
        placeholder="Search names, tags, attribution, or licences"
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      {error && (
        <Alert mt="sm" color="red" role="alert" title="Media library">
          {error}
        </Alert>
      )}
      {!visibleEntries.length && !loading && <p className="modal-note">No matching media in this browser.</p>}
      {visibleEntries.map((entry) => (
        <div className="media-library-entry" key={entry.id}>
          <Thumbnail media={{name: entry.name, kind: entry.kind, source: entry.blob}} />
          <div className="media-library-detail">
            <strong>{entry.name}</strong>
            <span>
              {entry.kind} · {(entry.blob.size / 1024 / 1024).toFixed(1)} MB ·{' '}
              {new Date(entry.savedAt).toLocaleString()}
            </span>
            <span>Tags: {entry.tags.join(', ') || 'None'}</span>
            <span>Attribution: {entry.attribution || 'Not recorded'}</span>
            <span>Licence: {entry.license || 'Not recorded'}</span>
          </div>
          <Group gap="xs">
            <Button
              size="compact-sm"
              disabled={loading}
              onClick={() => {
                applyAsset(mediaLibraryAsset(entry));
                close();
              }}
            >
              Use in scene
            </Button>
            <Button
              size="compact-sm"
              variant="subtle"
              color="red"
              disabled={loading}
              aria-label={`Delete ${entry.name}`}
              onClick={() => void remove(entry)}
            >
              <Trash2 size={15} />
            </Button>
          </Group>
        </div>
      ))}
    </Modal>
  );
}
