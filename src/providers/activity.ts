import type {PaidStage} from '../paid.ts';

export type ProviderActivityOutcome = 'started' | 'succeeded' | 'failed';

export type ProviderActivityInput = {
  stage: PaidStage;
  provider: string;
  model: string;
  outcome: ProviderActivityOutcome;
  durationMs?: number;
};

export type ProviderActivityEvent = ProviderActivityInput & {id: string; timestamp: number};
