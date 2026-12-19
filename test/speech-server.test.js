import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flush, mountPage, openSettings, setupPage, start } from './helpers.js';

const SETTINGS_URL = 'https://canvas.test/extensions/openhands-app-voice/settings';
const SERVER = { readWith: 'server', speechServer: 'http://tts.test:8880/v1' };
const MESSAGE = `
  <article data-testid="agent-message">
    <div class="absolute hidden"></div>
    <div><p>All tests pass.</p></div>
  </article>`;
const ON_DEVICE = [
  { name: 'English (America)', lang: 'en-US', voiceURI: 'en-us', localService: true, default: true },
];

const testid = (page, id) => page.document.querySelector(`[data-testid="${id}"]`);
const choices = (page, key) =>
  [...page.document.querySelectorAll(`[data-testid="voice-${key}-list"] label`)].map((row) =>
    [...row.querySelectorAll('span > span')].map((span) => span.textContent),
  );

async function settingsPage(t, settings, before) {
  const page = setupPage(t, { url: SETTINGS_URL, settings });
  page.voices = ON_DEVICE;
  before?.(page);
  await openSettings(page);
  return page;
}

test("lists the speech server's voices while Speech server is picked, asking with its API key", async (t) => {
  const page = await settingsPage(t, SERVER, (page) => {
    page.window.sessionStorage.setItem('openhands-voice:speech-server-key', 'secret');
  });

  assert.equal(testid(page, 'voice-voice-list'), null);
  assert.deepEqual(choices(page, 'serverVoice'), [
    ['Automatic', "The server's first voice: af_heart"],
    ['af_heart', ''],
    ['bf_emma', ''],
  ]);
  const [request] = page.server.requests;
  assert.equal(request.url, 'http://tts.test:8880/v1/audio/voices');
  assert.equal(request.headers.Authorization, 'Bearer secret');
  assert.equal(testid(page, 'voice-speechServer-key').value, 'secret');
  assert.equal(page.window.localStorage.getItem('openhands-voice:settings').includes('secret'), false);
  assert.equal(testid(page, 'voice-speechServer-status').hidden, true);
});

test("accepts voices listed as objects, or by themselves", async (t) => {
  const page = await settingsPage(t, SERVER, (page) => {
    page.server.voices = [{ id: 'nova', name: 'Nova' }, 'echo'];
  });

  assert.deepEqual(choices(page, 'serverVoice').slice(1), [
    ['nova', ''],
    ['echo', ''],
  ]);
});

test('shows the server fields once Speech server is picked, and saves them', async (t) => {
  const page = await settingsPage(t, {});
  assert.equal(testid(page, 'voice-speechServer'), null);
  const readWith = testid(page, 'voice-readWith-select');
  readWith.value = 'server';
  readWith.dispatchEvent(new page.window.Event('change'));
  await flush();

  const address = testid(page, 'voice-speechServer');
  address.value = 'http://tts.test:8880 ';
  address.dispatchEvent(new page.window.Event('change'));
  await flush();
  const key = testid(page, 'voice-speechServer-key');
  key.value = 'secret';
  key.dispatchEvent(new page.window.Event('change'));
  await flush();

  const stored = JSON.parse(page.window.localStorage.getItem('openhands-voice:settings'));
  assert.equal(stored.readWith, 'server');
  assert.equal(stored.speechServer, 'http://tts.test:8880');
  assert.equal(page.window.sessionStorage.getItem('openhands-voice:speech-server-key'), 'secret');
  assert.equal(page.server.requests.at(-1).url, 'http://tts.test:8880/v1/audio/voices');
  assert.equal(page.server.requests.at(-1).headers.Authorization, 'Bearer secret');
  assert.equal(choices(page, 'serverVoice').length, 3);
});

test('previews a server voice as you pick it', async (t) => {
  const page = await settingsPage(t, SERVER);
  testid(page, 'voice-serverVoice-list').querySelector('input[value="bf_emma"]').click();
  await page.wait(400);

  assert.equal(page.played.length, 1);
  assert.equal(page.played[0].voice, 'bf_emma');
  assert.deepEqual(page.utterances, []);
});

