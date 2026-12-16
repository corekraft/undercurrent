import { planOf, rankServices, type Snapshot, type SnapshotSource } from './verdict';
import { isPageGrey } from './freshness';
import { Card } from './Card';
import { cardAnchor } from './card-anchor';
import { SummaryBar } from './SummaryBar';

export function CardList({
  snapshot,
  source,
  now,
}: {
  readonly snapshot: Snapshot;
  readonly source: SnapshotSource;
  readonly now: Date;
}) {
  const pageGrey = isPageGrey(snapshot.observedAt, now);
  return (
    <section className="cockpit" aria-label="Cockpit">
      <header>
        <h1>Cockpit</h1>
        <p>
          Page <time dateTime={snapshot.generatedAt}>as of {snapshot.generatedAt}</time>
        </p>
      </header>
      <SummaryBar snapshot={snapshot} now={now} />
      {rankServices(snapshot, now).map((service, index) => (
        <div key={index} id={cardAnchor(service.name)}>
          <Card
            service={service}
            plan={planOf(snapshot, service)}
            now={now}
            pageGrey={pageGrey}
            source={source}
            asOf={snapshot.observedAt}
          />
        </div>
      ))}
    </section>
  );
}
