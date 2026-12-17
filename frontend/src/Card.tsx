import type { ActivationStage, StageProof } from './api';
import type { Feature, Idea, Plan, Service, ServiceKind, SnapshotSource, StripDay, Uptime } from './verdict';
import { freshnessOf, type FieldKind, type Freshness } from './freshness';
import { Age } from './Age';
import { Stamp } from './Stamp';
import { PlanView } from './PlanView';

const ENVIRONMENT_PREFIX = 'kore-';

const NOTHING_REPORTED = 'no data';

const KIND_WORD: Record<ServiceKind, string> = {
  outage: 'down',
  'not-proven': 'not proven',
  'money-ask': 'money ask',
  blocked: 'blocked',
  stale: 'stale data',
  ok: 'well',
};

function Environment({ name }: { readonly name: string }) {
  if (!name.startsWith(ENVIRONMENT_PREFIX)) return <span className="env">{name}</span>;
  return (
    <span className="env">
      <span className="env-prefix">{ENVIRONMENT_PREFIX}</span>
      {name.slice(ENVIRONMENT_PREFIX.length)}
    </span>
  );
}

function isUnmeasuredDay(day: StripDay): boolean {
  return day.upMinutes === null && day.downMinutes === null;
}

function dayKind(day: StripDay): 'up' | 'down' | 'none' {
  if (day.downMinutes !== null && day.downMinutes > 0) return 'down';
  return day.upMinutes !== null && day.upMinutes > 0 ? 'up' : 'none';
}

function dayTitle(day: StripDay): string {
  const kind = dayKind(day);
  if (kind === 'down') return `${day.date}: ${String(day.downMinutes)} min down`;
  if (isUnmeasuredDay(day)) return `${day.date}: not measured`;
  return `${day.date}: ${kind === 'up' ? 'up all day' : 'no record'}`;
}

function daysWord(count: number): string {
  return count === 1 ? 'day' : 'days';
}

function stripLabel(strip: StripDay[]): string {
  const downDays = strip.filter((day) => dayKind(day) === 'down').length;
  const unmeasured = strip.filter(isUnmeasuredDay).length;
  const days = `Last ${String(strip.length)} days`;
  const downWords = downDays === 0 ? 'no downtime' : `${String(downDays)} ${daysWord(downDays)} with downtime`;
  if (unmeasured === 0) return `${days}: ${downWords}`;
  return `${days}: ${downWords}, ${String(unmeasured)} ${daysWord(unmeasured)} not measured`;
}

function rowFreshness(kind: FieldKind, asOf: string | null | undefined, now: Date, pageGrey: boolean): { freshness: Freshness; fresh: string } {
  const freshness = freshnessOf(kind, asOf, now);
  return { freshness, fresh: String(!pageGrey && freshness === 'fresh') };
}

function UptimeRow({ environment, reading, now, pageGrey }: { readonly environment: string; readonly reading: Uptime; readonly now: Date; readonly pageGrey: boolean }) {
  const { freshness, fresh } = rowFreshness('uptime', reading.asOf, now, pageGrey);
  return (
    <li data-fresh={fresh}>
      <Environment name={environment} />
      <span className="chip" data-state={reading.state}>
        {reading.state}
      </span>
      <span className="strip" role="img" aria-label={stripLabel(reading.strip)}>
        {reading.strip.map((day) => (
          <span key={day.date} data-day={dayKind(day)} title={dayTitle(day)} />
        ))}
      </span>
      {reading.worstDay === null ? null : (
        <span className="chip meta">{`worst ${reading.worstDay.date.slice(5)}: ${String(reading.worstDay.downMinutes)} min`}</span>
      )}
      {reading.deploys === null ? null : <span className="chip meta">{`${String(reading.deploys.count)} deploys`}</span>}
      <Stamp asOf={reading.asOf} freshness={freshness} now={now} />
    </li>
  );
}

function FeatureRow({ feature, environments, now, pageGrey }: { readonly feature: Feature; readonly environments: string[]; readonly now: Date; readonly pageGrey: boolean }) {
  const { freshness, fresh } = rowFreshness('activation', feature.asOf, now, pageGrey);
  return (
    <li data-fresh={fresh}>
      <span className="feature-name">{feature.name}</span>
      <span className="cells">
        {environments.map((environment) => {
          const cell = feature.cells[environment];
          return (
            <span key={environment} className="chip" data-cell={cell?.cell ?? 'missing'} title={cell?.reason ?? undefined}>
              {environment} {cell?.cell ?? 'no cell'}
            </span>
          );
        })}
      </span>
      <Stamp asOf={feature.asOf} freshness={freshness} now={now} />
    </li>
  );
}