test('Read aloud buttons read through the speech server, at the chosen speed and volume', async (t) => {
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, ...SERVER, readingSpeed: '1.5', volume: '0.25' },
  });
  const button = page.document.querySelector('[data-voice-read-aloud]');
  button.click();
  await flush();

  assert.deepEqual(page.played, [
    { model: 'tts-1', input: 'All tests pass.', voice: 'af_heart', speed: 1.5, response_format: 'pcm', volume: 0.25 },
  ]);
  assert.deepEqual(page.utterances, []);
  assert.equal(button.getAttribute('aria-pressed'), 'true');

  button.click();
  assert.equal(page.playing, null);
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  assert.equal(page.outputs.size, 0);
});

test("falls back to the browser's voices when the server fails, and the settings page says why", async (t) => {
  const { page, host } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, ...SERVER },
    before: (page) => {
      page.voices = ON_DEVICE;
      page.server.status = 500;
    },
  });
  await page.setVoices(ON_DEVICE);
  page.document.querySelector('[data-voice-read-aloud]').click();
  await flush();
  assert.deepEqual(page.played, []);
  assert.deepEqual(page.utterances, ['All tests pass.']);
  assert.equal(page.outputs.size, 0);

  await mountPage(page, host, 'settings');
  const status = testid(page, 'voice-speechServer-status');
  assert.equal(status.hidden, false);
  assert.equal(
    status.textContent,
    "The speech server answered 500, so your browser's voices read aloud instead.",
  );
});

test("says the server can't be reached on the settings page", async (t) => {
  const page = await settingsPage(t, SERVER, (page) => {
    page.server.down = true;
  });

  assert.equal(
    testid(page, 'voice-speechServer-status').textContent,
    "Couldn't reach http://tts.test:8880/v1, or it doesn't allow this site, so your browser's voices read aloud instead.",
  );
  assert.deepEqual(choices(page, 'serverVoice'), [
    ['Automatic', "Your browser's voices, until the server answers"],
  ]);
});

test('says on the settings page when the server turns the API key down', async (t) => {
  const page = await settingsPage(t, SERVER, (page) => {
    page.server.status = 401;
  });

  const status = testid(page, 'voice-speechServer-status');
  assert.equal(status.hidden, false);
  assert.equal(status.textContent, "The speech server answered 401, so your browser's voices read aloud instead.");
});

test("keeps the server's voices when it fails to list them again", async (t) => {
  const { page, host } = await start(t, { path: '/extensions/openhands-app-voice/settings', settings: SERVER });
  const { container, unmount } = await mountPage(page, host, 'settings');
  unmount();
  container.remove();
  page.server.status = 500;
  await mountPage(page, host, 'settings');

  assert.equal(page.server.requests.at(-1).url, 'http://tts.test:8880/v1/audio/voices');
  assert.deepEqual(choices(page, 'serverVoice').slice(1), [
    ['af_heart', ''],
    ['bf_emma', ''],
  ]);
});

const readAloud = (page) => page.document.querySelector('[data-voice-read-aloud]');
const speechRequests = (page) => page.server.requests.filter(({ method }) => method === 'POST');

test("falls back to the browser's voices when the server takes too long", async (t) => {
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, ...SERVER, serverVoice: 'bf_emma' },
    before: (page) => {
      page.voices = ON_DEVICE;
      page.server.hold = true;
    },
  });
  await page.setVoices(ON_DEVICE);
  readAloud(page).click();
  await flush();
  assert.deepEqual(page.utterances, []);

  await page.wait(12000);
  assert.equal(speechRequests(page)[0].signal.aborted, true);
  assert.deepEqual(page.played, []);
  assert.deepEqual(page.utterances, ['All tests pass.']);
  await page.finishSpeaking();
  assert.equal(readAloud(page).getAttribute('aria-pressed'), 'false');
});

