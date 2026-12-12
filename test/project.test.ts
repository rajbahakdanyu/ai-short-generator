import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {defaultBrandPalette} from '../src/branding.ts';
import {exportQualitySchema, resolveExportQuality} from '../src/export-quality.ts';
import {captionIssue, projectSchema, storyboardSchema} from '../src/project.ts';
import {downloadAsset} from '../src/providers/asset-download.ts';
import {paidProviders} from '../src/providers/config.ts';
import {readProviderBytes, request} from '../src/providers/http.ts';
import {generateClip} from '../src/providers/video.ts';
import {openDraftFile} from '../web/draft-file.ts';
import {type MediaLibraryEntry, mediaLibraryAsset, searchMediaLibrary} from '../web/media-library.ts';
import {importFolder} from '../web/project-import.ts';
import {
  applyBrandKit,
  applySelectedRewrite,
  durationBudgetStatus,
  exportSceneTiming,
  exportStoryboard,
  newRecording,
  newVisual,
  patchSceneWithInvalidation,
  restoreSceneVersion,
  withPronunciations,
} from '../web/scene-state.ts';

const scene = {
  name: 'Opening shot',
  narration: 'Hello world.',
  kokoroVoice: 'af_heart',
  sources: 'Reference notes',
  image: 'scene-1.jpg',
  audio: 'scene-1.wav',
  frames: 60,
  captions: [{text: 'Hello world.', start: 0, end: 2}],
} as const;

test('export quality presets keep aspect ratio and custom settings reject unsupported values', () => {
  const {width, height, crf} = resolveExportQuality('landscape', {preset: 'compact'});
  assert.deepEqual({width, height, crf}, {width: 960, height: 540, crf: 26});
  assert.equal(resolveExportQuality('square', {preset: 'high'}).crf, 14);
  assert.equal(exportQualitySchema.safeParse({preset: 'custom', resolution: 721, crf: 18}).success, false);
  assert.equal(exportQualitySchema.safeParse({preset: 'custom', resolution: 720, crf: 33}).success, false);
});

test('unversioned prepared projects preserve editable metadata when saved again', () => {
  const input = {title: 'Demo', scenes: [scene], music: 'music.wav', musicVolume: 0.21};
  const prepared = projectSchema.parse(input);
  assert.deepEqual(projectSchema.parse(JSON.parse(JSON.stringify(prepared))), {
    ...input,
    aspectRatio: 'portrait',
    version: 1,
  });
});

test('source material and claim review status survive project, storyboard, and folder round-trips', async () => {
  const sourceMaterial = 'https://example.test/source - An exact source passage.';
  const draft = {
    title: 'Sourced short',
    sourceMaterial,
    scenes: [
      {
        id: 'scene-id',
        name: 'Opening',
        narration: 'A sourced fact.',
        sources: 'Source passage for this claim.',
        sourceVerified: false,
      },
    ],
  };
  const storyboard = exportStoryboard(draft);
  assert.equal(storyboard.sourceMaterial, sourceMaterial);
  assert.equal(storyboard.scenes[0].sourceVerified, false);
  assert.equal(storyboardSchema.parse(storyboard).sourceMaterial, sourceMaterial);

  const project = projectSchema.parse({
    title: 'Sourced short',
    sourceMaterial,
    scenes: [{...scene, sourceVerified: false}],
  });
  const files = [
    new File([JSON.stringify(project)], 'project.json'),
    new File(['image'], 'scene-1.jpg'),
    new File(['audio'], 'scene-1.wav'),
  ];
  for (const file of files.slice(1))
    Object.defineProperty(file, 'webkitRelativePath', {value: `assets/${file.name}`});
  const imported = await importFolder(files);
  assert.equal(imported.sourceMaterial, sourceMaterial);
  assert.equal(imported.scenes[0].sourceVerified, false);
});

test('media credits survive project and storyboard round-trips', async () => {
  const credits = {
    mediaAttribution: 'A. Artist',
    mediaLicense: 'CC BY 4.0',
    mediaTags: ['space', 'nebula'],
  };
  const project = projectSchema.parse({title: 'Credited short', scenes: [{...scene, ...credits}]});
  assert.deepEqual(
    {
      attribution: project.scenes[0].mediaAttribution,
      license: project.scenes[0].mediaLicense,
      tags: project.scenes[0].mediaTags,
    },
    {attribution: credits.mediaAttribution, license: credits.mediaLicense, tags: credits.mediaTags},
  );
  const exported = exportStoryboard({
    title: 'Credited short',
    scenes: [
      {
        id: 'scene-id',
        name: 'Opening',
        narration: 'A sourced fact.',
        media: {
          name: 'nebula.jpg',
          kind: 'image',
          source: new Blob(['image']),
          tags: credits.mediaTags,
          attribution: credits.mediaAttribution,
          license: credits.mediaLicense,
        },
      },
    ],
  });
  assert.equal(exported.scenes[0].mediaAttribution, credits.mediaAttribution);
  assert.equal(exported.scenes[0].mediaLicense, credits.mediaLicense);
  assert.deepEqual(exported.scenes[0].mediaTags, credits.mediaTags);
  const storyboard = storyboardSchema.parse({
    title: 'Credited short',
    scenes: [{...scene, ...credits, audio: undefined, frames: undefined, captions: undefined}],
  });
  assert.deepEqual(storyboard.scenes[0].mediaTags, credits.mediaTags);

  const files = [
    new File([JSON.stringify(project)], 'project.json'),
    new File(['image'], 'scene-1.jpg'),
    new File(['audio'], 'scene-1.wav'),
  ];
  for (const file of files.slice(1))
    Object.defineProperty(file, 'webkitRelativePath', {value: `assets/${file.name}`});
  const imported = await importFolder(files);
  assert.equal(imported.scenes[0].media?.attribution, credits.mediaAttribution);
  assert.equal(imported.scenes[0].media?.license, credits.mediaLicense);
  assert.deepEqual(imported.scenes[0].media?.tags, credits.mediaTags);
});

