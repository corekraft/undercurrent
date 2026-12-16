import { planOf, rankServices, type Snapshot } from './verdict';
import { isPageGrey } from './freshness';
import { Card } from './Card';

export function CardList({ snapshot, now }: { readonly snapshot: Snapshot; readonly now: Date }) {
  const pageGrey = isPageGrey(snapshot.observedAt, now);
  return (
    <section className="cockpit" aria-label="Cockpit">
      <header>
        <h1>Cockpit</h1>
        <p>
          Page <time dateTime={snapshot.generatedAt}>as of {snapshot.generatedAt}</time>
        </p>
      </header>
      {rankServices(snapshot, now).map((service, index) => (
        <Card key={index} service={service} plan={planOf(snapshot, service)} now={now} pageGrey={pageGrey} />
      ))}
    </section>
  );
}
