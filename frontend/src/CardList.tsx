import { planOf, rankServices, type Snapshot, type SnapshotSource } from './verdict';
import { Card } from './Card';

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
    <section className="cockpit" aria-label="Cockpit" data-stale={String(stale)}>
      <header>
        <h1>Cockpit</h1>
        <p>
          Page <time dateTime={snapshot.generatedAt}>as of {snapshot.generatedAt}</time>
        </p>
      </header>
      {rankServices(snapshot, now).map((service, index) => (
        <Card
          key={index}
          service={service}
          plan={planOf(snapshot, service)}
          source={source}
          asOf={snapshot.observedAt}
        />
      ))}
    </section>
  );
}
