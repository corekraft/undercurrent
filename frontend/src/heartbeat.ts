import type { AvailabilityShown } from './SummaryBar';

export const HEARTBEAT_FLAG = 'undercurrent.cockpit-heartbeat';
export const HEARTBEAT_EVERY_MS = 30_000;
const FAILURES_FOR_DOWN = 2;

export interface Heartbeat {
  checked: boolean;
  failures: number;
  lastGoodAt: string | null;
}

export interface HeartbeatView {
  kind: 'none' | 'offline' | 'good' | 'failing' | 'down';
  lastGoodAt: string | null;
}

export const NO_HEARTBEAT: Heartbeat = { checked: false, failures: 0, lastGoodAt: null };

export function afterCheck(state: Heartbeat, good: boolean, at: Date): Heartbeat {
  if (good) return { checked: true, failures: 0, lastGoodAt: at.toISOString() };
  return { ...state, checked: true, failures: state.failures + 1 };
}

export function viewOf(state: Heartbeat, online: boolean): HeartbeatView {
  const { lastGoodAt } = state;
  if (!online) return { kind: 'offline', lastGoodAt };
  if (!state.checked) return { kind: 'none', lastGoodAt };
  if (state.failures >= FAILURES_FOR_DOWN) return { kind: 'down', lastGoodAt };
  return { kind: state.failures === 0 ? 'good' : 'failing', lastGoodAt };
}

function stated(state: 'down' | 'cannot-tell', pods: AvailabilityShown): AvailabilityShown {
  if (pods.kind !== 'answer') return { kind: 'answer', availability: { state, parts: [], checkedAt: '' } };
  return { kind: 'answer', availability: { ...pods.availability, state } };
}

export function withHeartbeat(pods: AvailabilityShown, view: HeartbeatView): AvailabilityShown {
  if (view.kind === 'down') return stated('down', pods);
  const unproven = view.kind === 'none' || view.kind === 'offline' || view.lastGoodAt === null;
  return unproven ? stated('cannot-tell', pods) : pods;
}
