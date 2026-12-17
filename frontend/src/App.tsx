import { QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { BoardView } from './BoardView';
import { CardList } from './CardList';
import { readActivation, readAvailability, readCockpitSnapshot, readOnFlags, type CockpitReading } from './api';
import { COCKPIT_SCREEN_FLAG, FLAGS_KEY } from './flags';
import { Ribbon } from './Ribbon';
import { createQueryClient } from './query-client';
import { HEARTBEAT_FLAG } from './heartbeat';
import { useHeartbeat } from './use-heartbeat';

const COCKPIT_KEY = ['cockpit-snapshot'] as const;
const AVAILABILITY_KEY = ['cockpit-availability'] as const;
const ACTIVATION_KEY = ['cockpit-activation'] as const;
const AVAILABILITY_FLAG = 'undercurrent.cockpit-availability';
const ACTIVATION_FLAG = 'undercurrent.cockpit-activation-source';
const AVAILABILITY_EVERY_MS = 30_000;
const COCKPIT_EVERY_MS = 60_000;
const PENDING_AVAILABILITY = { kind: 'pending' } as const;

const currentFetch = (): typeof fetch => globalThis.fetch;

function useCockpit() {
  const client = useQueryClient();
  const { data: onFlags = [] } = useQuery({
    queryKey: FLAGS_KEY,
    queryFn: () => readOnFlags(globalThis.fetch),
  });
  const cockpitOn = onFlags.includes(COCKPIT_SCREEN_FLAG);
  const availabilityOn = onFlags.includes(AVAILABILITY_FLAG);
  const heartbeat = useHeartbeat(cockpitOn && availabilityOn && onFlags.includes(HEARTBEAT_FLAG), currentFetch);
  const { data: reading } = useQuery({
    queryKey: COCKPIT_KEY,
    queryFn: async () => {
      const next = await readCockpitSnapshot(globalThis.fetch);
      if (next.kind === 'refused' && client.getQueryData<CockpitReading>(COCKPIT_KEY)?.kind === 'shown') throw new Error(next.message);
      return next;
    },
    enabled: cockpitOn,
    refetchInterval: COCKPIT_EVERY_MS,
  });
  const { data: availability } = useQuery({
    queryKey: AVAILABILITY_KEY,
    queryFn: () => readAvailability(globalThis.fetch),
    enabled: availabilityOn,
    refetchInterval: AVAILABILITY_EVERY_MS,
  });
  const activationOn = onFlags.includes(ACTIVATION_FLAG);
  const { data: activation } = useQuery({
    queryKey: ACTIVATION_KEY,
    queryFn: () => readActivation(globalThis.fetch),
    enabled: cockpitOn && activationOn,
    refetchInterval: COCKPIT_EVERY_MS,
  });
  return {
    cockpitOn,
    reading,
    heartbeat,
    availability: availabilityOn ? (availability ?? PENDING_AVAILABILITY) : null,
    activation: cockpitOn && activationOn ? (activation ?? []) : null,
  };
}

function Refusal({ reading }: { readonly reading: CockpitReading | undefined }) {
  if (reading?.kind !== 'refused') return null;
  return <p role="alert">The cockpit snapshot was refused: {reading.message}</p>;
}

function Page() {
  const { cockpitOn, reading, availability, heartbeat, activation } = useCockpit();
  if (cockpitOn && reading?.kind === 'shown') {
    return (
      <CardList
        snapshot={reading.snapshot}
        source={reading.source}
        now={new Date()}
        availability={availability}
        heartbeat={heartbeat}
        activation={activation}
      />
    );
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
