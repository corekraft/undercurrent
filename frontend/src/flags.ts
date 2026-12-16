import type { FetchFn } from './api';

export const FLAGS_PATH = '/api/flags';
export const FLAGS_KEY = ['flags'] as const;
export const COCKPIT_SCREEN_FLAG = 'undercurrent.cockpit-screen';

export interface FlagView {
  name: string;
  on: boolean;
}

export interface FlagsAnswer {
  flags: FlagView[];
}

export async function fetchFlags(fetchFn: FetchFn): Promise<FlagsAnswer> {
  const response = await fetchFn(FLAGS_PATH);
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  return (await response.json()) as FlagsAnswer;
}

export function flagIsOn(answer: FlagsAnswer, name: string): boolean {
  return answer.flags.some((flag) => flag.name === name && flag.on);
}