function IdeaRow({ idea, now, pageGrey }: { readonly idea: Idea; readonly now: Date; readonly pageGrey: boolean }) {
  const { freshness, fresh } = rowFreshness('idea', idea.asOf, now, pageGrey);
  return (
    <li data-fresh={fresh}>
      <span className="idea-title">{idea.title}</span>
      {idea.stage === idea.state ? null : (
        <span className="chip" data-stage={idea.stage}>
          {idea.stage}
        </span>
      )}
      <span className="chip" data-idea-state={idea.state}>
        {idea.state}
      </span>
      {idea.blocked === null ? null : (
        <span className="chip" data-flag="blocked" title={idea.blocked.cause}>{`blocked ${String(idea.blocked.sinceHours)} h`}</span>
      )}
      {idea.moneyAsk ? (
        <span className="chip" data-flag="money">
          money ask
        </span>
      ) : null}
      <Stamp asOf={idea.asOf} freshness={freshness} now={now} />
    </li>
  );
}

function proofLine(stage: number, proofs: StageProof[]): string {
  const proof = proofs.filter((candidate) => candidate.stage === stage).at(-1);
  return proof === undefined ? `no proof for stage ${String(stage)}` : `${proof.source} ${proof.reference} ${proof.digest}`;
}

function FlagRow({ flag }: { readonly flag: ActivationStage }) {
  return (
    <li>
      <span className="flag-name">{flag.flag}</span>
      <span className="chip" data-stage={flag.stage}>
        {`stage ${String(flag.stage)}`}
      </span>
      <span className="proof">{proofLine(flag.stage, flag.proofs)}</span>
    </li>
  );
}

function FlagsReadout({ flags }: { readonly flags: ActivationStage[] }) {
  if (flags.length === 0) return null;
  return (
    <div className="readouts">
      <section className="readout activation">
        <h3>Flags</h3>
        <ul className="stages">
          {flags.map((flag) => (
            <FlagRow key={flag.flag} flag={flag} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function missingSentence(missing: string[]): string {
  const head = missing.slice(0, -1).join(', ');
  const tail = missing.at(-1) ?? '';
  const named = head === '' ? tail : `${head} or ${tail}`;
  return `No ${named} reported.`;
}

export function Card({
  service,
  plan,
  source,
  asOf,
  now,
  kind,
  pageGrey,
  availabilityWord = null,
  availabilityMark,
  activation = [],
}: {
  readonly service: Service;
  readonly plan?: Plan;
  readonly source: SnapshotSource;
  readonly asOf: string;
  readonly now: Date;
  readonly kind: ServiceKind;
  readonly pageGrey: boolean;
  readonly availabilityWord?: string | null;
  readonly availabilityMark?: string;
  readonly activation?: ActivationStage[];
}) {
  const readings = Object.entries(service.uptime).flatMap(([environment, reading]) =>
    reading === undefined ? [] : [{ environment, reading }],
  );
  const environments = [...new Set(service.features.flatMap((feature) => Object.keys(feature.cells)))].sort((left, right) =>
    left.localeCompare(right),
  );
  const missing = [
    ...(plan === undefined ? ['plan'] : []),
    ...(service.ideas.length === 0 ? ['ideas'] : []),
    ...(service.features.length === 0 ? ['features'] : []),
    ...(readings.length === 0 ? ['uptime'] : []),
  ];
  const hasReadouts = readings.length + service.features.length + service.ideas.length > 0;
  const stateWord = kind === 'stale' && !hasReadouts ? NOTHING_REPORTED : KIND_WORD[kind];
  return (
    <article className="cockpit-card" data-service={service.name} data-kind={kind} data-grey={String(pageGrey)} data-availability={availabilityMark}>
      <header className="card-head">
        <h2>
          <span className="led" aria-hidden="true" />
          {service.name}
        </h2>
        <span className="card-state">{availabilityWord ?? stateWord}</span>
        <p className="snapshot-stamp">
          <span className="source">{source}</span>
          <Age asOf={asOf} now={now} />
        </p>
      </header>
      <div className="plan-slot" data-slot="plan">
        {plan === undefined ? null : <PlanView plan={plan} fresh={!pageGrey} />}
      </div>
      {hasReadouts ? (
        <div className="readouts">
          {readings.length === 0 ? null : (
            <section className="readout">
              <h3>Uptime</h3>
              <ul className="uptime">
                {readings.map(({ environment, reading }) => (
                  <UptimeRow key={environment} environment={environment} reading={reading} now={now} pageGrey={pageGrey} />
                ))}
              </ul>
            </section>
          )}
          {service.features.length === 0 ? null : (
            <section className="readout">
              <h3>Activation</h3>
              <ul className="features">
                {service.features.map((feature, index) => (
                  <FeatureRow key={index} feature={feature} environments={environments} now={now} pageGrey={pageGrey} />
                ))}
              </ul>
            </section>
          )}
          {service.ideas.length === 0 ? null : (
            <section className="readout">
              <h3>Ideas</h3>
              <ol className="ideas">
                {service.ideas.map((idea, index) => (
                  <IdeaRow key={index} idea={idea} now={now} pageGrey={pageGrey} />
                ))}
              </ol>
            </section>
          )}
        </div>
      ) : null}
      <FlagsReadout flags={activation} />
      {missing.length === 0 ? null : <p className="quiet">{missingSentence(missing)}</p>}
    </article>
  );
}
