import {
  ActionIcon,
  Alert,
  Button,
  Checkbox,
  ColorInput,
  FileInput,
  Group,
  Modal,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import {Trash2} from 'lucide-react';
import {useRef, useState} from 'react';
import {type BrandCard, defaultBrandPalette, exportBrandingSchema} from '../../src/branding.ts';
import {errorMessage} from '../../src/errors.ts';
import type {SavedBrandKit} from '../brand-kit-state.ts';
import {CaptionSettings} from '../components/caption-settings.tsx';
import type {Draft, DraftBranding} from '../model.ts';

const emptyCard: BrandCard = {enabled: false};
const maxLogoBytes = 10 * 1024 * 1024;
const allowedLogoTypes = ['image/png', 'image/jpeg', 'image/webp'];

export function BrandKitDialog({
  opened,
  close,
  draft,
  kits,
  loading,
  saveKit,
  removeKit,
  apply,
}: {
  opened: boolean;
  close: () => void;
  draft: Draft;
  kits: SavedBrandKit[];
  loading: boolean;
  saveKit: (kit: Omit<SavedBrandKit, 'id' | 'createdAt'>) => Promise<void>;
  removeKit: (id: string) => Promise<void>;
  apply: (branding: DraftBranding, captionStyle: Draft['captionStyle']) => void;
}) {
  const [name, setName] = useState(draft.branding?.name ?? '');
  const [palette, setPalette] = useState(draft.branding?.palette ?? defaultBrandPalette);
  const [logo, setLogo] = useState(draft.branding?.logo);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [titleCard, setTitleCard] = useState<BrandCard>(draft.branding?.titleCard ?? emptyCard);
  const [endCard, setEndCard] = useState<BrandCard>(draft.branding?.endCard ?? emptyCard);
  const [captionStyle, setCaptionStyle] = useState(draft.captionStyle);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const logoLoad = useRef(0);

  async function chooseLogo(file: File | null) {
    const request = ++logoLoad.current;
    setSelectedFile(file);
    if (!file) {
      setLogo(undefined);
      setError('');
      return;
    }
    if (!allowedLogoTypes.includes(file.type)) {
      setError('Choose a PNG, JPEG or WebP logo image.');
      setSelectedFile(null);
      return;
    }
    if (file.size > maxLogoBytes) {
      setError('Logo images must be 10 MB or smaller.');
      setSelectedFile(null);
      return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      try {
        if (request !== logoLoad.current) return;
        if (bitmap.width > 4096 || bitmap.height > 4096) {
          setError('Logo images must be no larger than 4096 pixels per side.');
          setSelectedFile(null);
          return;
        }
      } finally {
        bitmap.close();
      }
      if (request !== logoLoad.current) return;
      setError('');
      setLogo({name: file.name, kind: 'image', source: file});
    } catch (problem) {
      if (request !== logoLoad.current) return;
      setError(`Could not read the logo image: ${errorMessage(problem)}`);
      setSelectedFile(null);
    }
  }

  function currentBranding(): DraftBranding | undefined {
    const parsed = exportBrandingSchema.safeParse({
      name: name.trim() || undefined,
      palette,
      titleCard,
      endCard,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Fix invalid brand-kit settings.');
      return;
    }
    return {...parsed.data, logo};
  }

  async function saveCurrent() {
    if (!name.trim()) {
      setError('Enter a name for this brand kit.');
      return;
    }
    const branding = currentBranding();
    if (!branding) return;
    setSaving(true);
    setError('');
    try {
      await saveKit({name: name.trim(), branding, captionStyle});
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setSaving(false);
    }
  }

  async function deleteKit(kit: SavedBrandKit) {
    if (!window.confirm(`Permanently delete the "${kit.name}" brand kit?`)) return;
    setError('');
    try {
      await removeKit(kit.id);
    } catch (problem) {
      setError(errorMessage(problem));
    }
  }

  function applyAndClose(branding: DraftBranding, style: Draft['captionStyle']) {
    apply(branding, style);
    close();
  }

  function applyCurrent() {
    const branding = currentBranding();
    if (branding) applyAndClose(branding, captionStyle);
  }

  return (
    <Modal opened={opened} onClose={close} title="Brand kits" size="lg">
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          Reuse colours, a logo, caption styling and optional opening/closing cards. Applying a kit leaves
          your scenes, narration and timing unchanged.
        </Text>
        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}
        <Stack gap="xs">
          <Text fw={600}>Saved kits</Text>
          {loading && (
            <Text size="sm" c="dimmed">
              Loading brand kits…
            </Text>
          )}
          {!loading && !kits.length && (
            <Text size="sm" c="dimmed">
              No saved kits yet.
            </Text>
          )}
          {kits.map((kit) => (
            <Group key={kit.id} justify="space-between" wrap="nowrap" className="brand-kit-row">
              <div>
                <Text size="sm" fw={600}>
                  {kit.name}
                </Text>
                <Text size="xs" c="dimmed">
                  {kit.branding.logo ? `Logo: ${kit.branding.logo.name} · ` : ''}
                  Saved {new Date(kit.createdAt).toLocaleDateString()}
                </Text>
              </div>
              <Group gap="xs" wrap="nowrap">
                <Button size="compact-sm" onClick={() => applyAndClose(kit.branding, kit.captionStyle)}>
                  Apply
                </Button>
                <ActionIcon
                  variant="subtle"
                  color="red"
                  aria-label={`Delete ${kit.name} brand kit`}
                  onClick={() => void deleteKit(kit)}
                >
                  <Trash2 size={15} />
                </ActionIcon>
              </Group>
            </Group>
          ))}
        </Stack>
        <Stack gap="sm">
          <Text fw={600}>Create or update the current brand</Text>
          <TextInput
            label="Brand kit name"
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <Group grow>
            <ColorInput
              label="Primary"
              format="hex"
              value={palette.primary}
              onChange={(primary) => setPalette({...palette, primary})}
            />
            <ColorInput
              label="Secondary"
              format="hex"
              value={palette.secondary}
              onChange={(secondary) => setPalette({...palette, secondary})}
            />
          </Group>
          <Group grow>
            <ColorInput
              label="Accent"
              format="hex"
              value={palette.accent}
              onChange={(accent) => setPalette({...palette, accent})}
            />
            <ColorInput
              label="Card background"
              format="hex"
              value={palette.background}
              onChange={(background) => setPalette({...palette, background})}
            />
          </Group>
          <FileInput
            label="Logo image"
            description="PNG, JPEG or WebP; maximum 10 MB. It is embedded in the project when exported."
            accept=".png,.jpg,.jpeg,.webp"
            value={selectedFile}
            onChange={chooseLogo}
            clearable
          />
          {logo && (
            <Group justify="space-between">
              <Text size="xs" c="dimmed">
                Current logo: {logo.name}
              </Text>
              <Button
                size="compact-xs"
                variant="subtle"
                onClick={() => {
                  logoLoad.current += 1;
                  setSelectedFile(null);
                  setLogo(undefined);
                }}
              >
                Remove logo
              </Button>
            </Group>
          )}
          <Checkbox
            label="Show title card over the opening scene"
            checked={titleCard.enabled}
            onChange={(event) => setTitleCard({...titleCard, enabled: event.currentTarget.checked})}
          />
          <TextInput
            label="Title card title"
            description="Leave blank to use the project title."
            value={titleCard.title ?? ''}
            disabled={!titleCard.enabled}
            onChange={(event) => setTitleCard({...titleCard, title: event.currentTarget.value || undefined})}
          />
          <Textarea
            label="Title card subtitle"
            maxLength={400}
            value={titleCard.subtitle ?? ''}
            disabled={!titleCard.enabled}
            onChange={(event) =>
              setTitleCard({...titleCard, subtitle: event.currentTarget.value || undefined})
            }
          />
          <Checkbox
            label="Show end card over the closing scene"
            checked={endCard.enabled}
            onChange={(event) => setEndCard({...endCard, enabled: event.currentTarget.checked})}
          />
          <TextInput
            label="End card title"
            value={endCard.title ?? ''}
            disabled={!endCard.enabled}
            onChange={(event) => setEndCard({...endCard, title: event.currentTarget.value || undefined})}
          />
          <Textarea
            label="End card subtitle"
            maxLength={400}
            value={endCard.subtitle ?? ''}
            disabled={!endCard.enabled}
            onChange={(event) => setEndCard({...endCard, subtitle: event.currentTarget.value || undefined})}
          />
          <CaptionSettings value={captionStyle} change={setCaptionStyle} />
          <Group justify="flex-end">
            <Button variant="default" onClick={applyCurrent}>
              Apply without saving
            </Button>
            <Button loading={saving} disabled={loading} onClick={() => void saveCurrent()}>
              Save kit
            </Button>
          </Group>
        </Stack>
      </Stack>
    </Modal>
  );
}
