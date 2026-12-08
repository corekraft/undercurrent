export function fakeEventSource() {
  const sources = [];

  class FakeEventSource {
    constructor(url) {
      this.url = url;
      this.closed = false;
      this.listeners = {};
      this.lastEventId = '';
      sources.push(this);
    }

    addEventListener(type, listener) {
      (this.listeners[type] ??= []).push(listener);
    }

    close() {
      this.closed = true;
    }

    dispatch(type, { data, id }) {
      if (id !== undefined) this.lastEventId = id;
      const event = { data, lastEventId: this.lastEventId };
      return Promise.all((this.listeners[type] ?? []).map((listener) => listener(event)));
    }
  }

  return { EventSourceFn: FakeEventSource, sources };
}