test('media library search covers rights metadata and reused assets are independent copies', async () => {
  const blob = new Blob(['image bytes'], {type: 'image/jpeg'});
  const entry: MediaLibraryEntry = {
    id: '123e4567-e89b-42d3-a456-426614174000',
    savedAt: 1,
    name: 'Nebula',
    kind: 'image',
    blob,
    tags: ['space', 'deep field'],
    attribution: 'A. Artist',
    license: 'CC BY 4.0',
  };
  assert.equal(searchMediaLibrary([entry], 'deep').length, 1);
  assert.equal(searchMediaLibrary([entry], 'artist').length, 1);
  assert.equal(searchMediaLibrary([entry], 'cc by').length, 1);
  assert.equal(searchMediaLibrary([entry], 'unrelated').length, 0);

  const reused = mediaLibraryAsset(entry);
  assert.notEqual(reused.source, blob);
  assert.ok(reused.source instanceof Blob);
  assert.deepEqual(await reused.source.arrayBuffer(), await blob.arrayBuffer());
  assert.deepEqual(reused.tags, entry.tags);
  assert.equal(reused.attribution, entry.attribution);
  assert.equal(reused.license, entry.license);
});

test('video trim and playback settings persist and reject invalid ranges', () => {
  const video = {
    ...scene,
    image: undefined,
    video: 'scene-1.mp4',
    videoStart: 0.5,
    videoEnd: 1.75,
    videoSpeed: 1.5,
    videoPlayback: 'freeze',
  };
  const project = projectSchema.parse({title: 'Demo', scenes: [video]});
  assert.equal(project.scenes[0].videoStart, 0.5);
  assert.equal(project.scenes[0].videoEnd, 1.75);
  assert.equal(project.scenes[0].videoSpeed, 1.5);
  assert.equal(project.scenes[0].videoPlayback, 'freeze');

  const board = storyboardSchema.parse({
    title: 'Demo',
    scenes: [{...video, audio: undefined, frames: undefined, captions: undefined}],
  });
  assert.equal(board.scenes[0].videoPlayback, 'freeze');

  for (const invalid of [
    {...video, videoEnd: 0.51},
    {...video, videoSpeed: 0.1},
    {...scene, videoStart: 0.5},
  ])
    assert.equal(projectSchema.safeParse({title: 'Demo', scenes: [invalid]}).success, false);
});

test('replacing a visual drops old clip settings but keeps narration and the scene transition', () => {
  const replacement = {kind: 'video' as const, name: 'shorter.mp4', source: new Blob(['video'])};
  const original = {
    ...scene,
    id: 'scene-id',
    voice: {kind: 'audio' as const, name: 'narration.wav', source: new Blob(['voice'])},
    videoStart: 2,
    videoEnd: 5,
    focalX: 20,
    motion: {mode: 'none' as const},
    transition: {type: 'fade' as const, durationFrames: 15},
  };
  const updated = patchSceneWithInvalidation(
    {...original, captions: [...original.captions]},
    newVisual(replacement),
  );
  const [exported] = exportStoryboard({title: 'Replacement', scenes: [updated]}).scenes;
  assert.equal(updated.media, replacement);
  assert.equal(updated.voice, original.voice);
  assert.deepEqual(exported.captions, original.captions);
  assert.deepEqual(exported.transition, original.transition);
  for (const setting of [exported.videoStart, exported.videoEnd, exported.focalX, exported.motion]) {
    assert.equal(setting, undefined);
  }
});

test('brand settings validate, persist, export without local paths, and apply without changing scenes', () => {
  const branding = {
    name: 'Northstar',
    palette: defaultBrandPalette,
    logo: 'brand-logo.png',
    titleCard: {enabled: true, title: 'Northstar'},
    endCard: {enabled: false},
  };
  const project = projectSchema.parse({title: 'Demo', branding, scenes: [scene]});
  assert.deepEqual(project.branding, branding);
  assert.equal(
    projectSchema.safeParse({
      title: 'Demo',
      branding: {...branding, palette: {...defaultBrandPalette, primary: 'not-a-colour'}},
      scenes: [scene],
    }).success,
    false,
  );
  assert.equal(
    projectSchema.safeParse({title: 'Demo', branding: {...branding, logo: '../logo.png'}, scenes: [scene]})
      .success,
    false,
  );

  const draft = {
    title: 'Demo',
    scenes: [
      {
        id: 'scene-id',
        name: 'Scene',
        narration: 'Hello',
        media: {kind: 'image' as const, name: 'scene.jpg', source: new Blob(['image'])},
      },
    ],
    branding: {
      ...branding,
      logo: {kind: 'image' as const, name: 'brand.png', source: new Blob(['logo'])},
    },
  };
  const exported = exportStoryboard(draft);
  assert.deepEqual(exported.branding, {
    name: branding.name,
    palette: branding.palette,
    titleCard: branding.titleCard,
    endCard: branding.endCard,
  });
  const applied = applyBrandKit(draft, draft.branding, {preset: 'documentary'});
  assert.equal(applied.scenes, draft.scenes);
  assert.notEqual(applied.branding, draft.branding);
  assert.deepEqual(applied.captionStyle, {preset: 'documentary'});
});

