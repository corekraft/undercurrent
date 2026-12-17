import { useEffect, useState } from 'react';
import type { AvailabilityPart, AvailabilityReading } from './api';
import { cardAnchor } from './card-anchor';
import { ageOf } from './age';
import type { HeartbeatView } from './heartbeat';
import {
  LOOK_FIRST_LIMIT,
  currentStepOf,
  rankServices,
  readVerdict,
  serviceKind,
  type CurrentStep,
  type LookFirstItem,
  type Snapshot,
  type Verdict,
} from './verdict';

const VERDICT_SLUG: Record<Verdict, string> = {
  'All well': 'all-well',
  'Needs you': 'needs-you',
  'Needs attention': 'needs-attention',
  'No data': 'no-data',
};

export const APP_NAME = 'undercurrent';
const NOT_ANSWERING = 'Not answering';
const SIGN_IN_AGAIN = 'Sign in again to check';
const CHECKING = 'Checking';
const STATE_WORD = { up: 'Up', down: 'Down', 'cannot-tell': 'Cannot tell' } as const;
const PART_LABEL = { ideas: 'ideas', features: 'features', uptime: 'uptime history' } as const;

export type AvailabilityShown = AvailabilityReading | { kind: 'pending' };

export function availabilityWord(reading: AvailabilityShown): string {
  if (reading.kind === 'sign-in') return STATE_WORD['cannot-tell'];
  if (reading.kind === 'silent') return NOT_ANSWERING;
  if (reading.kind === 'pending') return CHECKING;
  return STATE_WORD[reading.availability.state];
}

function clusterCannotTell(pods: AvailabilityShown): boolean {
  return pods.kind === 'answer' && pods.availability.state === 'cannot-tell';
}

function causeOfCannotTell(reading: AvailabilityShown, pods: AvailabilityShown, heartbeat: HeartbeatView | null): string | null {
  if (reading.kind === 'sign-in') return 'sign in again to check the application';
  if (reading.kind !== 'answer' || reading.availability.state !== 'cannot-tell') return null;
  if (heartbeat?.kind === 'offline') return 'this browser is offline, so the application cannot be checked';
  if (heartbeat?.kind === 'none') return 'the application has not been checked yet';
  if (heartbeat?.kind === 'failing' && heartbeat.lastGoodAt === null && !clusterCannotTell(pods)) return 'the application did not answer the first check';
  return 'the cluster gave no clear count of the running parts';
}

function availabilityItem(reading: AvailabilityShown, pods: AvailabilityShown, heartbeat: HeartbeatView | null): LookFirstItem[] {
  const cause = causeOfCannotTell(reading, pods, heartbeat);
  if (cause !== null) return [{ kind: 'stale', service: APP_NAME, text: `${APP_NAME}: ${cause}` }];
  if (reading.kind === 'silent') return [{ kind: 'outage', service: APP_NAME, text: `${APP_NAME}: the application does not answer` }];
  if (reading.kind !== 'answer' || reading.availability.state !== 'down') return [];
  const missing = reading.availability.parts.filter((part) => part.availableReplicas === 0);
  const named = missing.length === 0 ? '' : `, no available replica: ${missing.map(partReadyText).join(', ')}`;
  return [{ kind: 'outage', service: APP_NAME, text: `${APP_NAME}: the application is down${named}` }];
}

type Part = keyof typeof PART_LABEL;
const MISSING_PART_ENDINGS: readonly string[] = [': ideas are missing', ': features are missing'];

export function SummaryBar({
  snapshot,
  now,
  availability,
  pods = availability,
  heartbeat = null,
}: {
  readonly snapshot: Snapshot;
  readonly now: Date;
  readonly availability: AvailabilityShown | null;
  readonly pods?: AvailabilityShown | null;
  readonly heartbeat?: HeartbeatView | null;
}) {
  if (availability === null) return <VerdictSummary snapshot={snapshot} now={now} />;
  return <AvailabilitySummary snapshot={snapshot} now={now} reading={availability} pods={pods ?? availability} heartbeat={heartbeat} />;
}

