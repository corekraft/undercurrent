import { planOf, rankServices, serviceKind, type Snapshot, type SnapshotSource } from './verdict';
import { Age } from './Age';
import { Card } from './Card';
import { cardAnchor } from './card-anchor';
import { SummaryBar } from './SummaryBar';

const GREY_AFTER_MS = 30 * 60_000;

export function CardList({
  snapshot,
  source,
  now,
}: {
  readonly snapshot: Snapshot;
  readonly source: SnapshotSource;
  readonly now: Date;
}) {
  const stale = now.getTime() - Date.parse(snapshot.observedAt) > GREY_AFTER_MS;
  return (
    <section className="cockpit cockpit-screen" aria-label="Cockpit" data-stale={String(stale)}>
      <header className="cockpit-header">
        <h1>Cockpit</h1>
        {stale ? <span className="cockpit-stale">stale</span> : null}
        <p>
          Page <Age asOf={snapshot.generatedAt} now={now} />
        </p>
      </header>
      <SummaryBar snapshot={snapshot} now={now} />
      <div className="cockpit-grid">
        {rankServices(snapshot, now).map((service, index) => (
          <div key={index} id={cardAnchor(service.name)} className="cockpit-slot">
            <Card
              service={service}
              plan={planOf(snapshot, service)}
              source={source}
              asOf={snapshot.observedAt}
              now={now}
              kind={serviceKind(service, snapshot, now)}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
