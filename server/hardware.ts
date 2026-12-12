import {cpus, totalmem} from 'node:os';

const gib = 1024 ** 3;

export type HardwareFacts = {
  platform: string;
  architecture: string;
  logicalProcessors: number;
  memoryGiB: number;
};

export type HardwareSuggestion = {
  compatibility: 'documented-baseline' | 'constrained' | 'untested';
  title: string;
  facts: HardwareFacts;
  recommendation: {
    format: 'illustrated' | 'animated';
    imagePreset: 'turbo';
    scenes: 3;
  };
  guidance: string;
  tradeoff: string;
  caveat: string;
};

export function detectHardware() {
  const processors = cpus();
  return {
    facts: {
      platform: process.platform,
      architecture: process.arch,
      logicalProcessors: processors.length,
      memoryGiB: Math.round(totalmem() / gib),
    },
    cpuModel: processors[0]?.model,
  };
}

export function suggestLocalSettings(facts: HardwareFacts): HardwareSuggestion {
  if (facts.platform !== 'darwin' || facts.architecture !== 'arm64') {
    return {
      compatibility: 'untested',
      title: 'No tested bundled hardware profile',
      facts,
      recommendation: {format: 'animated', imagePreset: 'turbo', scenes: 3},
      guidance:
        'The documented setup target is Apple Silicon macOS. Start with animated diagrams and three scenes; keep custom runtimes and models on manual settings until you verify compatibility.',
      tradeoff:
        'Animated diagrams avoid the local image-generation runtime but do not create AI illustrations.',
      caveat:
        'This suggestion does not validate custom models, operating-system support, GPU availability, or GPU memory.',
    };
  }

  if (facts.memoryGiB < 16 || facts.logicalProcessors < 4) {
    return {
      compatibility: 'constrained',
      title: 'Lower-resource Apple Silicon starting point',
      facts,
      recommendation: {format: 'animated', imagePreset: 'turbo', scenes: 3},
      guidance:
        'Start with animated diagrams and three scenes when installed memory is below 16 GiB or processor count is below four. You can switch to illustrated generation if the machine remains responsive.',
      tradeoff: 'Animated diagrams use less image-generation memory but replace generated illustrations.',
      caveat:
        'This uses installed memory and logical processor count as heuristics; it does not measure free memory or GPU memory.',
    };
  }

  return {
    compatibility: 'documented-baseline',
    title: 'Documented Apple Silicon starting point',
    facts,
    recommendation: {format: 'illustrated', imagePreset: 'turbo', scenes: 3},
    guidance:
      'Start with the SD-Turbo catalog model and three scenes. Its two-step image generation is the speed-oriented option.',
    tradeoff:
      'Standard Stable Diffusion and SDXL presets can trade longer generation time and memory for detail.',
    caveat:
      'This is a conservative starting point, not a performance guarantee. Timing estimates become more useful after matching completed runs.',
  };
}

export function localHardwareSuggestion() {
  return suggestLocalSettings(detectHardware().facts);
}
