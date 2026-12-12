import {createHash, randomUUID} from 'node:crypto';
import {createReadStream, createWriteStream} from 'node:fs';
import {link, lstat, mkdir, rm} from 'node:fs/promises';
import {homedir} from 'node:os';
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {Readable, Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {localSettings} from '../src/local-settings.ts';

type Settings = ReturnType<typeof localSettings.parse>;
export type ManagedModelHashAlgorithm = 'sha1' | 'sha256';
export type ManagedModelFile = {
  source: string;
  target: string;
  size: number;
  digest: string;
  algorithm: ManagedModelHashAlgorithm;
};
type ModelDefinition = {
  id: string;
  name: string;
  capability: string;
  provenance: string;
  source: string;
  revision: string;
  license: string;
  licenseUrl: string;
  root: string;
  files: ManagedModelFile[];
  uses: {label: string; path: keyof Settings; target: string}[];
};

const gemmaRevision = 'f9c28bcd85737ffc5aef028638d3341d49869c27';
const sdTurboRevision = 'b261bac6fd2cf515557d5d0707481eafa0485ec2';
const kokoroRelease = 'model-files-v1.1';

const gemmaSource = `https://huggingface.co/ggml-org/gemma-3-1b-it-GGUF/resolve/${gemmaRevision}`;
const sdTurboSource = `https://huggingface.co/stabilityai/sd-turbo/resolve/${sdTurboRevision}`;
const kokoroSource = `https://github.com/thewh1teagle/kokoro-onnx/releases/download/${kokoroRelease}`;

const modelDefinitions: ModelDefinition[] = [
  {
    id: 'gemma-script',
    name: 'Gemma 3 1B Instruct · Q4_K_M',
    capability: 'Local script generation',
    provenance: 'ggml-org quantization of Google Gemma 3 1B Instruct',
    source: 'https://huggingface.co/ggml-org/gemma-3-1b-it-GGUF',
    revision: gemmaRevision,
    license: 'Gemma Terms of Use',
    licenseUrl: 'https://ai.google.dev/gemma/terms',
    root: '.local-models',
    files: [
      {
        source: `${gemmaSource}/gemma-3-1b-it-Q4_K_M.gguf`,
        target: 'script.gguf',
        size: 806_058_240,
        digest: '8ccc5cd1f1b3602548715ae25a66ed73fd5dc68a210412eea643eb20eb75a135',
        algorithm: 'sha256',
      },
    ],
    uses: [{label: 'Script generation', path: 'scriptModel', target: '.local-models/script.gguf'}],
  },
  {
    id: 'sd-turbo',
    name: 'Stable Diffusion Turbo',
    capability: 'Local illustrated scene generation',
    provenance: 'Stability AI Diffusers model',
    source: 'https://huggingface.co/stabilityai/sd-turbo',
    revision: sdTurboRevision,
    license: 'Stability AI Community License',
    licenseUrl: `https://huggingface.co/stabilityai/sd-turbo/blob/${sdTurboRevision}/LICENSE.md`,
    root: '.local-models/sd-turbo',
    files: [
      {
        source: `${sdTurboSource}/model_index.json`,
        target: 'model_index.json',
        size: 616,
        digest: 'f74ca1646745f23bd748f47468afd60f73951da9',
        algorithm: 'sha1',
      },
      {
        source: `${sdTurboSource}/scheduler/scheduler_config.json`,
        target: 'scheduler/scheduler_config.json',
        size: 553,
        digest: 'd1cbb1cb9d43687fd217cdbb65a03065b2855375',
        algorithm: 'sha1',
      },
      {
        source: `${sdTurboSource}/text_encoder/config.json`,
        target: 'text_encoder/config.json',
        size: 618,
        digest: '97ea68ede5facd8fc42ac4947694c9000016b83f',
        algorithm: 'sha1',
      },
      {
        source: `${sdTurboSource}/text_encoder/model.fp16.safetensors`,
        target: 'text_encoder/model.fp16.safetensors',
        size: 680_820_392,
        digest: 'bc1827c465450322616f06dea41596eac7d493f4e95904dcb51f0fc745c4e13f',
        algorithm: 'sha256',
      },
      {
        source: `${sdTurboSource}/tokenizer/merges.txt`,
        target: 'tokenizer/merges.txt',
        size: 524_619,
        digest: '76e821f1b6f0a9709293c3b6b51ed90980b3166b',
        algorithm: 'sha1',
      },
      {
        source: `${sdTurboSource}/tokenizer/special_tokens_map.json`,
        target: 'tokenizer/special_tokens_map.json',
        size: 574,
        digest: 'eaf8780e3c90b1af01a8574bf8596a9acebe6858',
        algorithm: 'sha1',
      },
      {
        source: `${sdTurboSource}/tokenizer/tokenizer_config.json`,
        target: 'tokenizer/tokenizer_config.json',
        size: 855,
        digest: 'bd2abe19377557ff5771584921f9b65fa041fef0',
        algorithm: 'sha1',
      },
      {
        source: `${sdTurboSource}/tokenizer/vocab.json`,
        target: 'tokenizer/vocab.json',
        size: 1_059_962,
        digest: '469be27c5c010538f845f518c4f5e8574c78f7c8',
        algorithm: 'sha1',
      },
      {
        source: `${sdTurboSource}/unet/config.json`,
        target: 'unet/config.json',
        size: 1_867,
        digest: 'de5b42a487ee4dddb17df5092e4c4a7b3da24a4e',
        algorithm: 'sha1',
      },
      {
        source: `${sdTurboSource}/unet/diffusion_pytorch_model.fp16.safetensors`,
        target: 'unet/diffusion_pytorch_model.fp16.safetensors',
        size: 1_731_904_736,
        digest: '40ec400881e27d1376c7c95c5bd495f407b33756e80eb6365e301c33a07af6e5',
        algorithm: 'sha256',
      },
      {
        source: `${sdTurboSource}/vae/config.json`,
        target: 'vae/config.json',
        size: 655,
        digest: 'c4ee4e6c26ec43107d0684bf5ad1d6d60424f791',
        algorithm: 'sha1',
      },
      {
        source: `${sdTurboSource}/vae/diffusion_pytorch_model.fp16.safetensors`,
        target: 'vae/diffusion_pytorch_model.fp16.safetensors',
        size: 167_335_342,
        digest: '3e4c08995484ee61270175e9e7a072b66a6e4eeb5f0c266667fe1f45b90daf9a',
        algorithm: 'sha256',
      },
    ],
    uses: [{label: 'Illustration generation', path: 'imageModel', target: '.local-models/sd-turbo'}],
  },
  {
    id: 'kokoro-voice',
    name: 'Kokoro v1.0 ONNX',
    capability: 'Local narration synthesis',
    provenance: 'ONNX conversion of hexgrad/Kokoro-82M',
    source: 'https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.1',
    revision: kokoroRelease,
    license: 'Apache-2.0 model weights',
    licenseUrl: 'https://huggingface.co/hexgrad/Kokoro-82M',
    root: '.kokoro',
    files: [
      {
        source: `${kokoroSource}/kokoro-v1.0.onnx`,
        target: 'kokoro-v1.0.onnx',
        size: 325_505_369,
        digest: 'beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a',
        algorithm: 'sha256',
      },
      {
        source: `${kokoroSource}/voices-v1.0.bin`,
        target: 'voices-v1.0.bin',
        size: 28_214_398,
        digest: 'bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d',
        algorithm: 'sha256',
      },
    ],
    uses: [
      {label: 'Narration synthesis', path: 'voiceModel', target: '.kokoro/kokoro-v1.0.onnx'},
      {label: 'Voice bank', path: 'voiceBank', target: '.kokoro/voices-v1.0.bin'},
    ],
  },
];

function isWithin(parent: string, child: string) {
  const childPath = relative(parent, child);
  return (
    childPath === '' || (childPath !== '..' && !childPath.startsWith(`..${sep}`) && !isAbsolute(childPath))
  );
}

function resolveConfiguredPath(path: string) {
  return resolve(path.startsWith('~/') ? join(homedir(), path.slice(2)) : path);
}

function modelDirectory(model: ModelDefinition) {
  return resolve(model.root);
}

function modelFilePath(model: ModelDefinition, file: ManagedModelFile) {
  return join(modelDirectory(model), file.target);
}

async function fileInfo(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR'].includes(String(error.code)))
      return undefined;
    throw error;
  }
}