test("reads with the browser's voices once the server's voices take too long, without asking it to read", async (t) => {
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, ...SERVER },
    before: (page) => {
      page.voices = ON_DEVICE;
      page.server.hold = true;
    },
  });
  await page.setVoices(ON_DEVICE);
  readAloud(page).click();
  await page.wait(12000);

  assert.deepEqual(speechRequests(page), []);
  assert.deepEqual(page.utterances, ['All tests pass.']);
});

const article = (html) => `
  <article data-testid="agent-message">
    <div class="absolute hidden"></div>
    <div>${html}</div>
  </article>`;

test('asks the server for up to two sentences ahead of the one heard, and stopping stops them all', async (t) => {
  const long = (n) => `This is sentence number ${n}, long enough to be read on its own.`;
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: article([1, 2, 3, 4, 5].map((n) => `<p>${long(n)}</p>`).join('')),
    settings: { readAloud: true, ...SERVER },
  });
  readAloud(page).click();
  await flush();
  assert.deepEqual(page.played.map(({ input }) => input), [long(1), long(2), long(3)]);
  assert.deepEqual(page.starts, [0, 1, 2]);

  await page.finishPlaying();
  assert.equal(speechRequests(page).length, 4);
  assert.equal(page.queued.length, 3);

  readAloud(page).click();
  await flush();
  assert.deepEqual(page.queued, []);
  assert.equal(speechRequests(page).length, 4);
  assert.equal(readAloud(page).getAttribute('aria-pressed'), 'false');
});

test('reads short pieces along with the next, after the first', async (t) => {
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: article('<p>Done.</p><ul><li>Tests pass</li><li>Lint passes</li><li>Build works</li></ul>'),
    settings: { readAloud: true, ...SERVER },
  });
  readAloud(page).click();
  await flush();

  assert.deepEqual(page.played.map(({ input }) => input), [
    'Done.',
    'Tests pass. Lint passes. Build works',
  ]);
});

test("waits for a slow server's audio once it starts answering", async (t) => {
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, ...SERVER },
    before: (page) => {
      page.voices = ON_DEVICE;
      page.server.bodyDelay = 20000;
    },
  });
  await page.setVoices(ON_DEVICE);
  readAloud(page).click();
  await flush();
  await page.wait(20000);

  assert.deepEqual(page.played.map(({ input }) => input), ['All tests pass.']);
  assert.deepEqual(page.utterances, []);
});

test('says why the server turned a sentence down, as it says', async (t) => {
  const { page, host } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, ...SERVER, serverVoice: 'af_heart' },
    before: (page) => {
      page.voices = ON_DEVICE;
      const fetch = page.window.fetch;
      page.window.fetch = async (url, init) =>
        url.endsWith('/speech')
          ? {
              ok: false,
              status: 400,
              json: async () => ({ detail: { error: 'validation_error', message: 'Voice not found.' } }),
            }
          : fetch(url, init);
    },
  });
  await page.setVoices(ON_DEVICE);
  await mountPage(page, host, 'settings');
  readAloud(page).click();
  await flush();
  assert.deepEqual(page.utterances, ['All tests pass.']);
  assert.equal(
    testid(page, 'voice-speechServer-status').textContent,
    "The speech server answered 400: Voice not found, so your browser's voices read aloud instead.",
  );
});

test("reads with the server's first voice when the one picked isn't on it, keeping the one picked", async (t) => {
  const { page, host } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, ...SERVER, serverVoice: 'nova' },
  });
  readAloud(page).click();
  await flush();
  assert.equal(page.played[0].voice, 'af_heart');

  await mountPage(page, host, 'settings');
  assert.deepEqual(choices(page, 'serverVoice')[1], ['nova', 'Not on this server, so Automatic reads instead']);
  assert.equal(JSON.parse(page.window.localStorage.getItem('openhands-voice:settings')).serverVoice, 'nova');
});

