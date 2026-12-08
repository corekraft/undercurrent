import type { Platform } from './stream';

export const RIBBON_KEY = ['ribbon'] as const;

export interface RibbonState {
  pod: string;
  digest: string;
  lostEvents: number;
}

export const EMPTY_RIBBON: RibbonState = { pod: '', digest: '', lostEvents: 0 };

export function withPlatform(ribbon: RibbonState, platform: Platform): RibbonState {
  return { ...ribbon, pod: platform.pod, digest: platform.digest };
}

export function withLostEvents(ribbon: RibbonState, lostEvents: number): RibbonState {
  return { ...ribbon, lostEvents };
}