test('brand logos survive prepared-project and storyboard folder imports', async () => {
  const branding = {
    name: 'Northstar',
    palette: defaultBrandPalette,
    titleCard: {enabled: true, title: 'Northstar'},
  };
  async function importWithLogo(
    manifestName: 'project.json' | 'storyboard.json',
    manifest: unknown,
    logoPath: string,
  ) {
    const files = [new File([JSON.stringify(manifest)], manifestName)];
    Object.defineProperty(files[0], 'webkitRelativePath', {value: `brand/${manifestName}`});
    const sceneAssets =
      manifestName === 'project.json' ? ['assets/scene-1.jpg', 'assets/scene-1.wav'] : ['scene-1.jpg'];
    for (const name of [...sceneAssets, logoPath]) {
      const file = new File([name], name.split('/').at(-1) ?? 'asset');
      Object.defineProperty(file, 'webkitRelativePath', {value: `brand/${name}`});
      files.push(file);
    }
    return importFolder(files);
  }

  const project = await importWithLogo(
    'project.json',
    {title: 'Branded', branding: {...branding, logo: 'brand-logo.png'}, scenes: [scene]},
    'assets/brand-logo.png',
  );
  assert.deepEqual(project.branding?.palette, defaultBrandPalette);
  assert.equal(project.branding?.logo?.name, 'brand-logo.png');

  const board = await importWithLogo(
    'storyboard.json',
    {
      title: 'Branded',
      aspectRatio: 'square',
      branding: {...branding, logo: 'brand-logo.png'},
      scenes: [{name: 'Opening', narration: 'Hello', image: 'scene-1.jpg', focalX: 21, focalY: 72}],
    },
    'brand-logo.png',
  );
  assert.equal(board.branding?.logo?.name, 'brand-logo.png');
  assert.equal(board.aspectRatio, 'square');
  assert.deepEqual(
    {focalX: board.scenes[0].focalX, focalY: board.scenes[0].focalY},
    {focalX: 21, focalY: 72},
  );
});

test('video edit settings survive export requests and prepared project imports', async () => {
  const settings = {videoStart: 0.5, videoEnd: 1.75, videoSpeed: 2, videoPlayback: 'freeze' as const};
  const request = exportStoryboard({
    title: 'Video edit',
    aspectRatio: 'square',
    scenes: [
      {
        id: 'scene-id',
        name: 'Opening',
        narration: 'A clip.',
        media: {kind: 'video', name: 'source.mp4', source: new Blob(['video'])},
        ...settings,
      },
    ],
  });
  assert.deepEqual(
    {
      videoStart: request.scenes[0].videoStart,
      videoEnd: request.scenes[0].videoEnd,
      videoSpeed: request.scenes[0].videoSpeed,
      videoPlayback: request.scenes[0].videoPlayback,
    },
    settings,
  );
  assert.equal(request.aspectRatio, 'square');

  const manifest = {
    title: 'Video edit',
    aspectRatio: 'landscape',
    scenes: [{...scene, image: undefined, video: 'scene-1.mp4', ...settings}],
  };
  const files = [
    new File([JSON.stringify(manifest)], 'project.json'),
    new File(['video'], 'scene-1.mp4'),
    new File(['audio'], 'scene-1.wav'),
  ];
  for (const file of files.slice(1))
    Object.defineProperty(file, 'webkitRelativePath', {value: `assets/${file.name}`});
  const imported = await importFolder(files);
  assert.equal(imported.aspectRatio, 'landscape');
  assert.deepEqual(
    {
      videoStart: imported.scenes[0].videoStart,
      videoEnd: imported.scenes[0].videoEnd,
      videoSpeed: imported.scenes[0].videoSpeed,
      videoPlayback: imported.scenes[0].videoPlayback,
    },
    settings,
  );
});

test('aspect ratios validate and prepared project settings preserve the selected canvas', () => {
  const project = projectSchema.parse({title: 'Demo', aspectRatio: 'square', scenes: [scene]});
  assert.equal(project.aspectRatio, 'square');
  assert.equal(projectSchema.parse({title: 'Demo', scenes: [scene]}).aspectRatio, 'portrait');
  assert.equal(
    projectSchema.safeParse({title: 'Demo', aspectRatio: 'cinema', scenes: [scene]}).success,
    false,
  );
  assert.equal(
    storyboardSchema.parse({title: 'Demo', scenes: [{narration: 'Hello'}]}).aspectRatio,
    'portrait',
  );
});

