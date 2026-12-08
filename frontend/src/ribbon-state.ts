import type { Platform } from './stream';

export const RIBBON_KEY = ['ribbon'] as const;

export interface RibbonState {
  pod: string;
  digest: string;
  lostEvents: number;
  seenDigest: string;
  deploys: number;
}

export const EMPTY_RIBBON: RibbonState = {
  pod: '',
  digest: '',
  lostEvents: 0,
  seenDigest: '',
  deploys: 0,
};

export function withPlatform(ribbon: RibbonState, platform: Platform): RibbonState {
  const { digest } = platform;
  if (digest === '') return { ...ribbon, pod: platform.pod, digest };
  const changed = ribbon.seenDigest !== '' && digest !== ribbon.seenDigest;
  return {
    ...ribbon,
    pod: platform.pod,
    digest,
    seenDigest: digest,
    deploys: changed ? ribbon.deploys + 1 : ribbon.deploys,
  };
}

export function withLostEvents(ribbon: RibbonState, lostEvents: number): RibbonState {
  return { ...ribbon, lostEvents };
}