test('reads with the model entered, or tts-1', async (t) => {
  const page = await settingsPage(t, SERVER);
  assert.equal(testid(page, 'voice-speechServer-key').autocomplete, 'new-password');
  testid(page, 'voice-preview').click();
  await flush();
  assert.equal(page.played[0].model, 'tts-1');

  const model = testid(page, 'voice-serverModel');
  model.value = ' kokoro ';
  model.dispatchEvent(new page.window.Event('change'));
  await flush();
  assert.equal(JSON.parse(page.window.localStorage.getItem('openhands-voice:settings')).serverModel, 'kokoro');
  testid(page, 'voice-preview').click();
  await flush();
  assert.equal(page.played[1].model, 'kokoro');
});

test('plays the audio as it comes, a sample split between parts kept whole', async (t) => {
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, ...SERVER },
    before: (page) => {
      page.server.chunkBytes = 24001;
      page.server.bodyDelay = 5000;
    },
  });
  readAloud(page).click();
  await flush();
  await page.wait(5000);
  assert.deepEqual(page.played.map(({ input }) => input), ['All tests pass.']);
  assert.deepEqual(page.starts, [0]);

  await page.wait(5000);
  assert.deepEqual(page.played.map(({ input }) => input), ['All tests pass.', 'All tests pass.']);
  assert.deepEqual(page.starts, [0, 0.5]);
});

test('reads a long first sentence in two, from its first comma past the start', async (t) => {
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: article('<p>When you run the tests on this branch, every one of them passes, and the build works.</p>'),
    settings: { readAloud: true, ...SERVER },
  });
  readAloud(page).click();
  await flush();

  assert.deepEqual(page.played.map(({ input }) => input), [
    'When you run the tests on this branch, every one of them passes,',
    'and the build works.',
  ]);
});

test('reads a message again without asking the server again', async (t) => {
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, ...SERVER },
  });
  readAloud(page).click();
  await flush();
  await page.finishPlaying();
  assert.equal(page.outputs.size, 0);
  readAloud(page).click();
  await flush();

  assert.deepEqual(page.played.map(({ input }) => input), ['All tests pass.', 'All tests pass.']);
  assert.equal(speechRequests(page).length, 1);

  // Not at another speed.
  await page.changeSettings({ readAloud: true, ...SERVER, readingSpeed: '1.5' });
  await page.finishPlaying();
  readAloud(page).click();
  await flush();
  assert.equal(speechRequests(page).length, 2);
});

test('reads through the server when the browser turns down waking its audio without a click', async (t) => {
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, ...SERVER },
    before: (page) => {
      page.window.AudioContext.prototype.resume = () => Promise.reject(new Error('NotAllowedError'));
    },
  });
  readAloud(page).click();
  await flush();

  assert.deepEqual(page.played.map(({ input }) => input), ['All tests pass.']);
});

test('stopping while a sentence is fetched aborts it, and nothing plays after', async (t) => {
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, ...SERVER, serverVoice: 'bf_emma' },
    before: (page) => {
      page.voices = ON_DEVICE;
      page.server.hold = true;
    },
  });
  readAloud(page).click();
  await flush();
  readAloud(page).click();
  await flush();
  assert.equal(speechRequests(page)[0].signal.aborted, true);

  page.server.release();
  await page.wait(12000);
  assert.deepEqual(page.played, []);
  assert.deepEqual(page.utterances, []);
  assert.equal(readAloud(page).getAttribute('aria-pressed'), 'false');
});

test("falls back to the browser's voices when the browser won't let the server's audio play", async (t) => {
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, ...SERVER },
    before: (page) => {
      page.voices = ON_DEVICE;
      page.audioBlocked = true;
    },
  });
  await page.setVoices(ON_DEVICE);
  readAloud(page).click();
  await flush();

  assert.deepEqual(page.played, []);
  assert.deepEqual(page.utterances, ['All tests pass.']);
});

test("asks for the server's voices again after failing to, for Automatic", async (t) => {
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, ...SERVER },
    before: (page) => {
      page.server.down = true;
    },
  });
  page.server.down = false;
  readAloud(page).click();
  await flush();

  assert.equal(page.played[0].voice, 'af_heart');
});

