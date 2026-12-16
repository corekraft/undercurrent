import { useEffect, useState } from 'react';
import type { AvailabilityPart, AvailabilityReading } from './api';
import { cardAnchor } from './card-anchor';
import { ageOf } from './age';
import {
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

const NOT_ANSWERING = 'Not answering';
const SIGN_IN_AGAIN = 'Sign in again to check';
const CHECKING = 'Checking';
const STATE_WORD = { up: 'Up', down: 'Down', 'cannot-tell': 'Cannot tell' } as const;
const PART_LABEL = { ideas: 'ideas', features: 'features', uptime: 'uptime history' } as const;

export type AvailabilityShown = AvailabilityReading | { kind: 'pending' };

type Part = keyof typeof PART_LABEL;
const MISSING_PART_ENDINGS: readonly string[] = [': ideas are missing', ': features are missing'];

export function SummaryBar({
  snapshot,
  now,
  availability,
}: {
  readonly snapshot: Snapshot;
  readonly now: Date;
  readonly availability: AvailabilityShown | null;
}) {
  if (availability === null) return <VerdictSummary snapshot={snapshot} now={now} />;
  return <AvailabilitySummary snapshot={snapshot} now={now} reading={availability} />;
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
}: {
  readonly snapshot: Snapshot;
  readonly now: Date;
  readonly reading: AvailabilityShown;
}) {
  const verdict = readVerdict(snapshot, now);
  const current = currentStepShown(snapshot, now);
  const lookFirst = current === null ? verdict.lookFirst : verdict.lookFirst.filter((item) => !isMissingPartItem(item));
  const notConnected = notConnectedLine(missingParts(snapshot));
  return (
    <section
      className="summary-bar"
      aria-label="Summary"
      data-verdict={VERDICT_SLUG[verdict.verdict]}
      data-availability={availabilityColour(reading)}
    >
      <div className="summary-main">
        <AvailabilityBigText reading={reading} />
        <StateLine reading={reading} />
        {reading.kind === 'answer' ? <CheckedLine checkedAt={reading.availability.checkedAt} /> : null}
        {current === null ? null : <NowLine current={current} />}
        {notConnected === null ? null : <p className="summary-not-connected">{notConnected}</p>}
        <NotMeasuredLine count={verdict.notMeasured} />
      </div>
      <SummarySide snapshot={snapshot} now={now} lookFirst={lookFirst} />
    </section>
  );
}

function availabilityColour(reading: AvailabilityShown): string {
  if (reading.kind === 'answer') return reading.availability.state;
  if (reading.kind === 'sign-in') return 'cannot-tell';
  return reading.kind;
}

function AvailabilityBigText({ reading }: { readonly reading: AvailabilityShown }) {
  if (reading.kind === 'sign-in') {
    return (
      <p className="summary-availability summary-big" data-state="cannot-tell">
        {STATE_WORD['cannot-tell']}
      </p>
    );
  }
  if (reading.kind === 'silent') {
    return (
      <p className="summary-availability summary-big" data-state="silent">
        {NOT_ANSWERING}
      </p>
    );
  }
  if (reading.kind === 'pending') {
    return (
      <p className="summary-availability summary-big" data-state="pending">
        {CHECKING}
      </p>
    );
  }
  return (
    <p className="summary-availability summary-big" data-state={reading.availability.state}>
      {STATE_WORD[reading.availability.state]}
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

function CheckedLine({ checkedAt }: { readonly checkedAt: string }) {
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      setClock(new Date());
    }, 1_000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return <p className="summary-checked">{checkedAgo(checkedAt, clock)}</p>;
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
}: {
  readonly snapshot: Snapshot;
  readonly now: Date;
  readonly lookFirst: LookFirstItem[];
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
            <a href={`#${cardAnchor(service.name)}`} data-kind={serviceKind(service, snapshot, now)}>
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
