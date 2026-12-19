import type { Mandate, MandateAge, MandateCount, MandateRelease } from './verdict';

const SHORT_COMMIT_LENGTH = 7;

export interface ReleaseRow {
  readonly nonprod: string;
  readonly main: string;
  readonly state: string;
}

export interface MandateRow {
  readonly name: string;
  readonly label: string;
  readonly tickets: string;
  readonly openPulls: string;
  readonly oldestPull: string;
  readonly lastMerge: string;
  readonly release: ReleaseRow | null;
  readonly behind: boolean;
}

export function mandateRowsOf(mandates: readonly Mandate[] | undefined): MandateRow[] {
  return (mandates ?? []).map(rowOf);
}

function rowOf(mandate: Mandate): MandateRow {
  return {
    name: mandate.name,
    label: mandate.label,
    tickets: `${countWord(mandate.tickets.closed)} of ${countWord(mandate.tickets.total)}`,
    openPulls: countWord(mandate.openPulls),
    oldestPull: ageWord(mandate.oldestOpenPullHours),
    lastMerge: mandate.lastMergedAt,
    release: mandate.release === undefined ? null : releaseRowOf(mandate.release),
    behind: mandate.release?.behind === true,
  };
}

function countWord(count: MandateCount): string {
  return String(count);
}

function ageWord(age: MandateAge): string {
  return typeof age === 'number' ? `${String(age)} h` : age;
}

function releaseRowOf(release: MandateRelease): ReleaseRow {
  return {
    nonprod: shortCommit(release.nonprodCommit),
    main: shortCommit(release.mainHead),
    state: behindWord(release.behind),
  };
}

function shortCommit(commit: string): string {
  return commit === 'unknown' ? commit : commit.slice(0, SHORT_COMMIT_LENGTH);
}

function behindWord(behind: MandateRelease['behind']): string {
  if (behind === true) return 'behind main';
  if (behind === false) return 'at main';
  return 'unknown';
}
