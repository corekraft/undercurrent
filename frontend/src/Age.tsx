import { ageOf } from './age';

export function Age({ asOf, now }: { readonly asOf: string; readonly now: Date }) {
  return (
    <time className="age" dateTime={asOf} tabIndex={0}>
      {ageOf(asOf, now)}
      <span className="exact">{asOf}</span>
    </time>
  );
}
