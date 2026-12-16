import type { CSSProperties, ReactNode } from 'react';
import { freshnessOf, type FieldKind, type Freshness } from './freshness';
import type { Plan, Service, SnapshotSource } from './verdict';
import { PlanView } from './PlanView';

const GREY_TEXT = '#6e7781';

function greyWhen(grey: boolean): CSSProperties | undefined {
  return grey ? { color: GREY_TEXT } : undefined;
}

function Stamp({ asOf, freshness }: { readonly asOf: string | null | undefined; readonly freshness: Freshness }) {
  if (freshness === 'missing') return <span className="stamp">no data</span>;
  return (
    <span className="stamp">
      <time dateTime={asOf ?? undefined}>as of {asOf}</time>
      {freshness === 'stale' ? ' stale' : null}
    </span>
  );
}

function Field({
  kind,
  asOf,
  now,
  pageGrey,
  children,
}: {
  readonly kind: FieldKind;
  readonly asOf: string | null | undefined;
  readonly now: Date;
  readonly pageGrey: boolean;
  readonly children: ReactNode;
}) {
  const freshness = freshnessOf(kind, asOf, now);
  return (
    <li style={greyWhen(pageGrey || freshness !== 'fresh')}>
      {children} <Stamp asOf={asOf} freshness={freshness} />
    </li>
  );
}

export function Card({
  service,
  plan,
  now,
  pageGrey,
  source,
  asOf,
}: {
  readonly service: Service;
  readonly plan?: Plan;
  readonly now: Date;
  readonly pageGrey: boolean;
  readonly source: SnapshotSource;
  readonly asOf: string;
}) {
  const readings = Object.entries(service.uptime).flatMap(([environment, reading]) =>
    reading === undefined ? [] : [{ environment, reading }],
  );
  return (
    <article className="cockpit-card" data-service={service.name} style={greyWhen(pageGrey)}>
      <h2>{service.name}</h2>
      <p className="snapshot-stamp">
        <span className="source">{source}</span> <time dateTime={asOf}>as of {asOf}</time>
      </p>
      <div className="plan-slot" data-slot="plan">{plan === undefined ? null : <PlanView plan={plan} />}</div>
      <h3>Ideas</h3>
      <ol className="ideas">
        {service.ideas.map((idea, index) => (
          <Field key={index} kind="idea" asOf={idea.asOf} now={now} pageGrey={pageGrey}>
            <span className="idea-title">{idea.title}</span> <span>{idea.stage}</span> <span>{idea.state}</span>
          </Field>
        ))}
      </ol>
      <h3>Features</h3>
      <ul className="features">
        {service.features.map((feature, index) => (
          <Field key={index} kind="activation" asOf={feature.asOf} now={now} pageGrey={pageGrey}>
            <span>{feature.name}</span>
          </Field>
        ))}
      </ul>
      <h3>Uptime</h3>
      <ul className="uptime">
        {readings.map(({ environment, reading }) => (
          <Field key={environment} kind="uptime" asOf={reading.asOf} now={now} pageGrey={pageGrey}>
            <span>{environment}</span> <span>{reading.state}</span>
          </Field>
        ))}
      </ul>
    </article>
  );
}
