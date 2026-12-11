// Reading aloud with a speech server of your own, one with OpenAI's API such
// as Kokoro-FastAPI: its voices from GET /v1/audio/voices, and each sentence
// from POST /v1/audio/speech, played in turn through an AudioContext.

import { settings, usingServer } from './settings.js';

// How long the server may take over a sentence, or its voices, before it's
// taken as failed, and how long the browser may take to let audio play.
export const REQUEST_TIMEOUT_MS = 12000;
const RESUME_TIMEOUT_MS = 1000;

// The server's API key, kept for this tab only, out of localStorage, as
// Canvas keeps its Voice input key.
const KEY_STORAGE = 'openhands-voice:speech-server-key';
export function serverKey() {
  try {
    return window.sessionStorage.getItem(KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}
export function setServerKey(key) {
  try {
    if (key) window.sessionStorage.setItem(KEY_STORAGE, key);
    else window.sessionStorage.removeItem(KEY_STORAGE);
  } catch {
    // Then it's not kept.
  }
}

export { usingServer };

// Whether an address is a web one, as a key's only sent to those: one
// without http:// or https:// would be asked of Canvas's own page instead.
export function isWebAddress(address) {
  try {
    return ['http:', 'https:'].includes(new URL(address).protocol);
  } catch {
    return false;
  }
}

// The server's address for a path, e.g. http://localhost:8880 or
// http://localhost:8880/v1 for /v1/audio/speech.
const endpoint = (path) =>
  `${settings.speechServer.trim().replace(/\/+$/, '').replace(/\/v1$/, '')}/v1/audio/${path}`;

// Asks the server, then reads its answer with parse, giving up once it takes
// too long or signal aborts. An error says the status the server answered.
async function request(path, { parse, signal, ...init }) {
  const address = settings.speechServer.trim();
  if (!isWebAddress(address)) throw new Error(`${address} isn't an http:// or https:// address`);
  const key = serverKey();
  const headers = { ...init.headers, ...(key ? { Authorization: `Bearer ${key}` } : {}) };
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, REQUEST_TIMEOUT_MS);
  signal?.addEventListener('abort', abort);
  try {
    let response;
    try {
      response = await window.fetch(endpoint(path), { ...init, headers, signal: controller.signal });
    } catch {
      throw new Error(`Couldn't reach ${address}`);
    }
    if (!response.ok) {
      throw Object.assign(new Error(`The speech server answered ${response.status}`), {
        status: response.status,
      });
    }
    return await parse(response);
  } catch (error) {
    if (controller.signal.aborted && !signal?.aborted) {
      throw new Error(`${address} took too long to answer`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

// The server's voices, by name, for the address they're from, and why it
// last failed, if it did, which the settings page says, and whoever watches
// hears of.
let voices = [];
let voicesFor = null;
let loading = null;
let problem = null;
let onChange = () => {};

export const serverVoices = () => (voicesFor === settings.speechServer ? voices : []);
export const serverProblem = () => (usingServer() ? problem : null);
export function watchServer(callback) {
  onChange = callback;
  return () => {
    onChange = () => {};
  };
}

function setProblem(next) {
  if (next === problem) return;
  problem = next;
  onChange();
}
const failed = (error) =>
  setProblem(`${error.message}, so your browser's voices read aloud instead.`);

// Kokoro-FastAPI lists {"voices": ["af_heart", …]}; others list voices as
// objects, or by themselves.
const voiceNames = (body) =>
  (Array.isArray(body) ? body : (body?.voices ?? body?.data ?? []))
    .map((voice) => (typeof voice === 'string' ? voice : (voice?.id ?? voice?.voice_id ?? voice?.name)))
    .filter((name) => typeof name === 'string' && name);

// Asks the server for its voices, once per address, or again with force,
// e.g. as the settings page opens. A failure isn't kept, so it's asked again
// next time, and the voices it last listed stay; one without the list, which
// answers 404, has none. One that can't be reached, or turns the key down,
// means the browser's voices read instead, and resolves with why. Only the
// latest ask counts, e.g. over one before a new key.
export function loadServerVoices({ force = false } = {}) {
  if (!usingServer()) return Promise.resolve();
  const address = settings.speechServer;
  if (!force && (voicesFor === address || loading?.address === address)) return loading?.promise ?? Promise.resolve();
  const latest = () => loading?.promise === promise;
  const promise = request('voices', { parse: (response) => response.json() })
    .then(
      (body) => {
        if (!latest()) return;
        voices = voiceNames(body);
        voicesFor = address;
        setProblem(null);
      },
      (error) => {
        if (!latest()) return;
        if (error.status === 404) {
          voices = [];
          voicesFor = address;
          setProblem(null);
        } else if (!error.status || error.status === 401 || error.status === 403) {
          failed(error);
          return error;
        }
      },
    )
    .finally(() => {
      if (loading?.promise === promise) loading = null;
    });
  loading = { address, promise };
  return promise;
}

// The voice to read with: the one named, or picked, or the server's first.
// OpenAI's own voice names are understood by Kokoro-FastAPI too.
const voiceFor = (name) => name || settings.serverVoice || serverVoices()[0] || 'alloy';

// The AudioContext replies play through, made, or woken, as you click, as
// browsers only let a page play sound after one.
let context = null;
export function wakeServerAudio() {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  if (!Context) return null;
  context ??= new Context();
  context.resume?.();
  return context;
}
export function closeServerAudio() {
  Promise.resolve(context?.close?.()).catch(() => {});
  context = null;
}

// Plays the sentences in the voice, speed and volume given, fetching each
// one while the one before plays. onDone runs once the last has played;
// onFailed with the sentences not yet played, if the server fails first.
// Returns what stops it.
export function playOnServer(sentences, { name, rate, volume, onDone, onFailed }) {
  const audio = wakeServerAudio();
  let stopped = false;
  let source = null;
  if (!audio) {
    onFailed(sentences);
    return () => {};
  }
  // Aborts what's still being fetched once it's stopped.
  const controller = new AbortController();
  // Automatic reads with the server's first voice, so its list is asked for
  // again if it failed.
  const listed = name || settings.serverVoice ? Promise.resolve() : loadServerVoices();
  const fetched = new Map();
  const fetchSentence = (index) => {
    if (!fetched.has(index)) {
      const body = {
        model: 'tts-1',
        input: sentences[index],
        voice: voiceFor(name),
        speed: rate,
        response_format: 'mp3',
      };
      fetched.set(
        index,
        request('speech', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
          parse: (response) => response.arrayBuffer(),
        }).then((data) => audio.decodeAudioData(data)),
      );
      // Unplayed ones don't fail on their own.
      fetched.get(index).catch(() => {});
    }
    return fetched.get(index);
  };
  const play = async (index) => {
    if (index >= sentences.length) {
      onDone();
      return;
    }
    let buffer;
    try {
      buffer = await fetchSentence(index);
      // A context the browser won't let play would never end a sentence.
      if (!stopped && audio.state !== 'running') {
        await Promise.race([
          Promise.resolve(audio.resume?.()).catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, RESUME_TIMEOUT_MS)),
        ]);
        if (audio.state !== 'running') throw new Error("Your browser didn't let the speech server play");
      }
    } catch (error) {
      if (stopped) return;
      failed(error);
      onFailed(sentences.slice(index));
      return;
    }
    if (stopped) return;
    setProblem(null);
    if (index + 1 < sentences.length) fetchSentence(index + 1);
    source = audio.createBufferSource();
    source.buffer = buffer;
    const gain = audio.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(audio.destination);
    source.onended = () => {
      if (!stopped) play(index + 1);
    };
    source.start();
  };
  // A server whose voices couldn't be had won't read either, so the browser
  // reads at once, rather than after it's asked for the first sentence too.
  listed.then((error) => {
    if (stopped) return;
    if (error) onFailed(sentences);
    else play(0);
  });
  return () => {
    stopped = true;
    controller.abort();
    try {
      source?.stop();
    } catch {
      // It had ended.
    }
  };
}
