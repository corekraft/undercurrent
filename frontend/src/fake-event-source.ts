export interface FakeMessage {
  data: string;
  id?: string;
}

type Listener = (event: MessageEvent<string>) => unknown;

export class FakeEventSource {
  closed = false;
  lastEventId = '';
  private readonly listeners = new Map<string, Listener[]>();

  constructor(readonly url: string) {}

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.closed = true;
  }

  dispatch(type: string, { data, id }: FakeMessage): Promise<unknown> {
    if (id !== undefined) this.lastEventId = id;
    const event = new MessageEvent<string>(type, { data, lastEventId: this.lastEventId });
    return Promise.all((this.listeners.get(type) ?? []).map((listener) => listener(event)));
  }
}

export function fakeEventSource() {
  const sources: FakeEventSource[] = [];

  class Recorded extends FakeEventSource {
    constructor(url: string) {
      super(url);
      sources.push(this);
    }
  }

  return { EventSourceFn: Recorded, sources };
}
