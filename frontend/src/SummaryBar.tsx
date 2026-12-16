import { cardAnchor } from './card-anchor';
import { readVerdict, type Snapshot } from './verdict';

export function SummaryBar({ snapshot, now }: { readonly snapshot: Snapshot; readonly now: Date }) {
  const reading = readVerdict(snapshot, now);
  const notMeasuredNoun = reading.notMeasured === 1 ? 'service' : 'services';
  return (
    <section className="summary-bar" aria-label="Summary">
      <p className="summary-verdict">{reading.verdict}</p>
      {reading.lookFirst.length === 0 ? null : (
        <ol className="summary-look-first" aria-label="Look first">
          {reading.lookFirst.map((item) => (
            <li key={item.text}>
              <a href={`#${cardAnchor(item.service)}`}>{item.text}</a>
            </li>
          ))}
        </ol>
      )}
      <p className="summary-not-measured">
        {reading.notMeasured} {notMeasuredNoun} not measured
      </p>
    </section>
  );
}
