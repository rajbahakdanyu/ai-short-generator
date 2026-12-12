import {execFile} from 'node:child_process';
import {readdir, stat} from 'node:fs/promises';
import {homedir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {promisify} from 'node:util';
import {localSettings} from '../src/local-settings.ts';

const execute = promisify(execFile);
const requiredNodeVersion = [26, 13, 1];
const timeout = 10_000;

export type Diagnostic = {
  id: string;
  label: string;
  category: 'Studio' | 'Local generation';
  status: 'ready' | 'missing' | 'error' | 'not-required';
  detail: string;
  guidance?: string;
};

function nodeVersionCheck(): Diagnostic {
  const actual = process.versions.node.split('.').map(Number);
  const meetsRequirement = (() => {
    for (const [index, part] of requiredNodeVersion.entries()) {
      const value = actual[index] ?? 0;
      if (value !== part) return value > part;
    }
    return true;
  })();
  return meetsRequirement
    ? {
        id: 'node',
        label: 'Node.js',
        category: 'Studio',
        status: 'ready',
        detail: `Node.js ${process.versions.node} is available.`,
      }
    : {
        id: 'node',
        label: 'Node.js',
        category: 'Studio',
        status: 'missing',
        detail: `Node.js ${process.versions.node} is older than the required 26.13.1.`,
        guidance: 'Install Node.js 26.13.1 or later, then restart Short Studio.',
      };
}

function errorCode(error: unknown) {
  return error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

async function checkCommand(
  id: string,
  label: string,
  command: string,
  args: string[],
  category: Diagnostic['category'],
  guidance: string,
): Promise<Diagnostic> {
  try {
    const {stdout, stderr} = await execute(command, args, {
      timeout,
      windowsHide: true,
      maxBuffer: 128 * 1024,
    });
    const detail = (stdout || stderr).trim().split(/\r?\n/, 1)[0]?.slice(0, 180);
    return {
      id,
      label,
      category,
      status: 'ready',
      detail: detail || `${label} is available.`,
    };
  } catch (error) {
    const missing = errorCode(error) === 'ENOENT';
    return {
      id,
      label,
      category,
      status: missing ? 'missing' : 'error',
      detail: missing
        ? `${command} was not found on PATH.`
        : `Could not check ${label}: ${error instanceof Error ? error.message : String(error)}`,
      guidance,
    };
  }
}

async function checkPythonPackages(
  id: string,
  label: string,
  python: string,
  packages: string[],
  guidance: string,
): Promise<Diagnostic> {
  const category: Diagnostic['category'] = 'Local generation';
  const checkPackages = [
    'from importlib.metadata import PackageNotFoundError, version',
    `packages = ${JSON.stringify(packages)}`,
    'missing = []',
    'for package in packages:',
    '    try:',
    '        version(package)',
    '    except PackageNotFoundError:',
    '        missing.append(package)',
    'print(", ".join(missing))',
  ].join('\n');
  try {
    const {stdout} = await execute(python, ['-c', checkPackages], {
      timeout,
      windowsHide: true,
      maxBuffer: 128 * 1024,
    });
    const missing = stdout.trim();
    return missing
      ? {
          id,
          label,
          category,
          status: 'missing',
          detail: `Missing Python packages: ${missing}.`,
          guidance,
        }
      : {id, label, category, status: 'ready', detail: 'All expected Python packages are installed.'};
  } catch (error) {
    const missing = errorCode(error) === 'ENOENT';
    return {
      id,
      label,
      category,
      status: missing ? 'missing' : 'error',
      detail: missing
        ? `Python environment was not found (${basename(python)}).`
        : `Could not check ${label}: ${error instanceof Error ? error.message : String(error)}`,
      guidance,
    };
  }
}

function configuredPath(path: string) {
  return resolve(path.startsWith('~/') ? join(homedir(), path.slice(2)) : path);
}

async function checkPath(
  id: string,
  label: string,
  path: string,
  expected: 'file' | 'directory',
  guidance: string,
): Promise<Diagnostic> {
  try {
    const info = await stat(path);
    const matches = expected === 'file' ? info.isFile() : info.isDirectory();
    return matches
      ? {
          id,
          label,
          category: 'Local generation',
          status: 'ready',
          detail: `Found ${basename(path)}.`,
        }
      : {
          id,
          label,
          category: 'Local generation',
          status: 'missing',
          detail: `${basename(path)} is not a ${expected}.`,
          guidance,
        };
  } catch (error) {
    const missing = ['ENOENT', 'ENOTDIR'].includes(errorCode(error) ?? '');
    return {
      id,
      label,
      category: 'Local generation',
      status: missing ? 'missing' : 'error',
      detail: missing ? `Could not find ${basename(path)}.` : `Could not check ${label}.`,
      guidance,
    };
  }
}

async function projectPackageRoot() {
  let directory = process.cwd();
  for (;;) {
    try {
      if ((await stat(join(directory, 'package.json'))).isFile()) return directory;
    } catch {
      // Continue walking toward the filesystem root.
    }
    const parent = dirname(directory);
    if (parent === directory) return process.cwd();
    directory = parent;
  }
}

function remotionPlatform() {
  if (process.platform === 'darwin') return process.arch === 'arm64' ? 'mac-arm64' : 'mac-x64';
  if (process.platform === 'linux') return process.arch === 'arm64' ? 'linux-arm64' : 'linux64';
  if (process.platform === 'win32') return 'win64';
  return undefined;
}

async function hasRemotionBrowser() {
  const platform = remotionPlatform();
  if (!platform) return false;
  const cache = join(await projectPackageRoot(), 'node_modules', '.remotion');
  const candidates = [
    {
      mode: 'chrome-headless-shell',
      files: [
        join(`chrome-headless-shell-${platform}`, 'headless_shell'),
        join(`chrome-headless-shell-${platform}`, 'chrome-headless-shell'),
        join(`chrome-headless-shell-${platform}`, 'chrome-headless-shell.exe'),
      ],
    },
    {
      mode: 'chrome-for-testing',
      files: platform.startsWith('mac-')
        ? [
            join(
              `chrome-${platform}`,
              'Google Chrome for Testing.app',
              'Contents',
              'MacOS',
              'Google Chrome for Testing',
            ),
          ]
        : [
            join(
              platform === 'win64' ? 'chrome-win64' : `chrome-${platform}`,
              platform === 'win64' ? 'chrome.exe' : 'chrome',
            ),
          ],
    },
  ];
  for (const {mode, files} of candidates) {
    const versions = await readdir(join(cache, mode), {withFileTypes: true}).catch((error: unknown) => {
      if (errorCode(error) === 'ENOENT') return [];
      throw error;
    });
    for (const version of versions) {
      if (!version.isDirectory()) continue;
      for (const file of files) {
        try {
          if ((await stat(join(cache, mode, version.name, platform, file))).isFile()) return true;
        } catch (error) {
          if (errorCode(error) !== 'ENOENT') throw error;
        }
      }
    }
  }
  return false;
}

async function remotionBrowserCheck(): Promise<Diagnostic> {
  try {
    return (await hasRemotionBrowser())
      ? {
          id: 'remotion-browser',
          label: 'Remotion browser',
          category: 'Studio',
          status: 'ready',
          detail: 'A Chrome executable is present in the Remotion cache; export verifies compatibility.',
        }
      : {
          id: 'remotion-browser',
          label: 'Remotion browser',
          category: 'Studio',
          status: 'missing',
          detail: 'No Chrome executable was found in the Remotion cache.',
          guidance:
            'After confirming the download, run `node --input-type=module -e "import {ensureBrowser} from \'@remotion/renderer\'; await ensureBrowser();"` to install it.',
        };
  } catch (error) {
    return {
      id: 'remotion-browser',
      label: 'Remotion browser',
      category: 'Studio',
      status: 'error',
      detail: `Could not inspect the Remotion cache: ${error instanceof Error ? error.message : String(error)}`,
      guidance: 'Verify the project directory is readable, then retry diagnostics.',
    };
  }
}

function notRequired(id: string, label: string, detail: string): Diagnostic {
  return {id, label, category: 'Local generation', status: 'not-required', detail};
}

export async function collectDiagnostics(input: unknown) {
  const settings = localSettings.parse(input);
  const illustrated = settings.format === 'illustrated';
  const python = resolve('.local-models/venv/bin/python');
  const voicePython = resolve('.kokoro/venv/bin/python');
  const scriptModel = configuredPath(settings.scriptModel);
  const imageModel = configuredPath(settings.imageModel);
  const voiceModel = configuredPath(settings.voiceModel);
  const voiceBank = configuredPath(settings.voiceBank);
  const [
    ffmpeg,
    ffprobe,
    remotionBrowser,
    python312,
    llama,
    script,
    imageRuntime,
    image,
    voiceRuntime,
    voiceWeights,
    voices,
  ] = await Promise.all([
    checkCommand(
      'ffmpeg',
      'FFmpeg',
      'ffmpeg',
      ['-version'],
      'Studio',
      'Install FFmpeg and ensure both ffmpeg and ffprobe are on PATH.',
    ),
    checkCommand(
      'ffprobe',
      'FFprobe',
      'ffprobe',
      ['-version'],
      'Studio',
      'Install FFmpeg and ensure both ffmpeg and ffprobe are on PATH.',
    ),
    remotionBrowserCheck(),
    checkCommand(
      'python312',
      'Python 3.12',
      'python3.12',
      ['--version'],
      'Local generation',
      'Install Python 3.12 only if you use local generation; the setup scripts require `python3.12` on PATH.',
    ),
    checkCommand(
      'llama-completion',
      'llama.cpp completion',
      'llama-completion',
      ['--help'],
      'Local generation',
      'Install llama.cpp only if you use local script generation, then ensure `llama-completion` is on PATH.',
    ),
    checkPath(
      'script-model',
      'Script model',
      scriptModel,
      'file',
      'Choose an existing GGUF file in Local model settings, or review scripts/setup-topic.sh before downloading the default.',
    ),
    illustrated
      ? checkPythonPackages(
          'image-python-packages',
          'Illustration Python packages',
          python,
          ['diffusers', 'transformers', 'accelerate', 'torch', 'Pillow', 'safetensors'],
          'Review scripts/setup-topic.sh before installing the local image-generation packages.',
        )
      : Promise.resolve(
          notRequired(
            'image-python-packages',
            'Illustration Python packages',
            'Animated format does not use the image-generation runtime.',
          ),
        ),
    illustrated
      ? checkPath(
          'image-model',
          'Image model',
          imageModel,
          'directory',
          'Choose an existing model directory in Local model settings, or review scripts/setup-topic.sh before downloading the default.',
        )
      : Promise.resolve(
          notRequired('image-model', 'Image model', 'Animated format does not use an image model.'),
        ),
    checkPythonPackages(
      'voice-python-packages',
      'Kokoro Python packages',
      voicePython,
      ['kokoro-onnx', 'soundfile'],
      'Review scripts/setup-voice.sh before installing Kokoro packages.',
    ),
    checkPath(
      'voice-model',
      'Kokoro voice model',
      voiceModel,
      'file',
      'Choose an existing ONNX voice model in Local model settings, or review pnpm setup:voice before downloading the default.',
    ),
    checkPath(
      'voice-bank',
      'Kokoro voice bank',
      voiceBank,
      'file',
      'Choose an existing voice bank in Local model settings, or review pnpm setup:voice before downloading the default.',
    ),
  ]);
  return {
    checkedAt: new Date().toISOString(),
    checks: [
      nodeVersionCheck(),
      ffmpeg,
      ffprobe,
      remotionBrowser,
      python312,
      llama,
      script,
      imageRuntime,
      image,
      voiceRuntime,
      voiceWeights,
      voices,
    ],
  };
}
