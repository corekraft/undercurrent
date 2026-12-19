export type Verdict = 'All well' | 'Needs you' | 'Needs attention' | 'No data';

export type IdeaStage = 'refine' | 'approved' | 'building' | 'merged' | 'outcome';
export type IdeaState = 'queued' | 'building' | 'merged-unproven' | 'worked' | 'did-not-work' | 'unclear';
export type CellWord = 'blank' | 'off' | 'ready' | 'active' | 'not-proven';
export type UptimeState = 'up' | 'down' | 'unknown' | 'not-measured';
export type PlanStepState = 'done' | 'now' | 'blocked' | 'next' | 'later';

export interface Blocked {
  cause: string;
  sinceHours: number;
}

export interface Idea {
  title: string;
  flag: string | null;
  stage: IdeaStage;
  state: IdeaState;
  blocked: Blocked | null;
  moneyAsk: boolean;
  asOf: string;
}

export interface Cell {
  cell: CellWord;
  since: string | null;
  reason: 'test failed' | 'test unclear' | null;
}

export interface Feature {
  name: string;
  group: string | null;
  cells: Partial<Record<string, Cell>>;
  asOf: string;
}

export interface StripDay {
  date: string;
  upMinutes: number | null;
  downMinutes: number | null;
}

export interface Uptime {
  state: UptimeState;
  lastRecord: string | null;
  strip: StripDay[];
  worstDay: { date: string; downMinutes: number } | null;
  deploys: { count: number; downNear: number } | null;
  asOf: string;
}

export type AliasKind = 'ideafile' | 'planfile' | 'flagname' | 'ticket' | 'title';

export interface AliasRef {
  kind: AliasKind;
  name: string;
}

export interface PlanStep {
  alias: string;
  title: string;
  state: PlanStepState;
  blockedCause: string | null;
  replaces: AliasRef[] | null;
  subjectKey: string;
  lastChange: string | null;
  link: string | null;
  proofLink: string | null;
}

export interface PlanSource {
  file: string;
  version: string;
}

export interface Plan {
  service: string;
  purpose: string;
  source: PlanSource;
  steps: PlanStep[];
}

export interface ChangeRecord {
  subjectKey: string;
  kind: 'created' | 'changed' | 'stateChanged' | 'dropped' | 'replaced';
  before: string | null;
  after: string | null;
  observedAt: string;
}

export interface Service {
  name: string;
  ideas: Idea[];
  features: Feature[];
  uptime: Partial<Record<string, Uptime>>;
}

export type SnapshotSource = 'live' | 'file';

export type MandateCount = number | 'unknown';
export type MandateAge = number | 'none' | 'unknown';
export type MandateBehind = boolean | 'unknown';

export interface MandateRelease {
  nonprodCommit: string;
  mainHead: string;
  behind: MandateBehind;
}

export interface Mandate {
  name: string;
  label: string;
  tickets: { closed: MandateCount; total: MandateCount };
  openPulls: MandateCount;
  oldestOpenPullHours: MandateAge;
  lastMergedAt: string;
  release?: MandateRelease;
}

export interface Snapshot {
  schemaVersion: number;
  observedAt: string;
  generatedAt: string;
  services: Service[];
  plans: Plan[];
  changes: ChangeRecord[];
  mandates?: Mandate[];
}

export function planOf(snapshot: Snapshot, service: Service): Plan | undefined {
  return snapshot.plans.find((candidate) => candidate.service === service.name);
}

export const PROD_ENVIRONMENT = 'kore-prod';

const PROMISED_AGE_MINUTES = { ideas: 15, features: 15, plan: 15, uptime: 3 } as const;
const STALE_AFTER_PROMISES = 2;
export const LOOK_FIRST_LIMIT = 3;

export type LookFirstKind = 'outage' | 'not-proven' | 'money-ask' | 'blocked' | 'stale';

const RANK: readonly LookFirstKind[] = ['outage', 'not-proven', 'money-ask', 'blocked', 'stale'];

export interface LookFirstItem {
  kind: LookFirstKind;
  service: string;
  text: string;
}

export interface VerdictReading {
  verdict: Verdict;
  lookFirst: LookFirstItem[];
  notMeasured: number;
}

export function readVerdict(snapshot: Snapshot, now: Date): VerdictReading {
  const items = snapshot.services.flatMap((service) => serviceItems(service, snapshot, now));
  const ranked = [...items].sort((left, right) => RANK.indexOf(left.kind) - RANK.indexOf(right.kind));
  return {
    verdict: pickVerdict(items, snapshot.services.length),
    lookFirst: ranked.slice(0, LOOK_FIRST_LIMIT),
    notMeasured: snapshot.services.filter(isNotMeasured).length,
  };
}

export interface CurrentStep {
  title: string;
  stale: boolean;
}

export function currentStepOf(snapshot: Snapshot, verdict: Verdict, now: Date): CurrentStep | null {
  if (verdict !== 'No data') return null;
  for (const service of snapshot.services) {
    const step = planOf(snapshot, service)?.steps.find((candidate) => candidate.state === 'now');
    if (step !== undefined) {
      return { title: step.title, stale: isStale(snapshot.observedAt, PROMISED_AGE_MINUTES.plan, now) };
    }
  }
  return null;
}

