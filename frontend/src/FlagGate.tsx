import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { fetchFlags, FLAGS_KEY, flagIsOn } from './flags';

interface FlagGateProps {
  flag: string;
  children: ReactNode;
}

// Shows its children only while the named app flag reads on. A flag that is
// still loading, or whose state cannot be read, reads off, so nothing unfinished shows.
export function FlagGate({ flag, children }: FlagGateProps) {
  const { data } = useQuery({
    queryKey: FLAGS_KEY,
    queryFn: () => fetchFlags(fetch),
  });
  return data !== undefined && flagIsOn(data, flag) ? children : null;
}
