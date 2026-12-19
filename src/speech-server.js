// Reading aloud with a speech server of your own, one with OpenAI's API such
// as Kokoro-FastAPI: its voices from GET /v1/audio/voices, and each sentence
// from POST /v1/audio/speech, played in turn through an AudioContext.

import { MAX_SENTENCE } from './sentences.js';
import { settings, usingServer } from './settings.js';

// How long the server may take to start answering, for a sentence or its
// voices, before it's taken as failed, then how long the rest may take, as
// Kokoro-FastAPI starts answering at once, and sends the audio as it's made,
// which takes longer on a slow computer. And how long the browser may take to
// let audio play.
export const REQUEST_TIMEOUT_MS = 12000;
const ANSWER_TIMEOUT_MS = 60000;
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

// Why the server says it failed, as FastAPI's detail, which Kokoro-FastAPI
// gives as an object, or OpenAI's error, without its last full stop.
async function reasonFrom(response) {
  try {
    const body = await response.json();
    const detail = body?.detail ?? body?.error;
    const reason = typeof detail === 'string' ? detail : Array.isArray(detail) ? detail[0]?.msg : detail?.message;
    return typeof reason === 'string' ? reason.trim().replace(/[.\s]+$/, '').slice(0, 200) : '';
  } catch {
    return '';
  }
}

