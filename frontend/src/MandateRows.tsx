import { mandateRowsOf, type MandateRow } from './mandate-rows';
import type { Mandate } from './verdict';

function Fact({ name, value }: { readonly name: string; readonly value: string }) {
  return (
    <div className="mandate-fact">
      <span className="mandate-fact-name">{name}</span>
      <span className="mandate-fact-value">{value}</span>
    </div>
  );
}

function ReleaseFact({ release }: { readonly release: NonNullable<MandateRow['release']> }) {
  return (
    <div className="mandate-fact">
      <span className="mandate-fact-name">Release</span>
      <span className="mandate-fact-value">{`${release.nonprod} nonprod, ${release.main} main, ${release.state}`}</span>
    </div>
  );
}

export function MandateRows({ mandates }: { readonly mandates: readonly Mandate[] }) {
  return (
    <section className="mandate-section" aria-label="Mandates">
      <ul className="mandate-list">
        {mandateRowsOf(mandates).map((row) => (
          <li key={row.name} className="mandate-row" aria-label={row.name} data-behind={String(row.behind)}>
            <span className="mandate-name">{row.name}</span>
            <Fact name="Label" value={row.label} />
            <Fact name="Tickets" value={row.tickets} />
            <Fact name="Open pulls" value={row.openPulls} />
            <Fact name="Oldest pull" value={row.oldestPull} />
            <Fact name="Last merge" value={row.lastMerge} />
            {row.release === null ? null : <ReleaseFact release={row.release} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
