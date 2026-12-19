import { planOf, rankServices, serviceKind, type Snapshot, type SnapshotSource } from './verdict';
import { Age } from './Age';
import { isPageGrey } from './freshness';
import { Card } from './Card';
import { cardAnchor } from './card-anchor';
import { withHeartbeat, type HeartbeatView } from './heartbeat';
import { APP_NAME, SummaryBar, availabilityWord, markOf, type AvailabilityShown } from './SummaryBar';
import type { ActivationStage } from './api';
import { MandateRows } from './MandateRows';

export function CardList({
  snapshot,
  source,
  now,
  availability = null,
  heartbeat = null,
  activation = null,
}: {
  readonly snapshot: Snapshot;
  readonly source: SnapshotSource;
  readonly now: Date;
  readonly availability?: AvailabilityShown | null;
  readonly heartbeat?: HeartbeatView | null;
  readonly activation?: ActivationStage[] | null;
}) {
  const shown = availability !== null && heartbeat !== null ? withHeartbeat(availability, heartbeat) : availability;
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
      <SummaryBar snapshot={snapshot} now={now} availability={shown} pods={availability} heartbeat={heartbeat} />
      {snapshot.mandates === undefined ? null : <MandateRows mandates={snapshot.mandates} />}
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
              availabilityWord={shown !== null && service.name === APP_NAME ? availabilityWord(shown) : null}
              availabilityMark={service.name === APP_NAME ? markOf(shown) : undefined}
              activation={service.name === APP_NAME ? (activation ?? undefined) : undefined}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