function VerdictSummary({ snapshot, now }: { readonly snapshot: Snapshot; readonly now: Date }) {
  const reading = readVerdict(snapshot, now);
  const current = currentStepOf(snapshot, reading.verdict, now);
  return (
    <section className="summary-bar" aria-label="Summary" data-verdict={VERDICT_SLUG[reading.verdict]}>
      <div className="summary-main">
        {current === null ? (
          <p className="summary-verdict">{reading.verdict}</p>
        ) : (
          <>
            <NowLine current={current} />
            <p className="summary-not-connected">Ideas, features and uptime not connected yet</p>
          </>
        )}
        <NotMeasuredLine count={reading.notMeasured} />
      </div>
      <SummarySide snapshot={snapshot} now={now} lookFirst={reading.lookFirst} />
    </section>
  );
}

function AvailabilitySummary({
  snapshot,
  now,
  reading,
  pods,
  heartbeat,
}: {
  readonly snapshot: Snapshot;
  readonly now: Date;
  readonly reading: AvailabilityShown;
  readonly pods: AvailabilityShown;
  readonly heartbeat: HeartbeatView | null;
}) {
  const verdict = readVerdict(snapshot, now);
  const current = currentStepShown(snapshot, now);
  const rest = current === null ? verdict.lookFirst : verdict.lookFirst.filter((item) => !isMissingPartItem(item));
  const lookFirst = [...availabilityItem(reading, pods, heartbeat), ...rest].slice(0, LOOK_FIRST_LIMIT);
  const notConnected = notConnectedLine(missingParts(snapshot));
  return (
    <section
      className="summary-bar"
      aria-label="Summary"
      data-verdict={VERDICT_SLUG[verdict.verdict]}
      data-availability={availabilityState(reading)}
    >
      <div className="summary-main">
        <AvailabilityBigText reading={reading} />
        <StateLine reading={reading} />
        <CheckLines reading={reading} heartbeat={heartbeat} />
        {current === null ? null : <NowLine current={current} />}
        {notConnected === null ? null : <p className="summary-not-connected">{notConnected}</p>}
        <NotMeasuredLine count={verdict.notMeasured} />
      </div>
      <SummarySide snapshot={snapshot} now={now} lookFirst={lookFirst} appState={markOf(reading)} />
    </section>
  );
}

export function markOf(reading: AvailabilityShown | null): string | undefined {
  return reading === null || reading.kind === 'pending' ? undefined : availabilityState(reading);
}

export function availabilityState(reading: AvailabilityShown): string {
  if (reading.kind === 'answer') return reading.availability.state;
  if (reading.kind === 'sign-in') return 'cannot-tell';
  return reading.kind;
}

function AvailabilityBigText({ reading }: { readonly reading: AvailabilityShown }) {
  return (
    <p className="summary-availability summary-big" data-state={availabilityState(reading)}>
      {availabilityWord(reading)}
    </p>
  );
}

function StateLine({ reading }: { readonly reading: AvailabilityShown }) {
  if (reading.kind === 'sign-in') return <p className="summary-sign-in">{SIGN_IN_AGAIN}</p>;
  return <DownParts reading={reading} />;
}

function DownParts({ reading }: { readonly reading: AvailabilityShown }) {
  if (reading.kind !== 'answer' || reading.availability.state !== 'down') return null;
  const missing = reading.availability.parts.filter((part) => part.availableReplicas === 0);
  if (missing.length === 0) return null;
  return <p className="summary-down-parts">{missing.map(partReadyText).join(', ')}</p>;
}

function partReadyText(part: AvailabilityPart): string {
  const name = part.name.replace('undercurrent-', '');
  const ready = String(part.availableReplicas);
  return part.specReplicas === null ? `${name}: ${ready} ready` : `${name}: ${ready} of ${String(part.specReplicas)} ready`;
}

function CheckLines({ reading, heartbeat }: { readonly reading: AvailabilityShown; readonly heartbeat: HeartbeatView | null }) {
  if (heartbeat === null) return reading.kind === 'answer' ? <CheckedLine checkedAt={reading.availability.checkedAt} /> : null;
  return (
    <>
      <p className="summary-beat">{partsRunningText(reading)}</p>
      <p className="summary-beat">
        <ApplicationLine heartbeat={heartbeat} />
      </p>
    </>
  );
}

function partsRunningText(reading: AvailabilityShown): string {
  const parts = reading.kind === 'answer' ? reading.availability.parts : [];
  if (parts.length === 0) return 'Parts running: not known';
  const running = parts.filter((part) => part.availableReplicas > 0).length;
  return `Parts running: ${String(running)} of ${String(parts.length)}`;
}

