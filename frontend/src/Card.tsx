import type { Plan, Service, SnapshotSource } from './verdict';
import { PlanView } from './PlanView';

function Stamp({ asOf }: { readonly asOf: string }) {
  return <time dateTime={asOf}>as of {asOf}</time>;
}

export function Card({
  service,
  plan,
  source,
  asOf,
}: {
  readonly service: Service;
  readonly plan?: Plan;
  readonly source: SnapshotSource;
  readonly asOf: string;
}) {
  const readings = Object.entries(service.uptime).flatMap(([environment, reading]) =>
    reading === undefined ? [] : [{ environment, reading }],
  );
  return (
    <article className="cockpit-card" data-service={service.name}>
      <h2>{service.name}</h2>
      <p className="snapshot-stamp">
        <span className="source">{source}</span> <Stamp asOf={asOf} />
      </p>
      <div className="plan-slot" data-slot="plan">{plan === undefined ? null : <PlanView plan={plan} />}</div>
      <h3>Ideas</h3>
      <ol className="ideas">
        {service.ideas.map((idea, index) => (
          <li key={index}>
            <span className="idea-title">{idea.title}</span> <span>{idea.stage}</span> <span>{idea.state}</span>{' '}
            <Stamp asOf={idea.asOf} />
          </li>
        ))}
      </ol>
      <h3>Features</h3>
      <ul className="features">
        {service.features.map((feature, index) => (
          <li key={index}>
            <span>{feature.name}</span> <Stamp asOf={feature.asOf} />
          </li>
        ))}
      </ul>
      <h3>Uptime</h3>
      <ul className="uptime">
        {readings.map(({ environment, reading }) => (
          <li key={environment}>
            <span>{environment}</span> <span>{reading.state}</span> <Stamp asOf={reading.asOf} />
          </li>
        ))}
      </ul>
    </article>
  );
}
