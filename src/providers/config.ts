import {loadEnvFile} from 'node:process';
import {z} from 'zod';
import {defaultKokoroVoice, parseKokoroVoice} from '../kokoro-voices.ts';
import {imageProviders, type PaidSelection, scriptProviders, voiceProviders} from './catalog.ts';
import type {ProviderTokenUsage} from './usage.ts';

export const setting = (name: string) => process.env[name]?.trim() || undefined;

const providers = {
  openai: ['OPENAI_API_KEY', 'https://api.openai.com/v1'],
  compatible: ['OPENAI_API_KEY', undefined],
  openrouter: ['OPENROUTER_API_KEY', 'https://openrouter.ai/api/v1'],
  anthropic: ['ANTHROPIC_API_KEY', 'https://api.anthropic.com/v1'],
  google: ['GOOGLE_API_KEY', 'https://generativelanguage.googleapis.com/v1beta'],
  xai: ['XAI_API_KEY', 'https://api.x.ai/v1'],
  azure: ['AZURE_OPENAI_API_KEY', undefined],
  bedrock: ['AWS_BEARER_TOKEN_BEDROCK', undefined],
  mistral: ['MISTRAL_API_KEY', 'https://api.mistral.ai/v1'],
  groq: ['GROQ_API_KEY', 'https://api.groq.com/openai/v1'],
  deepseek: ['DEEPSEEK_API_KEY', 'https://api.deepseek.com/v1'],
  together: ['TOGETHER_API_KEY', 'https://api.together.ai/v1'],
  fireworks: ['FIREWORKS_API_KEY', 'https://api.fireworks.ai/inference/v1'],
  perplexity: ['PERPLEXITY_API_KEY', 'https://api.perplexity.ai'],
  deepinfra: ['DEEPINFRA_API_KEY', 'https://api.deepinfra.com/v1/openai'],
  cerebras: ['CEREBRAS_API_KEY', 'https://api.cerebras.ai/v1'],
  cohere: ['COHERE_API_KEY', 'https://api.cohere.com/v2'],
  gateway: ['AI_GATEWAY_API_KEY', 'https://ai-gateway.vercel.sh/v1'],
  fal: ['FAL_KEY', 'https://fal.run'],
  replicate: ['REPLICATE_API_TOKEN', 'https://api.replicate.com/v1'],
  elevenlabs: ['ELEVENLABS_API_KEY', 'https://api.elevenlabs.io/v1'],
} as const;

type Provider = keyof typeof providers;
type Stage = 'SCRIPT' | 'IMAGE' | 'VOICE';

const openAiDefaults = {SCRIPT: 'gpt-4.1-mini', IMAGE: 'gpt-image-1-mini', VOICE: 'gpt-4o-mini-tts'};

function required(name: string, value = setting(name)) {
  if (!value) throw new Error(`Set ${name} for the selected provider.`);
  return value;
}

function endpointFor(provider: Provider, stageUrl?: string) {
  const override = stageUrl;
  if (override) return override;
  if (provider === 'openai' || provider === 'compatible') {
    return setting('OPENAI_BASE_URL') ?? providers[provider][1];
  }
  if (provider === 'azure') return required('AZURE_OPENAI_BASE_URL');
  if (provider === 'bedrock') {
    const region = required('AWS_REGION', setting('AWS_REGION') ?? setting('AWS_DEFAULT_REGION'));
    if (!/^[a-z]{2}(?:-[a-z0-9]+)+-\d+$/.test(region))
      throw new Error('AWS_REGION must be a valid region name.');
    const domain = region.startsWith('cn-') ? 'amazonaws.com.cn' : 'amazonaws.com';
    return `https://bedrock-runtime.${region}.${domain}`;
  }
  return providers[provider][1];
}