test('scene focal points persist through exports and reject invalid framing', async () => {
  const focalPoint = {focalX: 15, focalY: 82};
  const draft = {
    title: 'Framing',
    scenes: [
      {
        id: 'scene-id',
        name: 'Opening',
        narration: 'A framed scene.',
        media: {kind: 'image' as const, name: 'scene.jpg', source: new Blob(['image'])},
        ...focalPoint,
      },
    ],
  };
  const request = exportStoryboard(draft);
  assert.deepEqual({focalX: request.scenes[0].focalX, focalY: request.scenes[0].focalY}, focalPoint);
  const project = projectSchema.parse({title: 'Framing', scenes: [{...scene, ...focalPoint}]});
  assert.deepEqual({focalX: project.scenes[0].focalX, focalY: project.scenes[0].focalY}, focalPoint);
  const storyboard = storyboardSchema.parse({
    title: 'Framing',
    scenes: [{narration: 'A framed scene.', image: 'scene.jpg', ...focalPoint}],
  });
  assert.deepEqual({focalX: storyboard.scenes[0].focalX, focalY: storyboard.scenes[0].focalY}, focalPoint);
  assert.equal(projectSchema.safeParse({title: 'Framing', scenes: [{...scene, focalX: 101}]}).success, false);
  assert.equal(
    projectSchema.safeParse({
      title: 'Framing',
      scenes: [{...scene, image: undefined, focalX: focalPoint.focalX}],
    }).success,
    false,
  );

  const manifest = {
    title: 'Framing',
    scenes: [{...scene, ...focalPoint}],
  };
  const files = [
    new File([JSON.stringify(manifest)], 'project.json'),
    new File(['image'], 'scene-1.jpg'),
    new File(['audio'], 'scene-1.wav'),
  ];
  for (const file of files.slice(1))
    Object.defineProperty(file, 'webkitRelativePath', {value: `assets/${file.name}`});
  const imported = await importFolder(files);
  assert.deepEqual({focalX: imported.scenes[0].focalX, focalY: imported.scenes[0].focalY}, focalPoint);
});

test('camera motion persists per scene and validates custom and no-motion settings', async () => {
  const motion = {
    mode: 'custom' as const,
    start: {x: -8, y: 4, zoom: 1.05},
    end: {x: 12, y: -6, zoom: 1.4},
    intensity: 0.65,
  };
  const project = projectSchema.parse({title: 'Motion', scenes: [{...scene, motion}]});
  assert.deepEqual(project.scenes[0].motion, motion);
  assert.deepEqual(
    projectSchema.parse({title: 'Motion', scenes: [{...scene, motion: {mode: 'none'}}]}).scenes[0].motion,
    {mode: 'none'},
  );
  assert.equal(
    projectSchema.safeParse({
      title: 'Motion',
      scenes: [{...scene, motion: {...motion, end: {...motion.end, zoom: 2.1}}}],
    }).success,
    false,
  );
  assert.equal(
    projectSchema.safeParse({
      title: 'Motion',
      scenes: [{...scene, image: undefined, motion}],
    }).success,
    false,
  );

  const exported = exportStoryboard({
    title: 'Motion',
    scenes: [
      {
        id: 'scene-id',
        name: 'Opening',
        narration: 'Moving scene.',
        media: {kind: 'image', name: 'scene.jpg', source: new Blob(['image'])},
        motion,
      },
    ],
  });
  assert.deepEqual(exported.scenes[0].motion, motion);
  const files = [
    new File([JSON.stringify({title: 'Motion', scenes: [{...scene, motion}]})], 'project.json'),
    new File(['image'], 'scene-1.jpg'),
    new File(['audio'], 'scene-1.wav'),
  ];
  for (const file of files.slice(1))
    Object.defineProperty(file, 'webkitRelativePath', {value: `assets/${file.name}`});
  const imported = await importFolder(files);
  assert.deepEqual(imported.scenes[0].motion, motion);
});

test('scene transitions persist and validate their visual transition duration', async () => {
  const transition = {type: 'crossfade' as const, durationFrames: 15};
  const project = projectSchema.parse({title: 'Transitions', scenes: [{...scene, transition}]});
  assert.deepEqual(project.scenes[0].transition, transition);
  assert.equal(
    projectSchema.safeParse({
      title: 'Transitions',
      scenes: [{...scene, transition: {type: 'fade', durationFrames: 121}}],
    }).success,
    false,
  );

  const exported = exportStoryboard({
    title: 'Transitions',
    scenes: [
      {
        id: 'scene-id',
        name: 'Opening',
        narration: 'Transition test.',
        media: {kind: 'image', name: 'scene.jpg', source: new Blob(['image'])},
        transition,
      },
    ],
  });
  assert.deepEqual(exported.scenes[0].transition, transition);
  const files = [
    new File([JSON.stringify({title: 'Transitions', scenes: [{...scene, transition}]})], 'project.json'),
    new File(['image'], 'scene-1.jpg'),
    new File(['audio'], 'scene-1.wav'),
  ];
  for (const file of files.slice(1))
    Object.defineProperty(file, 'webkitRelativePath', {value: `assets/${file.name}`});
  const imported = await importFolder(files);
  assert.deepEqual(imported.scenes[0].transition, transition);
});

