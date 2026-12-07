export function fakeEventSource() {
  const sources = [];

  class FakeEventSource {
    constructor(url) {
      this.url = url;
      this.closed = false;
      this.listeners = {};
      sources.push(this);
    }

    addEventListener(type, listener) {
      (this.listeners[type] ??= []).push(listener);
    }

    close() {
      this.closed = true;
    }

    dispatch(type, message) {
      return Promise.all((this.listeners[type] ?? []).map((listener) => listener(message)));
    }
  }

  return { EventSourceFn: FakeEventSource, sources };
}