// Asks the server, then reads its answer with parse, giving up once it takes
// too long or signal aborts. An error says the status the server answered,
// and why, if it says. The browser doesn't say whether a server it couldn't
// reach is down or doesn't allow Canvas's address, which CORS headers do.
async function request(path, { parse, signal, ...init }) {
  const address = settings.speechServer.trim();
  if (!isWebAddress(address)) throw new Error(`${address} isn't an http:// or https:// address`);
  const key = serverKey();
  const headers = { ...init.headers, ...(key ? { Authorization: `Bearer ${key}` } : {}) };
  const controller = new AbortController();
  const abort = () => controller.abort();
  let timer = setTimeout(abort, REQUEST_TIMEOUT_MS);
  signal?.addEventListener('abort', abort);
  try {
    let response;
    try {
      response = await window.fetch(endpoint(path), { ...init, headers, signal: controller.signal });
    } catch {
      throw new Error(`Couldn't reach ${address}, or it doesn't allow this site`);
    }
    clearTimeout(timer);
    timer = setTimeout(abort, ANSWER_TIMEOUT_MS);
    if (!response.ok) {
      const reason = await reasonFrom(response);
      throw Object.assign(new Error(`The speech server answered ${response.status}${reason ? `: ${reason}` : ''}`), {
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

// The voice to read with: the one named, or picked, unless the server lists
// its voices without it, e.g. one picked for another server, or else the
// server's first. OpenAI's own voice names are understood by Kokoro-FastAPI
// too.
export const pickedServerVoice = () => {
  const listed = serverVoices();
  const picked = settings.serverVoice;
  return picked && (!listed.length || listed.includes(picked)) ? picked : '';
};
const voiceFor = (name) => name || pickedServerVoice() || serverVoices()[0] || 'alloy';

// The model to read with, or OpenAI's, which Kokoro-FastAPI understands too.
const modelFor = () => settings.serverModel.trim() || 'tts-1';

// The AudioContext replies play through, made, or woken, as you click, as
// browsers only let a page play sound after one.
let context = null;
export function wakeServerAudio() {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  if (!Context) return null;
  context ??= new Context();
  // Without a click, a browser may turn it down, as Safari does.
  Promise.resolve(context.resume?.()).catch(() => {});
  return context;
}
export function closeServerAudio() {
  Promise.resolve(context?.close?.()).catch(() => {});
  context = null;
  kept.clear();
}

// How many sentences may be asked for ahead of the one being heard, so the
// server isn't left idle while a short one plays before a long one, yet
// isn't asked for much that's never heard once reading stops.
const AHEAD = 2;

// Pieces shorter than this are read along with the next, e.g. a table's
// cells, as each one the server reads takes a request of its own and pauses
// either side, though not past what a sentence may be. A long first one is
// split at its first comma or semicolon past that, so reading starts sooner,
// as the server reads a short piece sooner.
const SHORT_PIECE = 40;
function splitFirst(sentence) {
  const pause = sentence.slice(SHORT_PIECE).search(/[,;] /);
  if (sentence.length < 2 * SHORT_PIECE || pause < 0) return [sentence];
  const end = SHORT_PIECE + pause + 1;
  return [sentence.slice(0, end), sentence.slice(end).trim()];
}
function joinShort(sentences) {
  const pieces = splitFirst(sentences[0] ?? '');
  for (const sentence of sentences.slice(1)) {
    const last = pieces.at(-1);
    if (pieces.length > 1 && last.length < SHORT_PIECE && last.length + sentence.length < MAX_SENTENCE) {
      pieces[pieces.length - 1] = `${last}${/[.!?:;,]$/.test(last) ? '' : '.'} ${sentence}`;
    } else {
      pieces.push(sentence);
    }
  }
  return pieces;
}

// The audio as it comes, as OpenAI's pcm: 16-bit samples at 24kHz, in one
// channel, which Kokoro-FastAPI sends as it reads, without its audio being
// made into, then back from, MP3. Each part's at least a quarter of a second,
// or what's left, so there aren't many tiny ones.
const SAMPLE_RATE = 24000;
const MIN_PART_BYTES = SAMPLE_RATE / 2;
function toBuffer(audio, bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const buffer = audio.createBuffer(1, bytes.byteLength / 2, SAMPLE_RATE);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < channel.length; i++) channel[i] = view.getInt16(i * 2, true) / 32768;
  return buffer;
}
async function streamAudio(response, audio, onAudio) {
  const reader = response.body.getReader();
  let held = new Uint8Array(0);
  for (;;) {
    const { done, value } = await reader.read();
    if (value?.length) {
      const joined = new Uint8Array(held.length + value.length);
      joined.set(held);
      joined.set(value, held.length);
      held = joined;
    }
    // A sample may be split between what comes.
    const whole = held.length - (held.length % 2);
    if (whole && (done || whole >= MIN_PART_BYTES)) {
      await onAudio(toBuffer(audio, held.subarray(0, whole)));
      held = held.slice(whole);
    }
    if (done) return;
  }
}

// The audio of pieces read lately, by server, model, voice, speed and text,
// up to a minute of it, so reading one again, such as a message or a voice's
// sample, starts at once. The latest are kept.
const KEPT_SECONDS = 60;
const kept = new Map();
const keptKey = (input, voice, rate) => JSON.stringify([settings.speechServer, modelFor(), voice, rate, input]);
function keep(key, parts) {
  kept.delete(key);
  kept.set(key, parts);
  let seconds = 0;
  for (const [each, buffers] of [...kept].reverse()) {
    seconds += buffers.reduce((sum, buffer) => sum + buffer.duration, 0);
    if (seconds > KEPT_SECONDS) kept.delete(each);
  }
}

// Plays the sentences in the voice, speed and volume given, asking for each
// once the one before is answered, up to AHEAD ahead of the one being heard,
// and queueing its audio as it comes, to start as what's before it ends, by
// the audio's own clock, so a busy page doesn't leave gaps. onDone runs once
// the last has played; onFailed with the sentences not yet played, once
// those queued have, if the server fails first, which may repeat part of
// one. Returns what stops it.
export function playOnServer(sentences, { name, rate, volume, onDone, onFailed }) {
  const audio = wakeServerAudio();
  if (!audio) {
    onFailed(sentences);
    return () => {};
  }
  const pieces = joinShort(sentences);
  let stopped = false;
  // Aborts what's still being fetched once it's stopped.
  const controller = new AbortController();
  const gain = audio.createGain();
  gain.gain.value = volume;
  gain.connect(audio.destination);
  // Let go of once it's read, failed or stopped.
  const release = () => gain.disconnect();
  // The audio queued, how many pieces have played, when the last queued ends,
  // and once it has. Each part is let go of once it's played.
  const sources = new Set();
  let played = 0;
  let endsAt = 0;
  let tail = Promise.resolve();
  let onEnded = () => {};
  const nextEnded = () => new Promise((resolve) => (onEnded = resolve));

  const fetchPiece = (input, voice, onAudio) =>
    request('speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelFor(), input, voice, speed: rate, response_format: 'pcm' }),
      signal: controller.signal,
      parse: (response) => streamAudio(response, audio, onAudio),
    });

  // A context the browser won't let play would never end a sentence.
  const playable = async () => {
    if (audio.state === 'running') return;
    await Promise.race([
      Promise.resolve(audio.resume?.()).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, RESUME_TIMEOUT_MS)),
    ]);
    if (audio.state !== 'running') throw new Error("Your browser didn't let the speech server play");
  };

  const queue = (buffer) => {
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);
    tail = new Promise((resolve) => {
      source.onended = () => {
        sources.delete(source);
        resolve();
      };
    });
    const start = Math.max(endsAt, audio.currentTime);
    endsAt = start + buffer.duration;
    sources.add(source);
    source.start(start);
  };

  const run = async () => {
    for (let index = 0; index < pieces.length; index++) {
      while (!stopped && index > played + AHEAD) await nextEnded();
      if (stopped) return;
      const voice = voiceFor(name);
      const key = keptKey(pieces[index], voice, rate);
      const parts = kept.get(key) ?? [];
      try {
        await playable();
        if (parts.length) {
          for (const buffer of parts) queue(buffer);
        } else {
          await fetchPiece(pieces[index], voice, async (buffer) => {
            await playable();
            if (stopped) return;
            setProblem(null);
            queue(buffer);
            parts.push(buffer);
          });
        }
      } catch (error) {
        if (stopped) return;
        failed(error);
        await tail;
        if (stopped) return;
        release();
        onFailed(pieces.slice(index));
        return;
      }
      if (stopped) return;
      if (parts.length) keep(key, parts);
      tail.then(() => {
        played = index + 1;
        onEnded();
        if (!stopped && played === pieces.length) {
          release();
          onDone();
        }
      });
    }
  };

  // Automatic reads with the server's first voice, so its list is asked for
  // again if it failed. A server whose voices couldn't be had won't read
  // either, so the browser reads at once, rather than after it's asked for
  // the first sentence too.
  const listed = name || settings.serverVoice ? Promise.resolve() : loadServerVoices();
  listed.then((error) => {
    if (stopped) return;
    if (error) {
      release();
      onFailed(sentences);
    } else run();
  });
  return () => {
    stopped = true;
    controller.abort();
    release();
    onEnded();
    for (const source of sources) {
      try {
        source.stop();
      } catch {
        // It had ended.
      }
    }
  };
}