test('legacy prepared-project and storyboard fixtures remain importable', async () => {
  const project = JSON.parse(
    await readFile(new URL('./fixtures/unversioned-project.json', import.meta.url), 'utf8'),
  );
  const storyboard = JSON.parse(
    await readFile(new URL('./fixtures/unversioned-storyboard.json', import.meta.url), 'utf8'),
  );
  const restored = projectSchema.parse(JSON.parse(JSON.stringify(projectSchema.parse(project))));
  assert.equal(restored.version, 1);
  assert.equal(restored.scenes[0].narration, 'A legacy line survives.');
  assert.deepEqual(restored.scenes[0].captions, project.scenes[0].captions);
  assert.equal(projectSchema.safeParse({...project, version: 2}).success, false);

  async function importFixture(manifestName: 'project.json' | 'storyboard.json', input: unknown) {
    const root = `legacy/${manifestName}`;
    const files = [new File([JSON.stringify(input)], manifestName)];
    Object.defineProperty(files[0], 'webkitRelativePath', {value: root});
    const assetsDirectory = manifestName === 'project.json' ? 'legacy/assets' : 'legacy';
    for (const name of ['scene-1.jpg', 'scene-1.wav']) {
      const file = new File([name], name);
      Object.defineProperty(file, 'webkitRelativePath', {value: `${assetsDirectory}/${name}`});
      files.push(file);
    }
    return importFolder(files);
  }

  const importedProject = await importFixture('project.json', project);
  assert.equal(importedProject.scenes[0].narration, 'A legacy line survives.');
  assert.equal(importedProject.scenes[0].frames, 90);
  assert.deepEqual(importedProject.scenes[0].captions, project.scenes[0].captions);
  assert.equal(importedProject.scenes[0].media?.kind, 'image');
  assert.equal(importedProject.scenes[0].voice?.kind, 'audio');

  const importedStoryboard = await importFixture('storyboard.json', storyboard);
  assert.equal(importedStoryboard.scenes[0].narration, 'A legacy line survives.');
  assert.equal(importedStoryboard.scenes[0].media?.kind, 'image');
  assert.equal(importedStoryboard.scenes[0].voice?.kind, 'audio');
  assert.equal(importedStoryboard.scenes[0].frames, undefined);
  assert.equal(importedStoryboard.scenes[0].captions, undefined);
  assert.equal(storyboardSchema.safeParse({...storyboard, version: 2}).success, false);
});

