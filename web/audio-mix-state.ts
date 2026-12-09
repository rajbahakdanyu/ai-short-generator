import {useEffect, useMemo, useState} from 'react';
import type {AudioMixInput} from '../src/audio-mix.ts';
import {errorMessage} from '../src/errors.ts';
import {requestAudioMix} from './api.ts';

export function useAudioMix(input: AudioMixInput | undefined, blocked: boolean) {
  const key = input ? JSON.stringify(input) : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: The key includes every audio input; caption-only edits must not restart processing.
  const stable = useMemo(() => input, [key]);
  const [result, setResult] = useState<{key: string; source?: Blob; error?: string}>();
  const current = result?.key === key ? result : undefined;
  const pending = !!stable && !current;

  useEffect(() => {
    if (!stable || !key || !pending || blocked) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)]);
    const generate = async () => {
      try {
        const source = await requestAudioMix(stable, signal);
        if (!controller.signal.aborted) setResult({key, source});
      } catch (error) {
        if (!controller.signal.aborted) setResult({key, error: errorMessage(error)});
      }
    };
    const timer = setTimeout(() => void generate(), 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [stable, key, pending, blocked]);

  return {
    source: current?.source,
    error: current?.error,
    pending,
    retry: () => setResult(undefined),
  };
}
