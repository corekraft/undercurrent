import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { BoardView } from './BoardView';
import { CardList } from './CardList';
import { readCockpitSnapshot, readOnFlags } from './api';
import { COCKPIT_SCREEN_FLAG, FLAGS_KEY } from './flags';
import { Ribbon } from './Ribbon';
import { createQueryClient } from './query-client';

const client = createQueryClient();
const COCKPIT_KEY = ['cockpit-snapshot'] as const;

function Cockpit() {
  const { data: onFlags = [] } = useQuery({
    queryKey: FLAGS_KEY,
    queryFn: () => readOnFlags(globalThis.fetch),
  });
  const cockpitOn = onFlags.includes(COCKPIT_SCREEN_FLAG);
  const { data: reading } = useQuery({
    queryKey: COCKPIT_KEY,
    queryFn: () => readCockpitSnapshot(globalThis.fetch),
    enabled: cockpitOn,
  });
  if (!cockpitOn || reading === undefined || reading === null) return null;
  if (reading.kind === 'refused') {
    return <p role="alert">The cockpit snapshot was refused: {reading.message}</p>;
  }
  return <CardList snapshot={reading.snapshot} source={reading.source} now={new Date()} />;
}

export function App() {
  return (
    <QueryClientProvider client={client}>
      <Ribbon />
      <Cockpit />
      <BoardView />
    </QueryClientProvider>
  );
}