test('versioned projects retain source, edit, rights, and asset data on import', async () => {
  const project = JSON.parse(
    await readFile(new URL('./fixtures/version-1-project.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual(projectSchema.parse(JSON.parse(JSON.stringify(projectSchema.parse(project)))), project);

  const files = [
    new File([JSON.stringify(project)], 'project.json'),
    new File(['image bytes'], 'scene-1.jpg'),
    new File(['audio bytes'], 'scene-1.wav'),
  ];
  for (const file of files)
    Object.defineProperty(file, 'webkitRelativePath', {
      value: file.name === 'project.json' ? 'version-one/project.json' : `version-one/assets/${file.name}`,
    });

  const imported = await importFolder(files);
  assert.equal(imported.title, project.title);
  assert.equal(imported.aspectRatio, 'square');
  assert.deepEqual(imported.exportQuality, {preset: 'compact'});
  assert.equal(imported.showCaptions, false);
  assert.deepEqual(imported.audioMix, project.audioMix);
  assert.equal(imported.sourceMaterial, project.sourceMaterial);
  assert.equal(imported.artDirection, project.artDirection);
  assert.equal(imported.scenes[0].sourceVerified, true);
  assert.deepEqual(imported.scenes[0].captions, project.scenes[0].captions);
  assert.deepEqual(imported.scenes[0].transition, project.scenes[0].transition);
  assert.deepEqual(imported.scenes[0].media?.tags, project.scenes[0].mediaTags);
  assert.equal(imported.scenes[0].media?.attribution, project.scenes[0].mediaAttribution);
  assert.equal(imported.scenes[0].media?.license, project.scenes[0].mediaLicense);
  assert.ok(imported.scenes[0].media?.source instanceof Blob);
  assert.equal(await imported.scenes[0].media.source.text(), 'image bytes');
  assert.ok(imported.scenes[0].voice?.source instanceof Blob);
  assert.equal(await imported.scenes[0].voice.source.text(), 'audio bytes');

  const missingAssets = new File([JSON.stringify(project)], 'project.json');
  Object.defineProperty(missingAssets, 'webkitRelativePath', {value: 'incomplete/project.json'});
  await assert.rejects(importFolder([missingAssets]), /missing prepared media/);

  const unsupported = new File([JSON.stringify({...project, version: 2})], 'project.json');
  Object.defineProperty(unsupported, 'webkitRelativePath', {value: 'unsupported/project.json'});
  await assert.rejects(importFolder([unsupported]), /expected 1/);
});

test('reopening a prepared project preserves project-wide settings without removing cues', async () => {
  const captionStyle = {
    preset: 'documentary',
    fontFamily: 'serif',
    color: '#abcdef',
    position: 'top',
    edgeOffset: 100,
  };
  const pronunciations = [{text: 'world', sayAs: 'wurld'}];
  const audioMix = {enabled: true, narrationVolume: 0.75, duckMusic: false};
  const project = {
    title: 'Clean video',
    artDirection: 'Soft watercolor with a muted blue palette.',
    scenes: [
      {
        ...scene,
        targetSeconds: 8,
        speechSeconds: 9,
        artDirectionOverride: 'Use charcoal linework for this scene.',
      },
    ],
    showCaptions: false,
    captionStyle,
    audioMix,
    pronunciations,
  };
  const files = [
    new File([JSON.stringify(project)], 'project.json'),
    new File(['image'], 'scene-1.jpg'),
    new File(['audio'], 'scene-1.wav'),
  ];
  for (const file of files.slice(1))
    Object.defineProperty(file, 'webkitRelativePath', {value: `assets/${file.name}`});
  const imported = await importFolder(files);
  assert.equal(imported.showCaptions, false);
  assert.deepEqual(imported.captionStyle, captionStyle);
  assert.deepEqual(imported.audioMix, audioMix);
  assert.deepEqual(imported.pronunciations, pronunciations);
  assert.deepEqual(imported.scenes[0].captions, scene.captions);
  assert.equal(imported.scenes[0].targetSeconds, 8);
  assert.equal(imported.scenes[0].speechSeconds, 9);
  assert.equal(imported.artDirection, project.artDirection);
  assert.equal(imported.scenes[0].artDirectionOverride, 'Use charcoal linework for this scene.');
  const parsed = projectSchema.parse(project);
  assert.equal(projectSchema.parse(JSON.parse(JSON.stringify(parsed))).showCaptions, false);
  assert.deepEqual(projectSchema.parse(JSON.parse(JSON.stringify(parsed))).captionStyle, captionStyle);
  assert.deepEqual(projectSchema.parse(JSON.parse(JSON.stringify(parsed))).audioMix, audioMix);
  assert.deepEqual(projectSchema.parse(JSON.parse(JSON.stringify(parsed))).pronunciations, pronunciations);
});

test('opening an editable draft preserves shared and per-scene generation metadata', async () => {
  const draft = await openDraftFile(
    new File(
      [
        JSON.stringify({
          format: 'short-studio-draft',
          version: 1,
          title: 'Editable draft',
          artDirection: 'Soft watercolor.',
          sourceMaterial: 'https://example.test/source - A saved source passage.',
          scenes: [
            {
              id: '123e4567-e89b-42d3-a456-426614174000',
              name: 'Opening',
              narration: 'Hello world.',
              artDirectionOverride: 'Charcoal outlines.',
              targetSeconds: 8,
              speechSeconds: 9,
              sources: 'Claim checked against the passage.',
              sourceVerified: false,
              media: {
                name: 'nebula.jpg',
                kind: 'image',
                data: 'data:image/jpeg;base64,aW1hZ2U=',
                tags: ['space'],
                attribution: 'A. Artist',
                license: 'CC BY 4.0',
              },
            },
          ],
        }),
      ],
      'draft.json',
    ),
  );
  assert.equal(draft.artDirection, 'Soft watercolor.');
  assert.equal(draft.sourceMaterial, 'https://example.test/source - A saved source passage.');
  assert.equal(draft.scenes[0].artDirectionOverride, 'Charcoal outlines.');
  assert.equal(draft.scenes[0].targetSeconds, 8);
  assert.equal(draft.scenes[0].speechSeconds, 9);
  assert.equal(draft.scenes[0].sources, 'Claim checked against the passage.');
  assert.equal(draft.scenes[0].sourceVerified, false);
  assert.equal(draft.scenes[0].media?.attribution, 'A. Artist');
  assert.equal(draft.scenes[0].media?.license, 'CC BY 4.0');
  assert.deepEqual(draft.scenes[0].media?.tags, ['space']);
});

test('selected narration rewrites preserve surrounding text and reject stale edits', () => {
  const selection = {
    narration: 'Keep this. Rewrite only these words. Keep that.',
    start: 11,
    end: 36,
    selectedText: 'Rewrite only these words.',
  };
  assert.equal(
    applySelectedRewrite(selection.narration, selection, 'Try this revised sentence.'),
    'Keep this. Try this revised sentence. Keep that.',
  );
  assert.throws(
    () => applySelectedRewrite('A newer narration.', selection, 'Try this revised sentence.'),
    /Narration changed after selection/,
  );
});

test('captions must be ordered, non-overlapping, and within the scene', () => {
  const cues = [
    {text: 'First', start: 0, end: 1},
    {text: 'Second', start: 1, end: 2},
  ];
  assert.equal(captionIssue(cues, 1, 60), undefined);
  for (const invalid of [
    {start: 0.5, end: 2},
    {start: 1, end: 3},
    {start: 2, end: 1},
  ]) {
    const captions = [cues[0], {...cues[1], ...invalid}];
    assert.ok(captionIssue(captions, 1, 60));
    assert.equal(projectSchema.safeParse({title: 'Demo', scenes: [{...scene, captions}]}).success, false);
  }
});

test('replacing narration clears timing from the previous recording', () => {
  const voice = {name: 'new.wav', kind: 'audio' as const, source: new Blob(['fixture'])};
  const regenerated = {...scene, voiceOutdated: true, ...newRecording(voice, 4)};
  assert.equal(regenerated.voice, voice);
  assert.equal(regenerated.seconds, 4);
  assert.equal(regenerated.frames, undefined);
  assert.equal(regenerated.captions, undefined);
  assert.equal(regenerated.voiceOutdated, false);
});

test('scene changes invalidate only dependent voice and preserve reusable assets', () => {
  const voice = {name: 'old.wav', kind: 'audio' as const, source: new Blob(['voice'])};
  const media = {name: 'old.jpg', kind: 'image' as const, source: new Blob(['image'])};
  const original = {
    id: 'scene',
    ...scene,
    media,
    voice,
    captions: [...scene.captions],
    sourceVerified: true,
  };
  const narrationChanged = patchSceneWithInvalidation(original, {narration: 'New narration.'});
  assert.equal(narrationChanged.voiceOutdated, true);
  assert.equal(narrationChanged.sourceVerified, false);
  assert.equal(narrationChanged.voice, voice);
  assert.equal(narrationChanged.captions, original.captions);
  assert.equal(narrationChanged.media, media);
  assert.deepEqual(exportSceneTiming(narrationChanged), {});

  const voiceChanged = patchSceneWithInvalidation(original, {kokoroVoice: 'af_bella'});
  assert.equal(voiceChanged.voiceOutdated, true);
  assert.equal(voiceChanged.voice, voice);
  assert.equal(voiceChanged.captions, original.captions);
  assert.equal(voiceChanged.media, media);

  const captionChanged = patchSceneWithInvalidation(original, {
    captions: [{text: 'Retimed.', start: 0.1, end: 1}],
  });
  assert.equal(captionChanged.voiceOutdated, undefined);
  assert.equal(captionChanged.voice, voice);
  assert.equal(captionChanged.media, media);
  assert.equal(captionChanged.sourceVerified, true);

  const sourcesChanged = patchSceneWithInvalidation(original, {sources: 'Updated source notes.'});
  assert.equal(sourcesChanged.sourceVerified, false);

  const visualChanged = patchSceneWithInvalidation(original, {
    imagePrompt: 'A new visual prompt.',
    media: {name: 'new.jpg', kind: 'image', source: new Blob(['new image'])},
  });
  assert.equal(visualChanged.voiceOutdated, undefined);
  assert.equal(visualChanged.voice, voice);
  assert.equal(visualChanged.captions, original.captions);
  assert.equal(visualChanged.frames, original.frames);
  assert.notEqual(visualChanged.media, media);

  const noVoice = patchSceneWithInvalidation({...original, voice: undefined}, {narration: 'New narration.'});
  assert.equal(noVoice.voiceOutdated, undefined);

  const replacementVoice = {name: 'new.wav', kind: 'audio' as const, source: new Blob(['new voice'])};
  const regenerated = patchSceneWithInvalidation(original, {
    narration: 'New narration.',
    ...newRecording(replacementVoice, 3),
  });
  assert.equal(regenerated.voice, replacementVoice);
  assert.equal(regenerated.voiceOutdated, false);
});

test('export discards the imported frame count and captions after a narration edit', () => {
  const voice = {name: 'old.wav', kind: 'audio' as const, source: new Blob(['fixture'])};
  const imported = {id: 'imported', ...scene, captions: [...scene.captions], voice};
  assert.deepEqual(exportSceneTiming(imported), {frames: scene.frames, captions: scene.captions});
  const edited = {...imported, narration: 'A much longer replacement narration.', voiceOutdated: true};
  assert.deepEqual(exportSceneTiming(edited), {});
});

test('duration budgets retain measured speech and warn without changing playback length', () => {
  const scene = {
    id: 'budgeted',
    name: 'Budgeted scene',
    narration: 'A measured recording.',
    targetSeconds: 8,
    speechSeconds: 10,
    voice: {kind: 'audio' as const, name: 'voice.wav', source: new Blob(['voice'])},
  };
  assert.deepEqual(durationBudgetStatus(scene), {
    targetSeconds: 8,
    measuredSeconds: 10,
    differenceSeconds: 2,
  });
  assert.equal(durationBudgetStatus({...scene, voiceOutdated: true}), undefined);
  assert.equal(newRecording(scene.voice, 12).speechSeconds, 12);

  const storyboard = exportStoryboard({title: 'Budgeted', scenes: [scene]});
  const parsed = storyboardSchema.parse(storyboard);
  assert.equal(parsed.scenes[0].targetSeconds, 8);
  assert.equal(parsed.scenes[0].speechSeconds, 10);
  const project = projectSchema.parse({
    title: 'Budgeted',
    scenes: [
      {
        ...parsed.scenes[0],
        image: 'scene-1.jpg',
        audio: 'scene-1.wav',
        frames: 300,
        captions: [],
      },
    ],
  });
  assert.equal(project.scenes[0].targetSeconds, 8);
  assert.equal(project.scenes[0].speechSeconds, 10);
  assert.throws(() =>
    storyboardSchema.parse({...storyboard, scenes: [{...storyboard.scenes[0], targetSeconds: 0}]}),
  );
});

test('pronunciation edits invalidate only affected recordings without rewriting reviewed narration', () => {
  const voice = {name: 'old.wav', kind: 'audio' as const, source: new Blob(['fixture'])};
  const original = {
    title: 'Pronunciations',
    scenes: [
      {id: 'affected', ...scene, captions: [...scene.captions], voice},
      {id: 'unaffected', ...scene, narration: 'Other words.', captions: [...scene.captions], voice},
    ],
  };
  const entries = [{text: 'world', sayAs: 'wurld'}];
  const changed = withPronunciations(original, entries);
  assert.equal(changed.scenes[0].voiceOutdated, true);
  assert.equal(changed.scenes[0].voice, voice);
  assert.equal(changed.scenes[0].narration, scene.narration);
  assert.deepEqual(changed.scenes[0].captions, scene.captions);
  assert.deepEqual(exportSceneTiming(changed.scenes[0]), {});
  const restored = restoreSceneVersion(changed.scenes[0], original.scenes[0]);
  assert.equal(restored.voiceOutdated, true);
  assert.deepEqual(exportSceneTiming(restored), {});
  assert.equal(changed.scenes[1], original.scenes[1]);
  const unused = withPronunciations(changed, [...entries, {text: 'SQL', sayAs: 'sequel'}]);
  assert.equal(unused.scenes[0], changed.scenes[0]);
  assert.equal(unused.scenes[1], changed.scenes[1]);
});

test('provider endpoints require HTTPS outside loopback', () => {
  const script = {provider: 'compatible', model: 'demo', apiKey: 'test'};
  assert.throws(() => paidProviders(true, {script: {...script, baseUrl: 'http://example.com'}}), /HTTPS/);
  assert.equal(
    paidProviders(true, {script: {...script, baseUrl: 'http://127.0.0.1:8080'}}).script?.endpoint,
    'http://127.0.0.1:8080',
  );
});

test('provider timeout aborts the request without exposing credentials', async (context) => {
  const config = paidProviders(true, {
    script: {
      provider: 'compatible',
      model: 'fixture',
      apiKey: 'secret-timeout-test-key',
      baseUrl: 'https://provider.test',
    },
  }).script;
  assert.ok(config);
  const fetchMock = context.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
    const signal = init?.signal;
    if (!signal) throw new Error('Expected request abort signal.');
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return new Promise<Response>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {once: true});
    });
  });
  await assert.rejects(
    request({...config, signal: AbortSignal.timeout(10)}, '/slow'),
    (error: unknown) =>
      error instanceof Error &&
      error.message.includes('Could not reach compatible') &&
      !error.message.includes('secret-timeout-test-key'),
  );
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('provider asset downloads reject non-public destinations and oversized bodies', async () => {
  await assert.rejects(downloadAsset('https://127.0.0.1/image.jpg'), /public HTTPS/);
  await assert.rejects(readProviderBytes(new Response('large'), 2), /size limit/);
});

