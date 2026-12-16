import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { BoardView } from './BoardView';
import { CardList } from './CardList';
import { readCockpitSnapshot, readOnFlags, type CockpitReading } from './api';
import { COCKPIT_SCREEN_FLAG, FLAGS_KEY } from './flags';
import { Ribbon } from './Ribbon';
import { createQueryClient } from './query-client';

const COCKPIT_KEY = ['cockpit-snapshot'] as const;

function useCockpit() {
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
  return { cockpitOn, reading };
}

function Refusal({ reading }: { readonly reading: CockpitReading | null | undefined }) {
  if (reading?.kind !== 'refused') return null;
  return <p role="alert">The cockpit snapshot was refused: {reading.message}</p>;
}

function Page() {
  const { cockpitOn, reading } = useCockpit();
  if (cockpitOn && reading?.kind === 'shown') {
    return <CardList snapshot={reading.snapshot} source={reading.source} now={new Date()} />;
  }
  return (
    <>
      <Ribbon />
      {cockpitOn ? <Refusal reading={reading} /> : null}
      <BoardView />
    </>
  );
}

export function App() {
  const [client] = useState(createQueryClient);
  return (
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>
  );
}
