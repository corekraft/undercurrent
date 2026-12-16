import { rankServices, type Snapshot } from './verdict';
import { Card } from './Card';

export function CardList({ snapshot, now }: { readonly snapshot: Snapshot; readonly now: Date }) {
  return (
    <section className="cockpit" aria-label="Cockpit">
      <header>
        <h1>Cockpit</h1>
        <p>
          Page <time dateTime={snapshot.generatedAt}>as of {snapshot.generatedAt}</time>
        </p>
      </header>
      {rankServices(snapshot.services, now).map((service, index) => (
        <Card key={index} service={service} />
      ))}
    </section>
  );
}