function stageConfig<P extends Provider>(
  stage: Stage,
  allowed: readonly P[],
  selection?: PaidSelection['script'],
) {
  const configured = setting(`${stage}_PROVIDER`) ?? setting('PAID_PROVIDER') ?? 'openai';
  const selected = selection?.provider ?? configured;
  const sameProvider = selected === configured;
  const provider = allowed.find((candidate) => candidate === selected);
  if (!provider) {
    throw new Error(
      `${stage}_PROVIDER "${selected}" is unsupported. Choose ${allowed.join(', ')}${stage === 'VOICE' ? ', or kokoro' : ''}.`,
    );
  }

  if (selection?.baseUrl && !selection.apiKey) {
    throw new Error(`Enter a ${stage.toLowerCase()} API key when overriding its base URL.`);
  }
  const baseUrl =
    selection?.baseUrl ??
    required(
      `${stage}_BASE_URL`,
      endpointFor(provider, sameProvider ? setting(`${stage}_BASE_URL`) : undefined),
    );
  const endpoint = URL.parse(baseUrl);
  if (
    !endpoint ||
    (endpoint.protocol !== 'https:' &&
      !(endpoint.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname))) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  ) {
    throw new Error(
      `${stage}_BASE_URL must use HTTPS (HTTP is allowed on loopback) without credentials, query, or fragment.`,
    );
  }

  const [keyName] = providers[provider];
  const apiKey = required(
    keyName,
    selection?.apiKey ??
      (sameProvider ? setting(`${stage}_API_KEY`) : undefined) ??
      setting(keyName) ??
      (provider === 'google' ? setting('GEMINI_API_KEY') : undefined),
  );
  const officialOpenAi = provider === 'openai' && endpoint.origin === 'https://api.openai.com';
  const model =
    provider === 'xai' && stage === 'VOICE'
      ? 'tts'
      : required(
          `${stage}_MODEL`,
          selection?.model ??
            (sameProvider ? setting(`${stage}_MODEL`) : undefined) ??
            (officialOpenAi ? openAiDefaults[stage] : undefined),
        );
  return {provider, endpoint: endpoint.href.replace(/\/$/, ''), apiKey, model, officialOpenAi};
}

function voiceConfig(selection?: PaidSelection['voice']) {
  const configured = setting('VOICE_PROVIDER') ?? setting('PAID_PROVIDER') ?? 'openai';
  if ((selection?.provider ?? configured) === 'kokoro') {
    return {provider: 'kokoro', voice: parseKokoroVoice(selection?.voice ?? defaultKokoroVoice)} as const;
  }
  const config = stageConfig('VOICE', voiceProviders, selection);
  return {
    ...config,
    format: selection?.format ?? (config.provider === configured ? setting('VOICE_FORMAT') : undefined),
    voice: required(
      'VOICE',
      selection?.voice ??
        (config.provider === configured ? setting('VOICE') : undefined) ??
        (config.officialOpenAi ? 'onyx' : undefined),
    ),
  };
}

function imageConfig(selection?: PaidSelection['image']) {
  const config = stageConfig('IMAGE', imageProviders, selection);
  const configured = setting('IMAGE_PROVIDER') ?? setting('PAID_PROVIDER') ?? 'openai';
  const sameProvider = config.provider === configured;
  const raw = selection?.options ?? (sameProvider ? setting('IMAGE_OPTIONS') : undefined);
  let options: Record<string, unknown> = {};
  if (raw) {
    try {
      options = z.record(z.string(), z.unknown()).parse(JSON.parse(raw));
    } catch {
      throw new Error('Image options must be a valid JSON object.');
    }
  }
  return {
    ...config,
    options,
    size: selection?.size ?? (sameProvider ? setting('IMAGE_SIZE') : undefined),
    aspectRatio: selection?.aspectRatio ?? (sameProvider ? setting('IMAGE_ASPECT_RATIO') : undefined),
  };
}

export function paidImageProvider(selection?: PaidSelection['image']) {
  try {
    loadEnvFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return imageConfig(selection);
}

export function paidProviders(
  planOnly: boolean,
  selection?: PaidSelection,
  video = false,
  hasStoryboard = false,
) {
  try {
    loadEnvFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const script = hasStoryboard ? undefined : stageConfig('SCRIPT', scriptProviders, selection?.script);
  if (planOnly) return {script};
  return {
    script,
    image: video ? undefined : imageConfig(selection?.image),
    voice: voiceConfig(selection?.voice),
  };
}

export type PaidProviders = ReturnType<typeof paidProviders>;
export type RemoteConfig = {
  provider: Provider;
  endpoint: string;
  apiKey: string;
  model: string;
  officialOpenAi: boolean;
  signal?: AbortSignal;
  onUsage?: (usage: ProviderTokenUsage) => void | Promise<void>;
};
