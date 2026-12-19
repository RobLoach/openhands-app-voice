import { JSDOM } from 'jsdom';

// Conversations.
export const A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
export const B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

let loads = 0;

// Lets pending promises, observer callbacks and jsdom's own events run,
// without moving the mocked clock.
export async function flush() {
  for (let turn = 0; turn < 5; turn++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

// A Canvas-like page in jsdom, installed as the globals extension.js uses,
// with controls for the browser state jsdom can't produce on its own, and a
// mocked clock. It's torn down after the test `t`: the app is disabled before
// the window closes, as closing it empties the page under the app's
// observers.
export function setupPage(
  t,
  { url = 'https://canvas.test/apps', head = '', body = '', settings } = {},
) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const dom = new JSDOM(
    `<!doctype html><html><head>${head}</head><body>${body}</body></html>`,
    { url },
  );
  const { window } = dom;
  const page = {
    window,
    document: window.document,
    hidden: false,
    // What the app read aloud, still reading or done, and the mic's level
    // and open streams, for Voice chat and Stop the mic when I pause.
    utterances: [],
    // The utterances themselves, with their voice and rate, and the
    // browser's voices.
    spoken: [],
    voices: [],
    micLevel: 0,
    micStreams: 0,
    micAnswer: true,
    // The listening chime's tones, by frequency and volume.
    tones: [],
    // Screen wake locks held.
    wakeLocks: 0,
    // A speech server with OpenAI's API, its voices as it lists them, the
    // requests it's had, whether it's down, the sentences it fails, whether
    // it holds answers until release() or for good, and the sentences it's
    // read and played, with what they were asked for in and at what volume.
    // audioBlocked is a browser that won't let its audio play.
    server: {
      voices: { voices: ['af_heart', 'bf_emma'] },
      requests: [],
      down: false,
      status: 200,
      failing: [],
      hold: false,
      held: [],
      // How long each part of its audio takes to arrive, once it starts
      // answering, and how many bytes each part is, if it's in parts.
      bodyDelay: 0,
      chunkBytes: 0,
      release() {
        for (const answer of page.server.held.splice(0)) answer();
      },
    },
    played: [],
    starts: [],
    queued: [],
    playing: null,
    // What's connected to the speakers.
    outputs: new Set(),
    audioBlocked: false,
  };

  window.fetch = async (url, init = {}) => {
    const { signal } = init;
    page.server.requests.push({ url, method: init.method ?? 'GET', headers: init.headers ?? {}, signal, body: init.body });
    const number = page.server.requests.length;
    if (page.server.hold) {
      await new Promise((resolve, reject) => {
        page.server.held.push(resolve);
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    }
    if (page.server.down) throw new TypeError('Failed to fetch');
    const failing = init.body && page.server.failing.includes(JSON.parse(init.body).input);
    const status = failing ? 500 : page.server.status;
    return {
      ok: status < 400,
      status,
      json: async () => page.server.voices,
      // A second of pcm, each sample the request's number, which tells what
      // it was asked for once it plays.
      body: {
        getReader() {
          const audio = new Uint8Array(48000);
          new DataView(audio.buffer).setInt16(0, number, true);
          for (let i = 2; i < audio.length; i += 2) audio.copyWithin(i, 0, 2);
          const size = page.server.chunkBytes || audio.length;
          let at = 0;
          return {
            async read() {
              if (page.server.bodyDelay && at < audio.length) {
                await new Promise((resolve, reject) => {
                  setTimeout(resolve, page.server.bodyDelay);
                  signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
                });
              }
              if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
              if (at >= audio.length) return { done: true };
              const value = audio.slice(at, at + size);
              at += size;
              return { done: false, value };
            },
          };
        },
      },
    };
  };

  Object.defineProperty(window.document, 'hidden', { get: () => page.hidden });
  Object.defineProperty(window, 'isSecureContext', { value: true });

  // jsdom has no Web Audio: Stop the mic when I pause hears the mic at page.micLevel, and
  // the chime's tones are recorded in page.tones.
  window.AudioContext = class {
    currentTime = 0;
    destination = {};
    get state() {
      return page.audioBlocked ? 'suspended' : 'running';
    }
    resume() {
      return Promise.resolve();
    }
    close() {
      return Promise.resolve();
    }
    createGain() {
      const gain = { value: 0, setValueAtTime: (value) => (gain.value = value) };
      gain.exponentialRampToValueAtTime = () => {};
      const node = {
        gain,
        connect: (output) => {
          if (output === this.destination) page.outputs.add(node);
          return output;
        },
        disconnect: () => page.outputs.delete(node),
      };
      return node;
    }
    createOscillator() {
      const oscillator = {
        frequency: {},
        connect(gainNode) {
          oscillator.gainNode = gainNode;
          return gainNode;
        },
        start: () =>
          page.tones.push([oscillator.frequency.value, oscillator.gainNode.gain.value]),
        stop() {},
      };
      return oscillator;
    }
    createAnalyser() {
      return {
        fftSize: 0,
        getFloatTimeDomainData(samples) {
          samples.fill(page.micLevel);
        },
      };
    }
    createMediaStreamSource() {
      return { connect: (node) => node };
    }
    // The speech server's audio, as the fake server's answers make it.
    createBuffer(channels, length, sampleRate) {
      const data = new Float32Array(length);
      return { duration: length / sampleRate, getChannelData: () => data };
    }
    // Sources queued play in turn, the first of them playing.
    createBufferSource() {
      const source = {
        buffer: null,
        onended: null,
        connect(gainNode) {
          source.gainNode = gainNode;
          return gainNode;
        },
        start(when) {
          // What it was asked for, by the request's number in its samples.
          const number = Math.round(source.buffer.getChannelData(0)[0] * 32768);
          const asked = JSON.parse(page.server.requests[number - 1].body);
          page.played.push({ ...asked, volume: source.gainNode.gain.value });
          page.starts.push(when);
          page.queued.push(source);
          page.playing = page.queued[0];
        },
        // Browsers say it ended later, not as it's stopped.
        stop() {
          page.queued = page.queued.filter((each) => each !== source);
          page.playing = page.queued[0] ?? null;
          setImmediate(() => source.onended?.());
        },
      };
      return source;
    }
  };

  // Records what's read aloud; finishSpeaking() reads out what's queued.
  window.SpeechSynthesisUtterance = class {
    constructor(text) {
      this.text = text;
    }
  };
  window.speechSynthesis = {
    queue: [],
    get speaking() {
      return this.queue.length > 0;
    },
    pending: false,
    getVoices: () => page.voices,
    onvoiceschanged: null,
    addEventListener: (type, listener) => window.addEventListener(`speech-${type}`, listener),
    removeEventListener: (type, listener) =>
      window.removeEventListener(`speech-${type}`, listener),
    speak(utterance) {
      page.utterances.push(utterance.text);
      page.spoken.push(utterance);
      this.queue.push(utterance);
    },
    cancel() {
      const queue = this.queue;
      this.queue = [];
      for (const utterance of queue) utterance.onerror?.({ error: 'canceled' });
    },
  };

  Object.defineProperty(window.navigator, 'wakeLock', {
    value: {
      async request() {
        page.wakeLocks += 1;
        let held = true;
        return {
          async release() {
            if (held) page.wakeLocks -= 1;
            held = false;
          },
        };
      },
    },
  });

  Object.defineProperty(window.navigator, 'mediaDevices', {
    value: {
      async getUserMedia() {
        if (!page.micAnswer) throw new Error('NotAllowedError');
        page.micStreams += 1;
        let live = true;
        return {
          getTracks: () => [
            {
              stop() {
                if (live) page.micStreams -= 1;
                live = false;
              },
            },
          ],
        };
      },
    },
  });

  Object.assign(globalThis, {
    window,
    document: window.document,
    localStorage: window.localStorage,
    MutationObserver: window.MutationObserver,
    Node: window.Node,
  });
  Object.defineProperty(globalThis, 'location', {
    get: () => window.location,
    configurable: true,
  });

  Object.assign(page, {
    settings(values) {
      window.localStorage.setItem('openhands-voice:settings', JSON.stringify(values));
    },
    // Settings changed in another tab, which applies them here too.
    async changeSettings(values) {
      page.settings(values);
      window.dispatchEvent(
        new window.StorageEvent('storage', { key: 'openhands-voice:settings' }),
      );
      await flush();
    },
    navigate(path) {
      window.history.pushState({}, '', path);
    },
    // Any DOM change, like Canvas rendering a chat event.
    mutate() {
      window.document.body.append(window.document.createElement('div'));
    },
    // Time passes.
    async wait(ms) {
      t.mock.timers.tick(ms);
      await flush();
    },
    // The browser finds its voices.
    async setVoices(voices) {
      page.voices = voices;
      window.speechSynthesis.onvoiceschanged?.();
      window.dispatchEvent(new window.Event('speech-voiceschanged'));
      await flush();
    },
    // The speech server's sentence playing ends.
    async finishPlaying() {
      const source = page.queued.shift();
      page.playing = page.queued[0] ?? null;
      source?.onended?.();
      await flush();
    },
    async finishSpeaking() {
      const queue = window.speechSynthesis.queue;
      window.speechSynthesis.queue = [];
      for (const utterance of queue) utterance.onend?.();
      await flush();
    },
    dispose: () => {},
  });
  if (settings) page.settings(settings);
  t.after(() => {
    page.dispose();
    window.close();
  });
  return page;
}

// A host as Canvas passes to activate(), backed by fake conversations.
export function fakeHost({
  statuses = {},
  // Each conversation's last message from you and its latest event, by id.
  turns = {},
  finalResponse = '',
  // Each conversation's tags, by id.
  tags = {},
  // Each conversation's events, oldest first, by id.
  events = {},
} = {}) {
  const host = {
    apiVersion: '1',
    extension: { name: 'openhands-app-voice', version: '0.0.0', resolvedRef: null },
    backend: { id: 'test', kind: 'local', orgId: null },
    statuses,
    turns,
    finalResponse,
    tags,
    events,
    // Whether searching a conversation's events fails.
    eventsFail: false,
    requests: [],
    // Conversations deleted, and whether deleting fails.
    deleted: [],
    deleteFails: false,
    // What was posted, as [path, body], and whether posting fails.
    posted: [],
    postFails: false,
    // What was patched, as [path, body], and whether patching fails.
    patched: [],
    patchFails: false,
    navigations: [],
    // Each registered page's mount, by id.
    pages: new Map(),
    registerPage(id, mount) {
      host.pages.set(id, mount);
      return () => host.pages.delete(id);
    },
    navigate: (path) => host.navigations.push(path),
    agentServer: {
      async request({ path, method = 'GET', body }) {
        host.requests.push(method === 'GET' ? path : `${method} ${path}`);
        const url = new URL(path, 'https://agent.test');
        // POST, e.g. /api/conversations/{id}/events/respond_to_confirmation.
        if (method === 'POST') {
          if (host.postFails) throw new Error('Conflict');
          host.posted.push([url.pathname, body]);
          return { success: true };
        }
        // DELETE /api/conversations/{id}.
        if (method === 'DELETE') {
          if (host.deleteFails) throw new Error('Not found');
          host.deleted.push(url.pathname.split('/').pop());
          return { success: true };
        }
        // PATCH /api/conversations/{id}, e.g. its tags.
        if (method === 'PATCH') {
          if (host.patchFails) throw new Error('Not found');
          host.patched.push([url.pathname, body]);
          return { success: true };
        }
        if (url.pathname.endsWith('/agent_final_response')) {
          return { response: host.finalResponse };
        }
        // GET /api/conversations/{id}/events/search, a page of its events.
        const [, eventsOf] = url.pathname.match(/^\/api\/conversations\/([^/]+)\/events\/search$/) ?? [];
        if (eventsOf) {
          if (host.eventsFail) throw new Error('Not found');
          const items = [...(host.events[eventsOf] ?? [])];
          if (url.searchParams.get('sort_order') === 'TIMESTAMP_DESC') items.reverse();
          const limit = Number(url.searchParams.get('limit') ?? 100);
          return { items: items.slice(0, limit), next_page_id: null };
        }
        // GET /api/conversations/{id}, with its tags.
        const [, id] = url.pathname.match(/^\/api\/conversations\/([^/]+)$/) ?? [];
        if (id) return { id, tags: host.tags[id] ?? {} };
        // GET /api/conversations?ids=…, as the Agent Server's batch endpoint.
        return url.searchParams.getAll('ids').map((id) => ({
          execution_status: host.statuses[id] ?? 'idle',
          last_user_message_id: host.turns[id]?.user ?? null,
          leaf_event_id: host.turns[id]?.leaf ?? null,
        }));
      },
    },
  };
  return host;
}

// A fresh copy of extension.js per test, as Canvas imports one per
// activation, so the voices Readium finds don't carry over. Returns the
// app's disposer, which is safe to call before the teardown.
export async function activateExtension(page, host) {
  loads += 1;
  const { activate } = await import(`../extension.js?load=${loads}`);
  const dispose = activate(host);
  let disposed = false;
  page.dispose = () => {
    if (!disposed) dispose();
    disposed = true;
  };
  await flush();
  return page.dispose;
}

// The app running on a Canvas page at `path`, with a host backed by fake
// conversations. before(page) sets the page up first, e.g. its storage.
export async function start(
  t,
  { path = '/apps', statuses, turns, finalResponse, tags, events, before, ...pageOptions } = {},
) {
  const page = setupPage(t, { url: `https://canvas.test${path}`, ...pageOptions });
  const host = fakeHost({ statuses, turns, finalResponse, tags, events });
  before?.(page);
  await activateExtension(page, host);
  return { page, host };
}

// One of the app's pages, mounted in a container on the page as Canvas does.
export async function mountPage(page, host, id, path = '') {
  const container = page.document.createElement('div');
  page.document.body.append(container);
  const unmount = host.pages.get(id)({ container, path, navigate: host.navigate });
  await flush();
  return { container, unmount };
}

// The app with its settings page open. Returns the app's disposer.
export async function openSettings(page, host = fakeHost()) {
  const dispose = await activateExtension(page, host);
  await mountPage(page, host, 'settings');
  return dispose;
}
