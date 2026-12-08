import { QueryClientProvider } from '@tanstack/react-query';
import { BoardView } from './BoardView';
import { Ribbon } from './Ribbon';
import { createQueryClient } from './query-client';

const client = createQueryClient();

export function App() {
  return (
    <QueryClientProvider client={client}>
      <Ribbon />
      <BoardView />
    </QueryClientProvider>
  );
}
