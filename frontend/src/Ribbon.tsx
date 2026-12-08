import { skipToken, useQuery } from '@tanstack/react-query';
import { EMPTY_RIBBON, RIBBON_KEY, type RibbonState } from './ribbon-state';

const HASH_CHARACTERS = 12;
const NO_DIGEST = 'no digest';

function shortDigest(digest: string): string {
  return `sha256:${digest.replace(/^sha256:/, '').slice(0, HASH_CHARACTERS)}`;
}

export function Ribbon() {
  const { data = EMPTY_RIBBON } = useQuery<RibbonState>({
    queryKey: RIBBON_KEY,
    queryFn: skipToken,
    gcTime: Infinity,
  });
  return (
    <dl className="ribbon">
      <div>
        <dt>Pod</dt>
        <dd id="pod">{data.pod}</dd>
      </div>
      <div>
        <dt>Digest</dt>
        <dd id="digest" title={data.digest}>
          {data.digest === '' ? NO_DIGEST : shortDigest(data.digest)}
        </dd>
      </div>
      <div>
        <dt>Deploys seen</dt>
        <dd id="deploys">{data.deploys}</dd>
      </div>
      <div>
        <dt>Lost events</dt>
        <dd id="lost">{data.lostEvents}</dd>
      </div>
    </dl>
  );
}
