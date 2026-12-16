import { planOf, rankServices, serviceKind, type Snapshot, type SnapshotSource } from './verdict';
import { Age } from './Age';
import { isPageGrey } from './freshness';
import { Card } from './Card';
import { cardAnchor } from './card-anchor';
import { APP_NAME, SummaryBar, availabilityWord, type AvailabilityShown } from './SummaryBar';

export function CardList({
  snapshot,
  source,
  now,
  availability = null,
}: {
  readonly snapshot: Snapshot;
  readonly source: SnapshotSource;
  readonly now: Date;
  readonly availability?: AvailabilityShown | null;
}) {
  const stale = isPageGrey(snapshot.observedAt, now);
  return (
    <section className="cockpit cockpit-screen" aria-label="Cockpit" data-stale={String(stale)}>
      <header className="cockpit-header">
        <h1>Cockpit</h1>
        {stale ? <span className="cockpit-stale">stale</span> : null}
        <p>
          Page <Age asOf={snapshot.generatedAt} now={now} />
        </p>
      </header>
      <SummaryBar snapshot={snapshot} now={now} availability={availability} />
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
              pageGrey={stale}
              availabilityWord={availability !== null && service.name === APP_NAME ? availabilityWord(availability) : null}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
