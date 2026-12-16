import { cardAnchor } from './card-anchor';
import { currentStepOf, rankServices, readVerdict, serviceKind, type Snapshot, type Verdict } from './verdict';

const VERDICT_SLUG: Record<Verdict, string> = {
  'All well': 'all-well',
  'Needs you': 'needs-you',
  'Needs attention': 'needs-attention',
  'No data': 'no-data',
};

export function SummaryBar({ snapshot, now }: { readonly snapshot: Snapshot; readonly now: Date }) {
  const reading = readVerdict(snapshot, now);
  const current = currentStepOf(snapshot, reading.verdict, now);
  const notMeasuredNoun = reading.notMeasured === 1 ? 'service' : 'services';
  return (
    <section className="summary-bar" aria-label="Summary" data-verdict={VERDICT_SLUG[reading.verdict]}>
      <div className="summary-main">
        {current === null ? (
          <p className="summary-verdict">{reading.verdict}</p>
        ) : (
          <>
            <p className="summary-now">
              <span className="summary-now-text">Now: {current.title}</span>
              {current.stale ? <span className="summary-stale">STALE</span> : null}
            </p>
            <p className="summary-not-connected">Ideas, features and uptime not connected yet</p>
          </>
        )}
        {reading.notMeasured === 0 ? null : (
          <p className="summary-not-measured">
            {reading.notMeasured} {notMeasuredNoun} not measured
          </p>
        )}
      </div>
      <div className="summary-side">
        {reading.lookFirst.length === 0 ? null : (
          <>
            <p className="summary-label">Look first</p>
            <ol className="summary-look-first" aria-label="Look first">
              {reading.lookFirst.map((item) => (
                <li key={item.text} data-kind={item.kind}>
                  <a href={`#${cardAnchor(item.service)}`}>{item.text}</a>
                </li>
              ))}
            </ol>
          </>
        )}
        <p className="summary-services-label">Services</p>
        <ul className="summary-services" aria-label="Services">
          {rankServices(snapshot, now).map((service, index) => (
            <li key={index}>
              <a href={`#${cardAnchor(service.name)}`} data-kind={serviceKind(service, snapshot, now)}>
                {service.name}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