async function safeManagedFileInfo(path: string) {
  const root = resolve('.');
  const target = resolve(path);
  if (!isWithin(root, target)) throw new Error('Managed model path is outside the project directory.');
  let directory = root;
  for (const part of relative(root, dirname(target)).split(sep).filter(Boolean)) {
    directory = join(directory, part);
    const info = await fileInfo(directory);
    if (!info) return {info: undefined, unsafe: undefined};
    if (info.isSymbolicLink()) return {info: undefined, unsafe: 'symlink' as const};
    if (!info.isDirectory()) return {info: undefined, unsafe: 'invalid' as const};
  }
  const info = await fileInfo(target);
  if (info?.isSymbolicLink()) return {info: undefined, unsafe: 'symlink' as const};
  return {info, unsafe: undefined};
}

async function ensureManagedDirectory(path: string) {
  const root = resolve('.');
  const target = resolve(path);
  if (!isWithin(root, target)) throw new Error('Managed model path is outside the project directory.');
  let directory = root;
  for (const part of relative(root, target).split(sep).filter(Boolean)) {
    directory = join(directory, part);
    let info = await fileInfo(directory);
    if (!info) {
      try {
        await mkdir(directory);
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
      }
      info = await fileInfo(directory);
    }
    if (!info || info.isSymbolicLink() || !info.isDirectory())
      throw new Error('Managed model directory contains an unsafe path and was left unchanged.');
  }
}

