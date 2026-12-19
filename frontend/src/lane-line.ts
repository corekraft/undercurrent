import { freshnessOf } from './freshness';

export interface LaneRecord {
  readonly working: number;
  readonly blocked: number;
  readonly spendTodayUsd: number | null;
  readonly asOf: string;
}

export interface LanePart {
  readonly text: string;
  readonly grey: boolean;
}

export function laneLine(lane: LaneRecord | null, now: Date): LanePart[] {
  if (lane === null) return [{ text: 'no lane data', grey: true }];
  const grey = freshnessOf('idea', lane.asOf, now) !== 'fresh';
  return [
    { text: `${String(lane.working)} working`, grey },
    { text: `${String(lane.blocked)} blocked`, grey },
    spendPart(lane.spendTodayUsd, grey),
  ];
}

function spendPart(spendTodayUsd: number | null, grey: boolean): LanePart {
  if (spendTodayUsd === null) return { text: 'spend not measured', grey: true };
  return { text: `$${String(Math.round(spendTodayUsd))} today`, grey };
}