test('an expired fal checkpoint is cleared without automatically submitting another paid request', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'fal-checkpoint-test-'));
  try {
    const checkpoint = join(directory, 'request');
    const id = '3cb2bfd4-a47d-4da9-853a-f6bd96bfe000';
    await writeFile(checkpoint, id);
    const fetchMock = context.mock.method(globalThis, 'fetch', async (url: string) => {
      assert.ok(url.endsWith(`/requests/${id}/status`));
      return new Response(null, {status: 410});
    });
    await assert.rejects(
      generateClip('test-key', 'A scene', checkpoint, {
        beforeSubmit: async () => assert.fail('Unexpected new paid request'),
      }),
      /no longer available/,
    );
    assert.equal(fetchMock.mock.callCount(), 1);
    await assert.rejects(readFile(checkpoint), {code: 'ENOENT'});
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

test('an interrupted fal submission is not resubmitted automatically', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'fal-pending-test-'));
  try {
    const checkpoint = join(directory, 'request');
    const fetchMock = context.mock.method(globalThis, 'fetch', async () => {
      throw new TypeError('fetch failed');
    });
    await assert.rejects(generateClip('test-key', 'A scene', checkpoint, {}), /Could not reach fal/);
    assert.equal((await readFile(checkpoint)).toString(), 'pending');
    await assert.rejects(
      generateClip('test-key', 'A scene', checkpoint, {
        beforeSubmit: async () => assert.fail('Unexpected new paid request'),
      }),
      /may still be billed/,
    );
    assert.equal(fetchMock.mock.callCount(), 1);
    await assert.rejects(readFile(checkpoint), {code: 'ENOENT'});
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

test('a rejected fal submission clears its pending marker', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'fal-rejected-test-'));
  try {
    const checkpoint = join(directory, 'request');
    context.mock.method(globalThis, 'fetch', async () => new Response(null, {status: 401}));
    await assert.rejects(generateClip('test-key', 'A scene', checkpoint, {}), /HTTP 401/);
    await assert.rejects(readFile(checkpoint), {code: 'ENOENT'});
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
