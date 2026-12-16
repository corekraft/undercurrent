import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { BoardView } from './BoardView';
import { CardList } from './CardList';
import { ALL_WELL } from './fixture-snapshots';
import { readOnFlags } from './api';
import { COCKPIT_SCREEN_FLAG, FLAGS_KEY } from './flags';
import { Ribbon } from './Ribbon';
import { createQueryClient } from './query-client';

const client = createQueryClient();

function Cockpit() {
  const { data: onFlags = [] } = useQuery({
    queryKey: FLAGS_KEY,
    queryFn: () => readOnFlags(globalThis.fetch),
  });
  if (!onFlags.includes(COCKPIT_SCREEN_FLAG)) return null;
  return <CardList snapshot={ALL_WELL} now={new Date()} />;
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