function ApplicationLine({ heartbeat }: { readonly heartbeat: HeartbeatView }) {
  const clock = useClock();
  const { kind, lastGoodAt } = heartbeat;
  if (kind === 'none') return <>No application check yet</>;
  if (kind === 'offline') return <>This browser is offline, so the application cannot be checked</>;
  if (kind === 'down') return <>Application does not answer, last good check at {utcTimeOf(lastGoodAt)}</>;
  const ago = lastGoodAt === null ? 'no good check yet' : secondsAgo(lastGoodAt, clock);
  return <>{kind === 'good' ? `Application answers, checked ${ago}` : `Application did not answer, last good check ${ago}`}</>;
}

function utcTimeOf(at: string | null): string {
  return at === null ? 'never' : `${new Date(at).toISOString().slice(11, 19)} UTC`;
}

function secondsAgo(at: string, clock: Date): string {
  const seconds = Math.floor((clock.getTime() - Date.parse(at)) / 1_000);
  return seconds < 60 ? `${String(Math.max(0, seconds))} seconds ago` : ageOf(at, clock);
}

function useClock(): Date {
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      setClock(new Date());
    }, 1_000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return clock;
}

function CheckedLine({ checkedAt }: { readonly checkedAt: string }) {
  return <p className="summary-checked">{checkedAgo(checkedAt, useClock())}</p>;
}

function checkedAgo(checkedAt: string, clock: Date): string {
  const seconds = Math.floor((clock.getTime() - Date.parse(checkedAt)) / 1_000);
  if (Number.isNaN(seconds)) return 'checked unknown';
  if (seconds < 60) return `checked ${String(Math.max(0, seconds))} s ago`;
  return `checked ${ageOf(checkedAt, clock)}`;
}

function NowLine({ current }: { readonly current: CurrentStep }) {
  return (
    <p className="summary-now">
      <span className="summary-now-text">Now: {current.title}</span>
      {current.stale ? <span className="summary-stale">STALE</span> : null}
    </p>
  );
}

function NotMeasuredLine({ count }: { readonly count: number }) {
  if (count === 0) return null;
  const noun = count === 1 ? 'service' : 'services';
  return (
    <p className="summary-not-measured">
      {count} {noun} not measured
    </p>
  );
}

function SummarySide({
  snapshot,
  now,
  lookFirst,
  appState,
}: {
  readonly snapshot: Snapshot;
  readonly now: Date;
  readonly lookFirst: LookFirstItem[];
  readonly appState?: string;
}) {
  return (
    <div className="summary-side">
      {lookFirst.length === 0 ? null : (
        <>
          <p className="summary-label">Look first</p>
          <ol className="summary-look-first" aria-label="Look first">
            {lookFirst.map((item) => (
              <li key={item.text} data-kind={item.kind}>
                <a href={`#${cardAnchor(item.service)}`}>{item.text}</a>
              </li>
            ))}
          </ol>
        </>
      )}
      <p className="summary-services-label">Services</p>
      <ul className="summary-services" aria-label="Services">
        {rankServices(snapshot, now).map((service, index) => (
          <li key={index}>
            <a
              href={`#${cardAnchor(service.name)}`}
              data-kind={serviceKind(service, snapshot, now)}
              data-availability={service.name === APP_NAME ? appState : undefined}
            >
              {service.name}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function currentStepShown(snapshot: Snapshot, now: Date): CurrentStep | null {
  return currentStepOf(snapshot, 'No data', now);
}

function isMissingPartItem(item: LookFirstItem): boolean {
  return MISSING_PART_ENDINGS.some((ending) => item.text.endsWith(ending));
}

function missingParts(snapshot: Snapshot): Part[] {
  const parts: Part[] = [];
  if (snapshot.services.every((service) => service.ideas.length === 0)) parts.push('ideas');
  if (snapshot.services.every((service) => service.features.length === 0)) parts.push('features');
  if (snapshot.services.every((service) => Object.keys(service.uptime).length === 0)) parts.push('uptime');
  return parts;
}

function notConnectedLine(parts: readonly Part[]): string | null {
  if (parts.length === 0) return null;
  const sentence = joinWords(parts.map((part) => PART_LABEL[part]));
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)} not connected yet`;
}

function joinWords(words: readonly string[]): string {
  const head = words.slice(0, -1);
  const tail = words.slice(-1).join('');
  return head.length === 0 ? tail : `${head.join(', ')} and ${tail}`;
}