async function hashFile(path: string, file: ManagedModelFile) {
  const hash = createHash(file.algorithm);
  if (file.algorithm === 'sha1') hash.update(`blob ${file.size}\0`);
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function matchesFile(path: string, file: ManagedModelFile) {
  const {info, unsafe} = await safeManagedFileInfo(path);
  if (unsafe) return false;
  return !!info && info.isFile() && info.size === file.size && (await hashFile(path, file)) === file.digest;
}

function licenseAccepted(model: ModelDefinition, accepted: boolean) {
  if (!accepted) throw new Error(`Review and accept the ${model.license} before downloading this model.`);
}

function allowedDownloadHost(hostname: string) {
  return (
    hostname === 'huggingface.co' ||
    hostname.endsWith('.huggingface.co') ||
    hostname === 'hf.co' ||
    hostname.endsWith('.hf.co') ||
    hostname === 'github.com' ||
    hostname.endsWith('.githubusercontent.com')
  );
}

async function fetchModelFile(source: string, signal: AbortSignal) {
  let url = new URL(source);
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (
      url.protocol !== 'https:' ||
      (url.port !== '' && url.port !== '443') ||
      !allowedDownloadHost(url.hostname) ||
      url.username ||
      url.password
    )
      throw new Error('Model download redirected to an untrusted destination.');
    const response = await fetch(url, {redirect: 'manual', signal});
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (!location) throw new Error('Model download returned a redirect without a location.');
    url = new URL(location, url);
  }
  throw new Error('Model download exceeded the redirect limit.');
}

export async function downloadVerifiedModelFile(
  file: ManagedModelFile,
  target: string,
  signal: AbortSignal,
  onProgress: (bytes: number) => void,
) {
  if (await matchesFile(target, file)) return;
  const {info: existing, unsafe} = await safeManagedFileInfo(target);
  if (unsafe) throw new Error(`${basename(target)} is in an unsafe model path and was left unchanged.`);
  if (existing)
    throw new Error(
      `${basename(target)} already exists but does not match the pinned model. It was left unchanged.`,
    );

  await ensureManagedDirectory(dirname(target));
  const partial = `${target}.${randomUUID()}.partial`;
  try {
    const response = await fetchModelFile(file.source, signal);
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error(`Model download failed with HTTP ${response.status}.`);
    }
    const hash = createHash(file.algorithm);
    if (file.algorithm === 'sha1') hash.update(`blob ${file.size}\0`);
    let bytes = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length;
        if (bytes > file.size) return callback(new Error('Model download exceeded its pinned size.'));
        hash.update(chunk);
        onProgress(chunk.length);
        callback(null, chunk);
      },
    });
    const body = response.body;
    await pipeline(
      Readable.from(
        (async function* () {
          const reader = body.getReader();
          try {
            while (true) {
              const {done, value} = await reader.read();
              if (done) return;
              yield Buffer.from(value);
            }
          } finally {
            reader.releaseLock();
          }
        })(),
      ),
      meter,
      createWriteStream(partial, {flags: 'wx', mode: 0o600}),
      {signal},
    );
    if (bytes !== file.size || hash.digest('hex') !== file.digest)
      throw new Error(`${basename(target)} failed its pinned size or integrity check.`);
    try {
      await link(partial, target);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'EEXIST')
        throw new Error(`${basename(target)} appeared during download and was left unchanged.`);
      throw error;
    }
  } finally {
    await rm(partial, {force: true});
  }
}

export function modelDownloadTotal(id: string) {
  const model = modelDefinitions.find((entry) => entry.id === id);
  if (!model) throw new Error('Unknown managed model.');
  return model.files.reduce((sum, file) => sum + file.size, 0);
}