test("reads in the server's default voice, with no warning, when it doesn't list voices", async (t) => {
  const page = await settingsPage(t, SERVER, (page) => {
    const fetch = page.window.fetch;
    page.window.fetch = async (url, init) =>
      url.endsWith('/voices') ? { ok: false, status: 404 } : fetch(url, init);
  });

  assert.equal(testid(page, 'voice-speechServer-status').hidden, true);
  assert.deepEqual(choices(page, 'serverVoice'), [
    ['Automatic', "The server's default voice, as it lists none"],
  ]);
  testid(page, 'voice-preview').click();
  await flush();
  assert.equal(page.played[0].voice, 'alloy');
});

test("doesn't save an address that isn't a web one, and says why", async (t) => {
  const page = await settingsPage(t, SERVER);
  const address = testid(page, 'voice-speechServer');
  address.value = 'localhost:8880';
  address.dispatchEvent(new page.window.Event('change'));
  await flush();

  const stored = JSON.parse(page.window.localStorage.getItem('openhands-voice:settings'));
  assert.equal(stored.speechServer, 'http://tts.test:8880/v1');
  const status = testid(page, 'voice-speechServer-status');
  assert.equal(status.hidden, false);
  assert.equal(status.textContent, 'Enter the address with http:// or https://, e.g. http://localhost:8880/v1.');
});

test("never sends a saved address without http:// or https:// anything, so the key can't go to Canvas", async (t) => {
  const { page } = await start(t, {
    path: '/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: MESSAGE,
    settings: { readAloud: true, readWith: 'server', speechServer: 'tts.test:8880' },
    before: (page) => {
      page.voices = ON_DEVICE;
      page.window.sessionStorage.setItem('openhands-voice:speech-server-key', 'secret');
    },
  });
  await page.setVoices(ON_DEVICE);
  readAloud(page).click();
  await flush();

  assert.deepEqual(page.server.requests, []);
  assert.deepEqual(page.utterances, ['All tests pass.']);
});

test('keeps what you are typing in a server field when the page redraws', async (t) => {
  const page = await settingsPage(t, SERVER);
  const address = testid(page, 'voice-speechServer');
  address.focus();
  address.value = 'http://other.test:88';
  address.setSelectionRange(4, 4);
  await page.changeSettings({ ...SERVER, volume: '0.5' });

  const redrawn = testid(page, 'voice-speechServer');
  assert.notEqual(redrawn, address);
  assert.equal(page.document.activeElement, redrawn);
  assert.equal(redrawn.value, 'http://other.test:88');
  assert.equal(redrawn.selectionStart, 4);
});

test('Reset settings forgets the API key', async (t) => {
  const page = await settingsPage(t, SERVER, (page) => {
    page.window.sessionStorage.setItem('openhands-voice:speech-server-key', 'secret');
  });
  testid(page, 'voice-reset-settings').click();
  await flush();

  assert.equal(page.window.sessionStorage.getItem('openhands-voice:speech-server-key'), null);
});

test("reads with the server in browsers that can't read aloud, and stops quietly when it fails", async (t) => {
  const page = await settingsPage(t, SERVER, (page) => {
    delete page.window.speechSynthesis;
  });
  const button = page.document.querySelector('[data-testid="voice-readAloud-switch"]');
  button.click();
  await flush();
  assert.equal(button.checked, true);

  page.document.body.insertAdjacentHTML('beforeend', MESSAGE);
  await flush();
  readAloud(page).click();
  await flush();
  assert.equal(page.played.length, 1);
  await page.finishPlaying();
  assert.equal(readAloud(page).getAttribute('aria-pressed'), 'false');

  page.server.status = 500;
  page.document.querySelector('[data-testid="agent-message"] p').textContent = 'Something else.';
  readAloud(page).click();
  await flush();
  assert.equal(page.played.length, 1);
  assert.equal(readAloud(page).getAttribute('aria-pressed'), 'false');
});