export function rankServices(snapshot: Snapshot, now: Date): Service[] {
  const rankOf = (service: Service) => serviceRank(service, snapshot, now);
  return [...snapshot.services].sort((left, right) => rankOf(left) - rankOf(right));
}

export type ServiceKind = LookFirstKind | 'ok';

export function serviceKind(service: Service, snapshot: Snapshot, now: Date): ServiceKind {
  const rank = serviceRank(service, snapshot, now);
  return RANK[rank] ?? 'ok';
}

function serviceRank(service: Service, snapshot: Snapshot, now: Date): number {
  const ranks = serviceItems(service, snapshot, now).map((item) => RANK.indexOf(item.kind));
  return ranks.length === 0 ? RANK.length : Math.min(...ranks);
}

function pickVerdict(items: LookFirstItem[], serviceCount: number): Verdict {
  const kinds = new Set(items.map((item) => item.kind));
  if (kinds.has('outage') || kinds.has('not-proven') || kinds.has('blocked')) return 'Needs attention';
  if (kinds.has('stale') || serviceCount === 0) return 'No data';
  if (kinds.has('money-ask')) return 'Needs you';
  return 'All well';
}

function serviceItems(service: Service, snapshot: Snapshot, now: Date): LookFirstItem[] {
  return [
    ...ideaItems(service, now),
    ...planItems(service, snapshot, now),
    ...featureItems(service, now),
    ...uptimeItems(service, now),
  ];
}

function ideaItems(service: Service, now: Date): LookFirstItem[] {
  if (service.ideas.length === 0) return [stale(service, 'ideas are missing')];
  const fresh = service.ideas.filter((idea) => !isStale(idea.asOf, PROMISED_AGE_MINUTES.ideas, now));
  const items = fresh.flatMap((idea) => [
    ...(idea.blocked === null
      ? []
      : [item('blocked', service, `${idea.title} is blocked for ${String(idea.blocked.sinceHours)} h: ${idea.blocked.cause}`)]),
    ...(idea.moneyAsk ? [item('money-ask', service, `money ask for ${idea.title}`)] : []),
  ]);
  return fresh.length < service.ideas.length ? [...items, stale(service, 'ideas are stale')] : items;
}

function planItems(service: Service, snapshot: Snapshot, now: Date): LookFirstItem[] {
  const plan = planOf(snapshot, service);
  if (plan === undefined) return [stale(service, 'plan is missing')];
  if (isStale(snapshot.observedAt, PROMISED_AGE_MINUTES.plan, now)) return [stale(service, 'plan is stale')];
  if (plan.steps.length === 0) return [stale(service, 'plan has no steps')];
  return plan.steps
    .filter((step) => step.state === 'blocked')
    .map((step) => item('blocked', service, `plan step ${step.title} is blocked${causeSuffix(step.blockedCause)}`));
}

function causeSuffix(cause: string | null): string {
  return cause === null ? '' : `: ${cause}`;
}

function featureItems(service: Service, now: Date): LookFirstItem[] {
  if (service.features.length === 0) return [stale(service, 'features are missing')];
  const fresh = service.features.filter((feature) => !isStale(feature.asOf, PROMISED_AGE_MINUTES.features, now));
  const items = fresh.flatMap((feature) => {
    const cell = feature.cells[PROD_ENVIRONMENT];
    if (cell === undefined) return [stale(service, `${feature.name} has no cell for ${PROD_ENVIRONMENT}`)];
    if (cell.cell !== 'not-proven') return [];
    const reason = cell.reason === null ? '' : ` (${cell.reason})`;
    return [item('not-proven', service, `${feature.name} is not proven on ${PROD_ENVIRONMENT}${reason}`)];
  });
  return fresh.length < service.features.length ? [...items, stale(service, 'features are stale')] : items;
}

function uptimeItems(service: Service, now: Date): LookFirstItem[] {
  const items: LookFirstItem[] = [];
  const missing: string[] = [];
  if (service.uptime[PROD_ENVIRONMENT] === undefined) items.push(stale(service, `uptime has no reading for ${PROD_ENVIRONMENT}`));
  for (const [environment, reading] of Object.entries(service.uptime)) {
    if (reading === undefined) continue;
    if (isStale(reading.asOf, PROMISED_AGE_MINUTES.uptime, now) || reading.state === 'unknown' || reading.state === 'not-measured') {
      missing.push(environment);
    } else if (reading.state === 'down' && environment === PROD_ENVIRONMENT) {
      items.push(item('outage', service, `${environment} is down now`));
    }
  }
  if (missing.length > 0) items.push(stale(service, `uptime is stale, unknown or not measured on ${missing.join(', ')}`));
  return items;
}

function isNotMeasured(service: Service): boolean {
  return Object.values(service.uptime).some((reading) => reading?.state === 'not-measured');
}

function isStale(asOf: string, promisedMinutes: number, now: Date): boolean {
  const limitMs = STALE_AFTER_PROMISES * promisedMinutes * 60_000;
  const ageMs = now.getTime() - Date.parse(asOf);
  return Number.isNaN(ageMs) || ageMs > limitMs;
}

function item(kind: LookFirstKind, service: Service, text: string): LookFirstItem {
  return { kind, service: service.name, text: `${service.name}: ${text}` };
}

function stale(service: Service, text: string): LookFirstItem {
  return item('stale', service, text);
}