export async function inspectManagedModels(settingsInput: unknown) {
  const settings = localSettings.parse(settingsInput);
  return Promise.all(
    modelDefinitions.map(async (model) => {
      const entries = await Promise.all(
        model.files.map(async (file) => {
          const path = modelFilePath(model, file);
          const {info, unsafe} = await safeManagedFileInfo(path);
          return {
            path: file.target,
            expectedBytes: file.size,
            installedBytes: info?.isFile() ? info.size : 0,
            present: !!info || !!unsafe,
            symlink: unsafe === 'symlink',
            invalid: unsafe === 'invalid' || (!!info && (!info.isFile() || info.size !== file.size)),
          };
        }),
      );
      const configured = model.uses
        .filter((use) => {
          const configuredPath = resolveConfiguredPath(String(settings[use.path]));
          return isWithin(resolve(use.target), configuredPath);
        })
        .map((use) => use.label);
      const installedFiles = entries.filter((entry) => entry.present && !entry.symlink).length;
      return {
        id: model.id,
        name: model.name,
        capability: model.capability,
        provenance: model.provenance,
        source: model.source,
        revision: model.revision,
        license: model.license,
        licenseUrl: model.licenseUrl,
        expectedBytes: modelDownloadTotal(model.id),
        installedBytes: entries.reduce((sum, entry) => sum + entry.installedBytes, 0),
        status: entries.some((entry) => entry.symlink)
          ? 'symlink'
          : entries.some((entry) => entry.invalid)
            ? 'modified'
            : installedFiles === entries.length
              ? 'present'
              : installedFiles === 0
                ? 'missing'
                : 'partial',
        configured,
        files: entries,
      };
    }),
  );
}

export async function downloadManagedModel(
  id: string,
  licenseIsAccepted: boolean,
  signal: AbortSignal,
  progress: (bytes: number) => void,
) {
  const model = modelDefinitions.find((entry) => entry.id === id);
  if (!model) throw new Error('Unknown managed model.');
  licenseAccepted(model, licenseIsAccepted);
  for (const file of model.files) {
    signal.throwIfAborted();
    await downloadVerifiedModelFile(file, modelFilePath(model, file), signal, progress);
  }
}

export async function verifyManagedModel(id: string) {
  const model = modelDefinitions.find((entry) => entry.id === id);
  if (!model) throw new Error('Unknown managed model.');
  const missing: string[] = [];
  const invalid: string[] = [];
  for (const file of model.files) {
    const path = modelFilePath(model, file);
    const {info, unsafe} = await safeManagedFileInfo(path);
    if (unsafe || (info && (!info.isFile() || info.size !== file.size))) {
      invalid.push(file.target);
    } else if (!info) {
      missing.push(file.target);
    } else if (!(await matchesFile(path, file))) {
      invalid.push(file.target);
    }
  }
  return {verified: !missing.length && !invalid.length, missing, invalid};
}

export async function removeManagedModel(id: string, settingsInput: unknown, confirmUsage: boolean) {
  const model = modelDefinitions.find((entry) => entry.id === id);
  if (!model) throw new Error('Unknown managed model.');
  const settings = localSettings.parse(settingsInput);
  const configured = model.uses.filter((use) => {
    const configuredPath = resolveConfiguredPath(String(settings[use.path]));
    return isWithin(resolve(use.target), configuredPath);
  });
  if (configured.length && !confirmUsage)
    throw new Error(
      `This model is selected for ${configured.map((use) => use.label).join(' and ')}. Confirm removal and choose replacement paths first.`,
    );

  const verified: {
    path: string;
    file: ManagedModelFile;
    identity: {dev: number; ino: number; mtimeMs: number};
  }[] = [];
  const kept: string[] = [];
  for (const file of model.files) {
    const path = modelFilePath(model, file);
    const {info, unsafe} = await safeManagedFileInfo(path);
    if (unsafe) {
      kept.push(file.target);
      continue;
    }
    if (!info) continue;
    if (!info.isFile() || info.size !== file.size || (await hashFile(path, file)) !== file.digest) {
      kept.push(file.target);
      continue;
    }
    verified.push({path, file, identity: {dev: info.dev, ino: info.ino, mtimeMs: info.mtimeMs}});
  }
  const removed: string[] = [];
  for (const candidate of verified) {
    const {info, unsafe} = await safeManagedFileInfo(candidate.path);
    if (
      unsafe ||
      !info?.isFile() ||
      info.dev !== candidate.identity.dev ||
      info.ino !== candidate.identity.ino ||
      info.mtimeMs !== candidate.identity.mtimeMs
    ) {
      kept.push(candidate.file.target);
      continue;
    }
    await rm(candidate.path);
    removed.push(relative(resolve('.'), candidate.path));
  }
  return {removed, kept};
}
