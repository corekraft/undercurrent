import { Age } from './Age';
import type { Freshness } from './freshness';

export function Stamp({ asOf, freshness, now }: { readonly asOf: string | null | undefined; readonly freshness: Freshness; readonly now: Date }) {
  if (freshness === 'missing' || asOf === null || asOf === undefined) return <span className="age missing">no data</span>;
  return (
    <>
      <Age asOf={asOf} now={now} />
      {freshness === 'stale' ? <span className="stale-word">stale</span> : null}
    </>
  );
}
