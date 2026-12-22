import { test } from 'node:test';
import assert from 'node:assert/strict';
import { A, B, activateExtension, flush, openSettings, setupPage, start } from './helpers.js';
import { confirmDialog } from '../src/dialog.js';
import { closeChimes, playChime } from '../src/audio.js';

// Canvas's message box with its mic, which toggles as Canvas's does, and its
// send button, which sends your message and starts a run.
const CHAT = `
  <article data-testid="agent-message">
    <div class="absolute hidden"><button type="button" aria-label="Copy">Copy</button></div>
    <div><h2>Done</h2><p>Fixed the bug. All tests pass</p><pre><code>npm test</code></pre><ul><li>One file</li></ul></div>
  </article>
  <div>
    <button type="button" data-testid="stop-button">Stop</button>
    <div data-testid="chat-input" contenteditable="true"></div>
    <div>
      <button type="button" data-testid="chat-dictation-button" aria-pressed="false" aria-busy="false"></button>
      <button type="button" data-testid="submit-button">Send</button>
    </div>
  </div>`;

const mic = (page) => page.document.querySelector('[data-testid="chat-dictation-button"]');
const listening = (page) => mic(page).getAttribute('aria-pressed') === 'true';

// A voice on this device to read with.
const ON_DEVICE = [
  { name: 'English (America)', lang: 'en-US', voiceURI: 'en-us', localService: true, default: true },
];

async function voiceChat(t, settings = { autoSend: true, readReplies: true }, voices = ON_DEVICE) {
  const { page, host } = await start(t, {
    path: `/conversations/${A}`,
    body: CHAT,
    settings,
    statuses: { [A]: 'finished' },
    turns: { [A]: { user: 'm1', leaf: 'e1' } },
    finalResponse: 'Done. All **tests** pass.',
    before: (page) => {
      page.voices = voices;
    },
  });
  page.sent = [];
  mic(page).addEventListener('click', () => {
    mic(page).setAttribute('aria-pressed', String(!listening(page)));
  });
  page.document.querySelector('[data-testid="submit-button"]').addEventListener('click', () => {
    const composer = page.document.querySelector('[data-testid="chat-input"]');
    page.sent.push(composer.textContent);
    composer.textContent = '';
    host.turns[A] = { user: 'm2', leaf: 'm2' };
    host.statuses[A] = 'running';
  });
  return { page, host };
}

// You press the mic, say something, and press it again, as Canvas puts what
// you said in the message box.
async function say(page, text) {
  mic(page).click();
  await flush();
  page.document.querySelector('[data-testid="chat-input"]').textContent = text;
  mic(page).click();
  await flush();
  await page.wait(100);
}

// Time passing for Stop the mic when I pause, which checks the mic's level every 50ms.
async function elapse(page, ms) {
  for (let passed = 0; passed < ms; passed += 50) await page.wait(50);
}

async function reply(page, host, status = 'finished') {
  await page.wait(2000);
  host.statuses[A] = status;
  host.turns[A].leaf = 'e2';
  await page.wait(2000);
}

test('sends what you said, reads the reply aloud, then listens again', async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'Run the tests');
  assert.deepEqual(page.sent, ['Run the tests']);

  await reply(page, host);
  assert.deepEqual(page.utterances, ['Done.', 'All tests pass.']);
  assert.equal(listening(page), false);

  await page.finishSpeaking();
  assert.equal(listening(page), true);
});

test("reads the reply as soon as Canvas's Stop goes, rather than at the next check of a long run", async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'Run the tests');
  // Past 5 minutes, it checks every 10 seconds.
  for (let second = 0; second < 361; second += 1) await page.wait(1000);
  host.statuses[A] = 'finished';
  host.turns[A].leaf = 'e2';
  page.document.querySelector('[data-testid="stop-button"]').remove();
  await flush();
  assert.deepEqual(page.utterances, []);

  await page.wait(500);
  assert.deepEqual(page.utterances, ['Done.', 'All tests pass.']);
});

test('with Listen again after a reply off, reads the reply and stops', async (t) => {
  const { page, host } = await voiceChat(t, {
    autoSend: true,
    readReplies: true,
    listenAgain: false,
    listeningChime: true,
  });
  await say(page, 'Run the tests');
  assert.deepEqual(page.sent, ['Run the tests']);

  await reply(page, host);
  assert.deepEqual(page.utterances, ['Done.', 'All tests pass.']);
  assert.equal(page.wakeLocks, 1);

  await page.finishSpeaking();
  await page.wait(1000);
  assert.deepEqual(page.tones, []);
  assert.equal(listening(page), false);
  assert.equal(page.wakeLocks, 0);
});

test('with only Send when the mic stops, sends what you said and reads nothing', async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, listenAgain: false });
  await say(page, 'Run the tests');
  assert.deepEqual(page.sent, ['Run the tests']);

  await reply(page, host);
  assert.deepEqual(page.utterances, []);
  assert.equal(listening(page), false);
  assert.equal(page.wakeLocks, 0);
});

test('without Read replies aloud, listens again once the reply arrives, reading nothing', async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, listenAgain: true });
  await say(page, 'Run the tests');
  assert.deepEqual(page.sent, ['Run the tests']);

  await page.wait(2000);
  assert.equal(listening(page), false);
  await reply(page, host);
  assert.deepEqual(page.utterances, []);
  assert.deepEqual(page.tones, []);
  assert.equal(listening(page), true);
});

test('without Read replies aloud, plays the listening chime, then listens again', async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, listeningChime: true, volume: '0.5' });
  await say(page, 'Run the tests');
  await reply(page, host);

  assert.deepEqual(page.utterances, []);
  assert.deepEqual(page.tones, [
    [660, 0.075],
    [880, 0.075],
  ]);
  assert.equal(listening(page), false);
  await page.wait(350);
  assert.equal(listening(page), true);
});

for (const status of ['error', 'stuck', 'waiting_for_confirmation']) {
  test(`without Read replies aloud, doesn't listen again when the agent is ${status}`, async (t) => {
    const settings = { autoSend: true, listeningChime: true, commandConfirm: false };
    const { page, host } = await voiceChat(t, settings);
    await say(page, 'Run the tests');
    await reply(page, host, status);
    await page.wait(1000);

    assert.deepEqual(page.utterances, []);
    assert.deepEqual(page.tones, []);
    assert.equal(listening(page), false);
    assert.equal(page.wakeLocks, 0);
  });
}

test('with only Read replies aloud, waits for you to send, reads the reply, and stops', async (t) => {
  const { page, host } = await voiceChat(t, { readReplies: true });
  await say(page, 'Run the tests');
  await page.wait(4000);
  assert.deepEqual(page.sent, []);
  assert.equal(page.document.querySelector('[data-testid="chat-input"]').textContent, 'Run the tests');

  page.document.querySelector('[data-testid="submit-button"]').click();
  await reply(page, host);
  assert.deepEqual(page.utterances, ['Done.', 'All tests pass.']);

  await page.finishSpeaking();
  await page.wait(1000);
  assert.equal(listening(page), false);
});

test('with only Read replies aloud, stops waiting for a message you never send', async (t) => {
  const { page, host } = await voiceChat(t, { readReplies: true });
  await say(page, 'Run the tests');
  await page.wait(300000);
  await page.wait(2000);
  assert.equal(page.wakeLocks, 0);

  page.document.querySelector('[data-testid="submit-button"]').click();
  await reply(page, host);
  assert.deepEqual(page.utterances, []);
});

test('turns an old Voice chat setting into both of its switches', async (t) => {
  const { page, host } = await voiceChat(t, { voiceChat: true });
  await say(page, 'Run the tests');
  assert.deepEqual(page.sent, ['Run the tests']);

  await reply(page, host);
  assert.deepEqual(page.utterances, ['Done.', 'All tests pass.']);
  await page.finishSpeaking();
  assert.equal(listening(page), true);
});

test("doesn't read the last reply before the run for your message starts", async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'Run the tests');
  host.statuses[A] = 'finished';
  await page.wait(4000);
  assert.deepEqual(page.utterances, []);

  host.turns[A].leaf = 'e2';
  await page.wait(2000);
  assert.deepEqual(page.utterances, ['Done.', 'All tests pass.']);
});

test('reads a reply a sentence at a time, leaving code on screen', async (t) => {
  const { page, host } = await voiceChat(t);
  host.finalResponse = 'Fixed it, e.g. the tests. Run `npm test`!\n\n```js\nrun();\n```';
  await say(page, 'Explain');
  await reply(page, host);

  assert.deepEqual(page.utterances, [
    'Fixed it, e.g. the tests.',
    'Run npm test!',
    'The code is in the chat.',
  ]);
  assert.equal(listening(page), false);
  await page.finishSpeaking();
  assert.equal(listening(page), true);
});

test("reads a reply's headings and list items as separate sentences", async (t) => {
  const { page, host } = await voiceChat(t);
  host.finalResponse = '## Changes\n\n- One file\n- Two tests\n- Three docs\n* Four fixes\n1. Five more';
  await say(page, 'Explain');
  await reply(page, host);

  assert.deepEqual(page.utterances, [
    'Changes',
    'One file',
    'Two tests',
    'Three docs',
    'Four fixes',
    'Five more',
  ]);
});

test("reads a reply's tables, task lists and HTML as text, not syntax", async (t) => {
  const { page, host } = await voiceChat(t);
  host.finalResponse = [
    '| Name | Value |',
    '|---|:--:|',
    '| snake_case | __on__ |',
    '',
    '- [x] Done',
    '- [ ] _Todo_[^1]',
    '',
    '<details><summary>More</summary>Hidden<br>text</details>',
  ].join('\n');
  await say(page, 'Explain');
  await reply(page, host);

  assert.deepEqual(page.utterances, ['Name, Value', 'snake_case, on', 'Done', 'Todo', 'More Hidden text']);
  for (const sentence of page.utterances) assert.doesNotMatch(sentence, /\||---|</);
});

test("reads a reply's bare URLs as links to their hosts", async (t) => {
  const { page, host } = await voiceChat(t);
  host.finalResponse = [
    'See https://github.com/RobLoach/openhands-app-voice/pull/12 for details.',
    'It is documented (https://www.example.com/docs?page=1).',
    'Read more at http://x.com/a.',
  ].join('\n');
  await say(page, 'Explain');
  await reply(page, host);

  assert.deepEqual(page.utterances, [
    'See a link to github.com for details.',
    'It is documented (a link to example.com).',
    'Read more at a link to x.com.',
  ]);
  for (const sentence of page.utterances) assert.doesNotMatch(sentence, /https?:\/\//);
});

// A 500 character sentence, of clauses between commas.
const LONG = `${Array.from({ length: 18 }, (_, i) => `then clause number ${i + 10} runs`).join(', ')}.`;

test('reads a long sentence in pieces, broken at commas', async (t) => {
  const { page, host } = await voiceChat(t);
  host.finalResponse = LONG;
  await say(page, 'Explain');
  await reply(page, host);

  assert.ok(page.utterances.length > 2);
  for (const piece of page.utterances) assert.ok(piece.length <= 200, piece);
  for (const piece of page.utterances.slice(0, -1)) assert.ok(piece.endsWith(','), piece);
  assert.equal(page.utterances.join(' '), LONG);
});

test('reads a long sentence without commas in pieces, broken at spaces', async (t) => {
  const { page, host } = await voiceChat(t);
  host.finalResponse = LONG.replaceAll(',', '');
  await say(page, 'Explain');
  await reply(page, host);

  assert.ok(page.utterances.length > 2);
  for (const piece of page.utterances) assert.ok(piece.length <= 200, piece);
  assert.equal(page.utterances.join(' '), LONG.replaceAll(',', ''));
});

test('reads a long reply in part, pointing to the chat for the rest', async (t) => {
  const { page, host } = await voiceChat(t);
  host.finalResponse = Array.from({ length: 110 }, (_, i) => `This is sentence number ${i + 10}.`).join(' ');
  assert.ok(host.finalResponse.length > 3000);
  await say(page, 'Explain');
  await reply(page, host);

  assert.equal(page.utterances.at(-1), 'The rest is in the chat.');
  for (const sentence of page.utterances) assert.doesNotMatch(sentence, /…/);
});

test('says when the agent needs your confirmation, without listening again, with Confirm actions off', async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, readReplies: true, commandConfirm: false });
  await say(page, 'Delete the branch');
  await page.wait(2000);
  host.statuses[A] = 'waiting_for_confirmation';
  await page.wait(2000);

  assert.deepEqual(page.utterances, ['The agent needs your confirmation.']);
  await page.finishSpeaking();
  assert.equal(listening(page), false);
  assert.deepEqual(host.posted, []);
});

const CONFIRM_PATH = `/api/conversations/${A}/events/respond_to_confirmation`;

// The agent asks you to confirm an action, and Voice chat asks you.
async function askToConfirm(page, host) {
  await say(page, 'Delete the branch');
  await reply(page, host, 'waiting_for_confirmation');
  assert.deepEqual(page.utterances, ['The agent needs your confirmation. Say yes or no.']);
  await page.finishSpeaking();
}

test('confirms the action when you say yes, then reads the reply once the agent goes on', async (t) => {
  // Listening for the answer, though Listen again after a reply is off.
  const { page, host } = await voiceChat(t, { autoSend: true, readReplies: true, listenAgain: false });
  await askToConfirm(page, host);
  await answer(page, 'Yes, do it.');

  assert.deepEqual(host.posted, [[CONFIRM_PATH, { accept: true }]]);
  assert.deepEqual(page.sent, ['Delete the branch']);
  assert.equal(composerText(page), '');
  assert.deepEqual(page.utterances.slice(1), ['Going ahead.']);
  await page.finishSpeaking();
  assert.equal(listening(page), false);

  // It doesn't ask again while the agent hasn't gone on yet.
  await page.wait(2000);
  assert.deepEqual(page.utterances.slice(2), []);
  host.statuses[A] = 'running';
  host.turns[A].leaf = 'e3';
  await page.wait(2000);
  host.statuses[A] = 'finished';
  host.turns[A].leaf = 'e4';
  await page.wait(2000);
  assert.deepEqual(page.utterances.slice(2), ['Done.', 'All tests pass.']);
  assert.equal(host.posted.length, 1);
});

test('rejects the action when you say no, then waits for the agent to answer', async (t) => {
  const { page, host } = await voiceChat(t);
  await askToConfirm(page, host);
  // Not heard as the Stop command.
  let stopped = 0;
  page.document
    .querySelector('[data-testid="stop-button"]')
    .addEventListener('click', () => (stopped += 1));
  await answer(page, 'Stop');

  assert.equal(stopped, 0);
  assert.deepEqual(host.posted, [[CONFIRM_PATH, { accept: false, reason: 'Rejected by voice.' }]]);
  assert.deepEqual(page.sent, ['Delete the branch']);
  assert.equal(composerText(page), '');
  assert.deepEqual(page.utterances.slice(1), ['Okay, I told it no.']);

  await page.finishSpeaking();
  await reply(page, host);
  assert.deepEqual(page.utterances.slice(2), ['Done.', 'All tests pass.']);
  await page.finishSpeaking();
  assert.equal(listening(page), true);
});

test('asks to confirm without Read replies aloud, and listens for the answer', async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, listenAgain: false });
  await askToConfirm(page, host);
  await answer(page, 'No');

  assert.deepEqual(host.posted, [[CONFIRM_PATH, { accept: false, reason: 'Rejected by voice.' }]]);
  assert.deepEqual(page.utterances.slice(1), ['Okay, I told it no.']);
});

for (const [said, wait] of [
  ['Maybe later', 0],
  ['', 3000],
]) {
  test(`leaves the confirmation for you when you say ${said ? 'something else' : 'nothing'}`, async (t) => {
    const { page, host } = await voiceChat(t);
    await askToConfirm(page, host);
    await answer(page, said);
    await page.wait(wait);

    assert.deepEqual(host.posted, []);
    assert.deepEqual(page.sent, ['Delete the branch']);
    assert.equal(composerText(page), '');
    assert.deepEqual(page.utterances.slice(1), ["I'll leave it for you."]);
    await page.finishSpeaking();
    await page.wait(4000);
    assert.equal(listening(page), false);
    assert.deepEqual(page.utterances.slice(2), []);
  });
}

test("says when it couldn't answer the agent", async (t) => {
  const { page, host } = await voiceChat(t);
  host.postFails = true;
  await askToConfirm(page, host);
  await answer(page, 'go ahead');

  assert.ok(host.requests.includes(`POST ${CONFIRM_PATH}`));
  assert.deepEqual(page.utterances.slice(1), ["Couldn't answer the agent."]);
  assert.deepEqual(page.sent, ['Delete the branch']);
  await page.finishSpeaking();
  await page.wait(4000);
  assert.equal(listening(page), false);
  assert.deepEqual(page.utterances.slice(2), []);
});

// The agent's events as the Agent Server keeps them: your message, then the
// actions it asks you to confirm, from one response.
const ASKED = 'The agent wants to run a command: npm test. Say yes or no.';
const actionEvent = (id, action, extra = {}) => ({
  id,
  timestamp: '2026-11-29T12:00:00.000000',
  source: 'agent',
  thought: [],
  action,
  tool_name: 'terminal',
  tool_call_id: `call-${id}`,
  llm_response_id: 'response-1',
  security_risk: 'LOW',
  summary: null,
  kind: 'ActionEvent',
  ...extra,
});
const NPM_TEST = actionEvent('a1', { kind: 'TerminalAction', command: 'npm test', is_input: false });
const MESSAGE = { id: 'm2', source: 'user', kind: 'MessageEvent' };

// The agent asks you to confirm its actions, and Voice chat says what they
// are, and shows them.
async function askToConfirmActions(page, host, actions = [NPM_TEST], spoken = ASKED) {
  host.events[A] = [MESSAGE, ...actions];
  await say(page, 'Run the tests');
  await reply(page, host, 'waiting_for_confirmation');
  assert.deepEqual(page.utterances, [spoken]);
}

const dialogText = (page) =>
  page.document.getElementById(dialog(page).getAttribute('aria-describedby'));

test('says what the agent wants to do, and shows it with Yes and No, focus on Yes', async (t) => {
  const { page, host } = await voiceChat(t);
  await askToConfirmActions(page, host);

  assert.ok(host.requests.includes(`/api/conversations/${A}/events/search?sort_order=TIMESTAMP_DESC&limit=100`));
  const shown = dialog(page);
  assert.ok(shown);
  assert.equal(shown.getAttribute('aria-modal'), 'true');
  const title = page.document.getElementById(shown.getAttribute('aria-labelledby'));
  assert.equal(title.textContent, 'Allow this?');
  assert.deepEqual(
    [...dialogText(page).children].map((line) => line.textContent),
    ['Run a command: npm test', 'Say "yes" or "no", or choose below.'],
  );
  assert.deepEqual(
    [...shown.querySelectorAll('button')].map((button) => button.textContent),
    ['No', 'Yes'],
  );
  // Approving is in Canvas's primary look, not the danger one.
  assert.match(deleteButton(page).className, /\bbg-primary\b/);
  assert.doesNotMatch(deleteButton(page).className, /feedback-error/);
  assert.equal(page.document.activeElement, deleteButton(page));
  press(page, 'Tab');
  assert.equal(page.document.activeElement, keepButton(page));

  await page.finishSpeaking();
  assert.equal(listening(page), true);
  assert.ok(dialog(page));
});

test('Yes is in the danger look for an action the agent rates a high risk', async (t) => {
  const { page, host } = await voiceChat(t);
  const risky = { ...NPM_TEST, security_risk: 'HIGH' };
  await askToConfirmActions(page, host, [risky]);

  assert.match(deleteButton(page).className, /\bbg-feedback-error\b/);
});

test('clicking Yes confirms the action, stopping the mic, then waits for the agent to go on', async (t) => {
  const { page, host } = await voiceChat(t);
  const send = page.document.querySelector('[data-testid="submit-button"]');
  send.focus();
  await askToConfirmActions(page, host);
  await page.finishSpeaking();
  assert.equal(listening(page), true);

  deleteButton(page).click();
  await flush();
  assert.equal(dialog(page), null);
  assert.equal(page.document.activeElement, send);
  assert.equal(listening(page), false);
  assert.deepEqual(host.posted, [[CONFIRM_PATH, { accept: true }]]);
  assert.deepEqual(page.utterances.slice(1), ['Going ahead.']);

  // What Canvas heard comes in after, and isn't answered or sent.
  page.document.querySelector('[data-testid="chat-input"]').textContent = 'No';
  await page.wait(100);
  await page.finishSpeaking();
  assert.equal(composerText(page), '');
  assert.deepEqual(page.sent, ['Run the tests']);

  // It doesn't ask again while the agent hasn't gone on yet.
  await page.wait(2000);
  assert.deepEqual(page.utterances.slice(2), []);
  host.statuses[A] = 'finished';
  host.turns[A].leaf = 'e4';
  await page.wait(2000);
  assert.deepEqual(page.utterances.slice(2), ['Done.', 'All tests pass.']);
  assert.equal(host.posted.length, 1);
});

test('clicking No rejects the action, while the question is read too', async (t) => {
  const { page, host } = await voiceChat(t);
  await askToConfirmActions(page, host);

  keepButton(page).click();
  await flush();
  assert.equal(dialog(page), null);
  assert.deepEqual(host.posted, [[CONFIRM_PATH, { accept: false, reason: 'Rejected by voice.' }]]);
  assert.deepEqual(page.utterances.slice(1), ['Okay, I told it no.']);
  await page.finishSpeaking();
  assert.equal(listening(page), false);
  await reply(page, host);
  assert.deepEqual(page.utterances.slice(2), ['Done.', 'All tests pass.']);
});

test('answering the agent aloud closes its question', async (t) => {
  for (const [said, body, spoken] of [
    ['Yes', { accept: true }, 'Going ahead.'],
    ['nope', { accept: false, reason: 'Rejected by voice.' }, 'Okay, I told it no.'],
    ['Maybe later', null, "I'll leave it for you."],
  ]) {
    await t.test(said, async (t) => {
      const { page, host } = await voiceChat(t);
      await askToConfirmActions(page, host);
      await page.finishSpeaking();
      await answer(page, said);

      assert.equal(dialog(page), null);
      assert.deepEqual(host.posted, body ? [[CONFIRM_PATH, body]] : []);
      assert.deepEqual(page.utterances.slice(1), [spoken]);
      assert.deepEqual(page.sent, ['Run the tests']);
    });
  }
});

test("Esc, a click outside or saying nothing leaves the agent's question for you", async (t) => {
  const ways = {
    Esc: (page) => press(page, 'Escape'),
    outside: (page) => dialog(page).firstElementChild.click(),
    nothing: (page) => answer(page, '').then(() => page.wait(3000)),
  };
  for (const [way, choose] of Object.entries(ways)) {
    await t.test(way, async (t) => {
      const { page, host } = await voiceChat(t);
      await askToConfirmActions(page, host);
      await page.finishSpeaking();

      await choose(page);
      await flush();
      assert.equal(dialog(page), null);
      assert.equal(listening(page), false);
      assert.deepEqual(host.posted, []);
      assert.deepEqual(page.utterances.slice(1), ["I'll leave it for you."]);
      await page.finishSpeaking();
      await page.wait(4000);
      assert.deepEqual(page.utterances.slice(2), []);
      assert.deepEqual(host.posted, []);
    });
  }
});

test("asks in general, still on screen, when the agent's events can't be read", async (t) => {
  const { page, host } = await voiceChat(t);
  host.eventsFail = true;
  await askToConfirmActions(page, host, [NPM_TEST], 'The agent needs your confirmation. Say yes or no.');

  assert.deepEqual(
    [...dialogText(page).children].map((line) => line.textContent),
    ['The agent needs your confirmation.', 'Say "yes" or "no", or choose below.'],
  );
  deleteButton(page).click();
  await flush();
  assert.deepEqual(host.posted, [[CONFIRM_PATH, { accept: true }]]);
});

test('says how many things the agent wants to do, and lists them all', async (t) => {
  const { page, host } = await voiceChat(t);
  const actions = [
    NPM_TEST,
    actionEvent(
      'a2',
      { kind: 'FileEditorAction', command: 'str_replace', path: 'src/app.js' },
      { tool_name: 'file_editor' },
    ),
    actionEvent(
      'a3',
      { kind: 'BrowserNavigateAction', url: 'https://example.com/', new_tab: false },
      { tool_name: 'browser_navigate' },
    ),
  ];
  await askToConfirmActions(page, host, actions, 'The agent wants to do 3 things. Say yes or no.');

  assert.deepEqual(
    [...dialogText(page).querySelectorAll('li')].map((item) => item.textContent),
    ['Run a command: npm test', 'Edit a file: src/app.js', 'Open a web page: example.com'],
  );
});

for (const [status, text] of [
  ['error', 'The agent stopped with an error.'],
  ['stuck', 'The agent got stuck.'],
]) {
  test(`says when the agent is ${status}, without listening again`, async (t) => {
    const { page, host } = await voiceChat(t);
    await say(page, 'Run the tests');
    await reply(page, host, status);

    assert.deepEqual(page.utterances, [text]);
    await page.finishSpeaking();
    assert.equal(listening(page), false);
  });
}

test("says when the Agent Server can't be reached, and stops waiting", async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'Run the tests');
  host.agentServer.request = async () => {
    throw new Error('offline');
  };
  for (let check = 1; check < 5; check++) await page.wait(2000);
  assert.deepEqual(page.utterances, []);

  await page.wait(2000);
  assert.deepEqual(page.utterances, ["Can't reach the agent."]);
  await page.finishSpeaking();
  assert.equal(listening(page), false);
  assert.equal(page.wakeLocks, 0);

  let checks = 0;
  host.agentServer.request = async () => {
    checks += 1;
    throw new Error('offline');
  };
  for (let check = 0; check < 5; check++) await page.wait(2000);
  assert.equal(checks, 0);
});

test('stops reading when you press a key', async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'Run the tests');
  await reply(page, host);
  page.window.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'a' }));
  await flush();

  assert.equal(page.window.speechSynthesis.queue.length, 0);
  await page.wait(10000);
  assert.equal(listening(page), false);
});

test('gives up on the reply when you open another conversation', async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'Run the tests');
  page.navigate(`/conversations/${B}`);
  page.mutate();
  await flush();
  await reply(page, host);

  assert.deepEqual(page.utterances, []);
});

test("doesn't send when you said nothing", async (t) => {
  const { page } = await voiceChat(t);
  await say(page, '');
  await page.wait(5000);

  assert.deepEqual(page.sent, []);
});

test('leaves the mic alone when Send when the mic stops and Read replies aloud are off', async (t) => {
  const { page } = await voiceChat(t, { wideChat: true });
  await say(page, 'Run the tests');
  await page.wait(5000);

  assert.deepEqual(page.sent, []);
  assert.equal(page.micStreams, 0);
});

// You press the mic and talk for a second, then go quiet.
async function talk(page) {
  mic(page).click();
  await flush();
  assert.equal(page.micStreams, 1);
  page.micLevel = 0.2;
  await elapse(page, 1000);
  page.micLevel = 0;
}

test('Stop the mic when I pause stops the mic once you stop talking for 3 seconds', async (t) => {
  const { page } = await voiceChat(t, { handsFree: true });
  await talk(page);
  await elapse(page, 1600);
  assert.equal(listening(page), true);
  await elapse(page, 1200);
  assert.equal(listening(page), true);
  await elapse(page, 400);
  assert.equal(listening(page), false);
  assert.equal(page.micStreams, 0);
});

test("Stop the mic when I pause lets go of its mic when it can't hear the level", async (t) => {
  const { page } = await voiceChat(t, { handsFree: true });
  page.window.AudioContext.prototype.createAnalyser = () => {
    throw new Error('NotSupportedError');
  };
  mic(page).click();
  await flush();

  assert.equal(listening(page), true);
  assert.equal(page.micStreams, 0);
});

test('Stop the mic when I pause stops the mic after 1.5 seconds', async (t) => {
  const { page } = await voiceChat(t, { handsFree: true, pauseBeforeSending: 'short' });
  await talk(page);
  await elapse(page, 1000);
  assert.equal(listening(page), true);
  await elapse(page, 600);
  assert.equal(listening(page), false);
  assert.equal(page.micStreams, 0);
});

test('Stop the mic when I pause stops the mic after 1 second', async (t) => {
  const { page } = await voiceChat(t, { handsFree: true, pauseBeforeSending: '1s' });
  await talk(page);
  await elapse(page, 800);
  assert.equal(listening(page), true);
  await elapse(page, 400);
  assert.equal(listening(page), false);
});

test('Stop the mic when I pause waits 5 seconds', async (t) => {
  const { page } = await voiceChat(t, { handsFree: true, pauseBeforeSending: 'long' });
  await talk(page);
  await elapse(page, 4800);
  assert.equal(listening(page), true);
  await elapse(page, 400);
  assert.equal(listening(page), false);
});

test('Stop the mic when I pause uses a Pause length changed since the page loaded', async (t) => {
  const { page } = await voiceChat(t, { handsFree: true });
  await page.changeSettings({ handsFree: true, pauseBeforeSending: 'short' });
  await talk(page);
  await elapse(page, 1600);
  assert.equal(listening(page), false);
});

test('Stop the mic when I pause stops the mic when you say nothing', async (t) => {
  const { page } = await voiceChat(t, { handsFree: true });
  mic(page).click();
  await flush();
  await elapse(page, 9000);
  assert.equal(listening(page), true);
  await elapse(page, 1100);

  assert.equal(listening(page), false);
  assert.equal(page.micStreams, 0);
});

test('Stop the mic when I pause lets go of the mic when you stop it yourself', async (t) => {
  const { page } = await voiceChat(t, { handsFree: true });
  mic(page).click();
  await flush();
  mic(page).click();
  await flush();

  assert.equal(page.micStreams, 0);
});

test("Stop the mic when I pause stays off when the mic's blocked", async (t) => {
  const page = setupPage(t, { url: 'https://canvas.test/extensions/openhands-app-voice/settings' });
  page.micAnswer = false;
  await openSettings(page);
  const toggle = page.document.querySelector('[data-testid="voice-handsFree-switch"]');
  toggle.click();
  await flush();

  assert.equal(toggle.checked, false);
  assert.match(
    page.document.getElementById('voice-handsFree-hint').textContent,
    /mic is blocked/,
  );
});

test("reads the reply in one go when Canvas's language isn't one the browser knows", async (t) => {
  const { page, host } = await voiceChat(t);
  page.document.documentElement.lang = 'not a language';
  await say(page, 'Run the tests');
  await reply(page, host);

  assert.deepEqual(page.utterances, ['Done. All tests pass.']);
});

test('"Never mind" clears what you said instead of sending it', async (t) => {
  const { page } = await voiceChat(t);
  await say(page, 'Never mind.');
  await page.wait(5000);

  assert.deepEqual(page.sent, []);
  assert.equal(page.document.querySelector('[data-testid="chat-input"]').textContent, '');
  assert.deepEqual(page.utterances, []);
});

test('"Stop" presses Canvas\'s Stop', async (t) => {
  const { page } = await voiceChat(t);
  let stopped = 0;
  page.document
    .querySelector('[data-testid="stop-button"]')
    .addEventListener('click', () => (stopped += 1));
  await say(page, 'Stop!');

  assert.equal(stopped, 1);
  assert.deepEqual(page.sent, []);
  assert.deepEqual(page.utterances, ['Stopped.']);
  await page.finishSpeaking();
  assert.equal(listening(page), false);
});

test('"Repeat that" reads the last reply again, then listens', async (t) => {
  const { page } = await voiceChat(t);
  await say(page, 'Repeat that');

  assert.deepEqual(page.sent, []);
  assert.deepEqual(page.utterances, ['Done.', 'All tests pass.']);
  await page.finishSpeaking();
  assert.equal(listening(page), true);
});

test('"New chat" opens one', async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'New chat');

  assert.deepEqual(host.navigations, ['/conversations']);
  assert.deepEqual(page.utterances, ['New chat.']);
});

// Talking on the new chat page, beside an older chat, A. Sending opens the
// new chat, B, unless Canvas is still making it.
async function newChatTurn(t, { opens = true } = {}) {
  const { page, host } = await start(t, {
    path: '/conversations',
    body: CHAT,
    settings: { autoSend: true, readReplies: true },
    finalResponse: 'Done. All **tests** pass.',
    statuses: { [A]: 'finished' },
    turns: { [A]: { user: 'm1', leaf: 'e1' } },
    before: (page) => {
      page.voices = ON_DEVICE;
    },
  });
  mic(page).addEventListener('click', () => {
    mic(page).setAttribute('aria-pressed', String(!listening(page)));
  });
  page.document.querySelector('[data-testid="submit-button"]').addEventListener('click', () => {
    page.document.querySelector('[data-testid="chat-input"]').textContent = '';
    if (!opens) return;
    host.created[B] = Date.now();
    host.turns[B] = { user: 'm2', leaf: 'm2' };
    host.statuses[B] = 'running';
    page.navigate(`/conversations/${B}`);
  });
  await say(page, 'Write a haiku');
  return { page, host };
}

test('reads the reply in the chat Canvas opens for what you said on a new chat', async (t) => {
  const { page, host } = await newChatTurn(t);
  await page.wait(2000);
  host.statuses[B] = 'finished';
  host.turns[B].leaf = 'e2';
  await page.wait(2000);

  assert.deepEqual(page.utterances, ['Done.', 'All tests pass.']);
});

test("doesn't take an older chat you open, before Canvas opens the new one, as answering it", async (t) => {
  const { page } = await newChatTurn(t, { opens: false });
  page.navigate(`/conversations/${A}`);
  await page.wait(4000);

  assert.deepEqual(page.utterances, []);
  assert.equal(listening(page), false);
});

// Canvas opening a new chat: its address changes at once, and it draws the
// new page, with a mic of its own, a moment later.
function opensNewChats(page, host, after = 500) {
  host.navigate = (path) => {
    host.navigations.push(path);
    page.navigate(path);
    setTimeout(() => {
      const fresh = mic(page).cloneNode();
      fresh.addEventListener('click', () => {
        fresh.setAttribute('aria-pressed', String(fresh.getAttribute('aria-pressed') !== 'true'));
      });
      mic(page).replaceWith(fresh);
    }, after);
  };
}

test('"New chat" listens on the new chat, without Listen again after a reply', async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, readReplies: true, listenAgain: false });
  opensNewChats(page, host);
  const old = mic(page);
  await say(page, 'New chat');
  assert.deepEqual(host.navigations, ['/conversations']);
  assert.deepEqual(page.utterances, ['New chat.']);

  // It waits for the new page's mic, rather than pressing the last page's.
  await page.finishSpeaking();
  assert.equal(old.getAttribute('aria-pressed'), 'false');
  assert.equal(listening(page), false);
  await elapse(page, 700);
  assert.notEqual(mic(page), old);
  assert.equal(listening(page), true);
  assert.equal(old.getAttribute('aria-pressed'), 'false');

  // What you say next is the new chat's first message.
  page.document.querySelector('[data-testid="chat-input"]').textContent = 'Write a haiku';
  mic(page).click();
  await flush();
  await page.wait(100);
  assert.deepEqual(page.sent, ['Write a haiku']);
});

test('"New chat" plays the listening chime, then listens on the new chat', async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, readReplies: true, listeningChime: true });
  opensNewChats(page, host);
  await say(page, 'New chat');
  await page.finishSpeaking();

  assert.equal(page.tones.length, 2);
  assert.equal(listening(page), false);
  await elapse(page, 1000);
  assert.equal(listening(page), true);
});

test('"New chat" stops waiting for a new chat\'s mic that never comes', async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, readReplies: true, listenAgain: false });
  opensNewChats(page, host, 6000);
  await say(page, 'New chat');
  await page.finishSpeaking();
  await elapse(page, 7000);

  assert.deepEqual(host.navigations, ['/conversations']);
  assert.equal(listening(page), false);
});

// The sidebar's conversations, each a card inside its link, in this order.
const C = 'cccccccccccccccccccccccccccccccc';
const TITLES = { [C]: '🔧 Fix the login bug', [A]: 'Plan the release', [B]: '📝 Write the docs.' };
function sidebar(page, ids = [C, A, B]) {
  const nav = page.document.createElement('nav');
  nav.innerHTML = ids
    .map(
      (id) => `<a href="/conversations/${id}?backend=test"><div data-testid="conversation-card">` +
        `<span data-testid="conversation-card-title">${TITLES[id]}</span></div></a>`,
    )
    .join('');
  page.document.body.prepend(nav);
}

// Canvas opening another conversation: its address changes, and it keeps
// its mic.
function opensChats(page, host) {
  host.navigate = (path) => {
    host.navigations.push(path);
    page.navigate(path);
  };
}

const ONE_AT_A_TIME = { autoSend: true, readReplies: true, listenAgain: false };

test('"Next chat" opens the next conversation in the sidebar, says its title, then listens there', async (t) => {
  const { page, host } = await voiceChat(t, ONE_AT_A_TIME);
  sidebar(page);
  opensChats(page, host);
  await say(page, 'Next chat');

  assert.deepEqual(host.navigations, [`/conversations/${B}?backend=test`]);
  assert.deepEqual(page.utterances, ['Next chat: Write the docs.']);
  assert.deepEqual(page.sent, []);
  assert.equal(listening(page), false);
  await page.finishSpeaking();
  assert.equal(listening(page), true);
});

test('"Previous chat" opens the previous conversation in the sidebar, says its title, then listens there', async (t) => {
  const { page, host } = await voiceChat(t, ONE_AT_A_TIME);
  sidebar(page);
  opensChats(page, host);
  await say(page, 'Previous conversation');

  assert.deepEqual(host.navigations, [`/conversations/${C}?backend=test`]);
  assert.deepEqual(page.utterances, ['Previous chat: Fix the login bug.']);
  await page.finishSpeaking();
  assert.equal(listening(page), true);
});

test('"Next chat" and "Previous chat" say there isn\'t one at the ends of the sidebar', async (t) => {
  const { page, host } = await voiceChat(t, ONE_AT_A_TIME);
  sidebar(page, [A, B, C]);
  opensChats(page, host);
  await say(page, 'Previous chat');
  assert.deepEqual(page.utterances, ["There's no previous chat."]);
  await page.finishSpeaking();
  assert.equal(listening(page), false);

  page.document.querySelector('nav').remove();
  sidebar(page, [C, B, A]);
  await say(page, 'Next chat');
  assert.deepEqual(page.utterances, ["There's no previous chat.", "There's no next chat."]);
  await page.finishSpeaking();
  assert.equal(listening(page), false);
  assert.deepEqual(host.navigations, []);
  assert.deepEqual(page.sent, []);
});

test('"Next chat" on the new chat page opens the sidebar\'s first, and listens on its page', async (t) => {
  const { page, host } = await voiceChat(t, ONE_AT_A_TIME);
  page.navigate('/conversations');
  await flush();
  sidebar(page);
  await say(page, 'Previous chat');
  assert.deepEqual(page.utterances, ["There's no previous chat."]);
  await page.finishSpeaking();

  opensNewChats(page, host);
  const old = mic(page);
  await say(page, 'Next chat');
  assert.deepEqual(host.navigations, [`/conversations/${C}?backend=test`]);
  assert.deepEqual(page.utterances, ["There's no previous chat.", 'Next chat: Fix the login bug.']);

  // It waits for the conversation's page and its mic, rather than pressing
  // the new chat's.
  await page.finishSpeaking();
  assert.equal(old.getAttribute('aria-pressed'), 'false');
  await elapse(page, 700);
  assert.notEqual(mic(page), old);
  assert.equal(listening(page), true);
});

test('"Next chat" and "Previous chat" are sent as messages while they\'re off', async (t) => {
  const { page, host } = await voiceChat(t, {
    ...ONE_AT_A_TIME,
    commandNextChat: false,
    commandPreviousChat: false,
  });
  sidebar(page);
  await say(page, 'Next chat');
  assert.deepEqual(page.sent, ['Next chat']);
  assert.deepEqual(host.navigations, []);
});

test('a command that\'s off is sent as a message', async (t) => {
  const { page } = await voiceChat(t, { autoSend: true, readReplies: true, commandStop: false });
  let stopped = 0;
  page.document
    .querySelector('[data-testid="stop-button"]')
    .addEventListener('click', () => (stopped += 1));
  await say(page, 'Stop');

  assert.equal(stopped, 0);
  assert.deepEqual(page.sent, ['Stop']);
});

// Your answer to a question, said to the mic it turned on.
async function answer(page, text) {
  assert.equal(listening(page), true);
  page.document.querySelector('[data-testid="chat-input"]').textContent = text;
  mic(page).click();
  await flush();
  await page.wait(100);
}

const DELETE_ON = { autoSend: true, readReplies: true, listenAgain: false, commandDeleteChat: true };
const composerText = (page) => page.document.querySelector('[data-testid="chat-input"]').textContent;

test('"Delete chat" is sent as a message while it\'s off, as it is at first', async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'Delete chat');

  assert.deepEqual(page.sent, ['Delete chat']);
  assert.deepEqual(host.deleted, []);
});

test('"Delete chat" asks, then deletes the chat when you say yes', async (t) => {
  const { page, host } = await voiceChat(t, DELETE_ON);
  await say(page, 'Delete this conversation.');
  assert.deepEqual(page.utterances, ['Delete this chat? Say yes to delete it.']);
  assert.equal(composerText(page), '');

  // It listens for the answer, though Listen again after a reply is off.
  await page.finishSpeaking();
  await answer(page, 'Yes.');
  assert.deepEqual(host.deleted, [A]);
  assert.ok(host.requests.includes(`DELETE /api/conversations/${A}`));
  assert.deepEqual(host.navigations, ['/conversations']);
  assert.deepEqual(page.utterances.slice(1), ['Deleted.']);
  assert.deepEqual(page.sent, []);
  assert.equal(composerText(page), '');

  await page.finishSpeaking();
  assert.equal(listening(page), false);
});

test('"Delete chat" keeps the chat when you say anything but yes', async (t) => {
  const { page, host } = await voiceChat(t, DELETE_ON);
  await say(page, 'Delete chat');
  await page.finishSpeaking();
  await answer(page, 'No');

  assert.deepEqual(host.deleted, []);
  assert.deepEqual(host.navigations, []);
  assert.deepEqual(page.utterances.slice(1), ['Kept it.']);
  assert.deepEqual(page.sent, []);
  assert.equal(composerText(page), '');
  await page.finishSpeaking();
  assert.equal(listening(page), false);
});

test('"Delete chat" keeps the chat when you say nothing', async (t) => {
  const { page, host } = await voiceChat(t, DELETE_ON);
  await say(page, 'Delete chat');
  await page.finishSpeaking();
  await answer(page, '');
  await page.wait(3000);

  assert.deepEqual(host.deleted, []);
  assert.deepEqual(page.utterances.slice(1), ['Kept it.']);
});

test('"Delete chat" says when the chat couldn\'t be deleted', async (t) => {
  const { page, host } = await voiceChat(t, DELETE_ON);
  host.deleteFails = true;
  await say(page, 'Delete chat');
  await page.finishSpeaking();
  await answer(page, 'yes delete it');

  assert.deepEqual(host.navigations, []);
  assert.deepEqual(page.utterances.slice(1), ["Couldn't delete this chat."]);
  assert.deepEqual(page.sent, []);
});

test('"Delete chat" on a new chat says there\'s none to delete', async (t) => {
  const { page, host } = await voiceChat(t, DELETE_ON);
  page.navigate('/conversations');
  await flush();
  await say(page, 'Delete chat');

  assert.deepEqual(page.utterances, ["There's no chat to delete."]);
  await page.finishSpeaking();
  assert.equal(listening(page), false);
  assert.deepEqual(host.deleted, []);
  assert.deepEqual(page.sent, []);
});

// The question on screen, as Delete chat and Confirm actions ask, and its
// buttons.
const dialog = (page) => page.document.querySelector('[role="alertdialog"]');
const keepButton = (page) => page.document.querySelector('[data-testid="voice-dialog-cancel"]');
const deleteButton = (page) => page.document.querySelector('[data-testid="voice-dialog-confirm"]');
const press = (page, key, target = page.document.activeElement) =>
  target.dispatchEvent(new page.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

test('"Delete chat" shows its question on screen as it asks, with focus on Yes', async (t) => {
  const { page } = await voiceChat(t, DELETE_ON);
  await say(page, 'Delete chat');

  const shown = dialog(page);
  assert.ok(shown);
  assert.equal(shown.getAttribute('aria-modal'), 'true');
  assert.ok(shown.hasAttribute('data-voice-own'));
  const title = page.document.getElementById(shown.getAttribute('aria-labelledby'));
  const hint = page.document.getElementById(shown.getAttribute('aria-describedby'));
  assert.equal(title.textContent, 'Delete this chat?');
  assert.equal(hint.textContent, 'Say "yes" to delete it or "no" to keep it, or choose below.');
  assert.deepEqual(
    [...shown.querySelectorAll('button')].map((button) => button.textContent),
    ['No', 'Yes'],
  );
  assert.equal(page.document.activeElement, deleteButton(page));

  // Tab and the arrow keys go round its buttons, and keys stay in it: they
  // don't reach Canvas's shortcuts, nor end the turn as it's asked.
  let reached = 0;
  page.document.addEventListener('keydown', () => (reached += 1));
  for (const [key, to] of [
    ['Tab', keepButton],
    ['Tab', deleteButton],
    ['ArrowLeft', keepButton],
    ['ArrowLeft', deleteButton],
    ['ArrowRight', keepButton],
    ['ArrowUp', deleteButton],
    ['ArrowDown', keepButton],
  ]) {
    press(page, key);
    assert.equal(page.document.activeElement, to(page), key);
  }
  press(page, 'k');
  assert.equal(reached, 0);
  await page.finishSpeaking();
  assert.equal(listening(page), true);
  assert.ok(dialog(page));
});

test('Enter on Yes, where focus starts, deletes the chat, as the browser presses it', async (t) => {
  const { page, host } = await voiceChat(t, DELETE_ON);
  await say(page, 'Delete chat');
  await page.finishSpeaking();

  // jsdom doesn't press a button for Enter, so it's clicked as the browser
  // would once the key isn't stopped.
  assert.equal(press(page, 'Enter'), true);
  page.document.activeElement.click();
  await flush();
  assert.deepEqual(host.deleted, [A]);
  assert.equal(dialog(page), null);
});

test('"Delete chat" shows its question though there\'s no voice to read it, and listens', async (t) => {
  const { page } = await voiceChat(t, { ...DELETE_ON, onDeviceOnly: true }, []);
  await say(page, 'Delete chat');

  assert.deepEqual(page.utterances, []);
  assert.ok(dialog(page));
  assert.equal(listening(page), true);
});

test('"Delete chat" closes its question once you answer it aloud', async (t) => {
  for (const [said, deleted, spoken] of [
    ['Yes', [A], 'Deleted.'],
    ['nope', [], 'Kept it.'],
  ]) {
    await t.test(said, async (t) => {
      const { page, host } = await voiceChat(t, DELETE_ON);
      await say(page, 'Delete chat');
      await page.finishSpeaking();
      await answer(page, said);

      assert.equal(dialog(page), null);
      assert.deepEqual(host.deleted, deleted);
      assert.deepEqual(page.utterances.slice(1), [spoken]);
      assert.deepEqual(page.sent, []);
    });
  }
});

test('"Delete chat" keeps the chat and closes its question when you say nothing', async (t) => {
  const { page, host } = await voiceChat(t, DELETE_ON);
  await say(page, 'Delete chat');
  await page.finishSpeaking();
  await answer(page, '');
  await page.wait(3000);

  assert.equal(dialog(page), null);
  assert.deepEqual(host.deleted, []);
  assert.deepEqual(page.utterances.slice(1), ['Kept it.']);
});

test('clicking Delete deletes the chat, stopping the mic, and what it heard is dropped', async (t) => {
  const { page, host } = await voiceChat(t, DELETE_ON);
  await say(page, 'Delete chat');
  await page.finishSpeaking();
  assert.equal(listening(page), true);

  deleteButton(page).click();
  await flush();
  assert.equal(dialog(page), null);
  assert.equal(listening(page), false);
  assert.deepEqual(host.deleted, [A]);
  assert.deepEqual(host.navigations, ['/conversations']);
  assert.deepEqual(page.utterances.slice(1), ['Deleted.']);

  // What Canvas heard comes in after.
  page.document.querySelector('[data-testid="chat-input"]').textContent = 'Yes';
  await page.wait(3000);
  await page.finishSpeaking();
  assert.equal(composerText(page), '');
  assert.deepEqual(host.deleted, [A]);
  assert.deepEqual(page.sent, []);
  assert.deepEqual(page.utterances.slice(1), ['Deleted.']);
  assert.equal(listening(page), false);
});

test("what the mic heard for a question isn't cleared once the app's gone", async (t) => {
  const { page } = await voiceChat(t, DELETE_ON);
  await say(page, 'Delete chat');
  await page.finishSpeaking();
  deleteButton(page).click();
  await flush();
  page.dispose();

  page.document.querySelector('[data-testid="chat-input"]').textContent = 'Yes';
  await page.wait(3000);
  assert.equal(composerText(page), 'Yes');
});

test('clicking Delete while the question is read deletes the chat without listening', async (t) => {
  const { page, host } = await voiceChat(t, DELETE_ON);
  await say(page, 'Delete chat');
  deleteButton(page).click();
  await flush();
  await page.finishSpeaking();
  await page.wait(1000);

  assert.deepEqual(host.deleted, [A]);
  assert.deepEqual(page.utterances, ['Delete this chat? Say yes to delete it.', 'Deleted.']);
  assert.equal(listening(page), false);
});

test('No, Esc or a click outside the question keeps the chat, stopping the mic', async (t) => {
  const ways = {
    No: (page) => keepButton(page).click(),
    Esc: (page) => press(page, 'Escape'),
    outside: (page) => dialog(page).firstElementChild.click(),
  };
  for (const [way, choose] of Object.entries(ways)) {
    await t.test(way, async (t) => {
      const { page, host } = await voiceChat(t, DELETE_ON);
      const send = page.document.querySelector('[data-testid="submit-button"]');
      send.focus();
      await say(page, 'Delete chat');
      await page.finishSpeaking();

      choose(page);
      await flush();
      assert.equal(dialog(page), null);
      assert.equal(page.document.activeElement, send);
      assert.equal(listening(page), false);
      assert.deepEqual(page.utterances.slice(1), ['Kept it.']);

      page.document.querySelector('[data-testid="chat-input"]').textContent = 'Yes';
      await page.wait(3000);
      await page.finishSpeaking();
      assert.equal(composerText(page), '');
      assert.deepEqual(host.deleted, []);
      assert.deepEqual(page.sent, []);
      assert.equal(listening(page), false);
    });
  }
});

test('leaving the conversation closes Delete chat\'s question', async (t) => {
  const { page, host } = await voiceChat(t, DELETE_ON);
  await say(page, 'Delete chat');
  page.navigate(`/conversations/${B}`);
  page.mutate();
  await flush();

  assert.equal(dialog(page), null);
  assert.deepEqual(host.deleted, []);
});

test('turning voice chat off closes Delete chat\'s question', async (t) => {
  const { page, host } = await voiceChat(t, DELETE_ON);
  await say(page, 'Delete chat');
  await page.changeSettings({});

  assert.equal(dialog(page), null);
  assert.deepEqual(host.deleted, []);
});

test('"Archive chat" archives the chat, keeping its tags, and opens a new chat', async (t) => {
  for (const phrase of ['Archive chat', 'archive this conversation.']) {
    await t.test(phrase, async (t) => {
      const { page, host } = await voiceChat(t, DELETE_ON);
      host.tags[A] = { pinned: 'true', team: 'web' };
      await say(page, phrase);

      // Saving tags replaces them all, so they're read first.
      const path = `/api/conversations/${A}`;
      assert.deepEqual(
        host.requests.filter((request) => request.endsWith(path)),
        [path, `PATCH ${path}`],
      );
      assert.deepEqual(host.patched, [[path, { tags: { pinned: 'true', team: 'web', archived: 'true' } }]]);
      assert.deepEqual(host.navigations, ['/conversations']);
      assert.deepEqual(page.utterances, ['Archived.']);
      assert.deepEqual(page.sent, []);
      assert.equal(composerText(page), '');
      assert.deepEqual(host.deleted, []);

      await page.finishSpeaking();
      assert.equal(listening(page), false);
    });
  }
});

test('"Archive chat" says when the chat couldn\'t be archived', async (t) => {
  const { page, host } = await voiceChat(t, DELETE_ON);
  host.patchFails = true;
  await say(page, 'Archive chat');

  assert.deepEqual(host.navigations, []);
  assert.deepEqual(page.utterances, ["Couldn't archive this chat."]);
  assert.deepEqual(page.sent, []);
  await page.finishSpeaking();
  assert.equal(listening(page), false);
});

test('"Archive chat" on a new chat says there\'s none to archive', async (t) => {
  const { page, host } = await voiceChat(t, DELETE_ON);
  page.navigate('/conversations');
  await flush();
  await say(page, 'Archive chat');

  assert.deepEqual(page.utterances, ["There's no chat to archive."]);
  assert.deepEqual(host.patched, []);
  assert.deepEqual(page.sent, []);
  await page.finishSpeaking();
  assert.equal(listening(page), false);
});

test('"Archive chat" is sent as a message while it\'s off', async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, readReplies: true, commandArchiveChat: false });
  await say(page, 'Archive chat');

  assert.deepEqual(page.sent, ['Archive chat']);
  assert.deepEqual(host.patched, []);
  assert.deepEqual(host.navigations, []);
});

test('keeps the screen awake while a turn goes', async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'Run the tests');
  assert.equal(page.wakeLocks, 1);

  await reply(page, host);
  page.window.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'Escape' }));
  await flush();
  assert.equal(page.wakeLocks, 0);
});

test('checks for the reply less often as a long run goes on', async (t) => {
  const { page, host } = await voiceChat(t);
  const request = host.agentServer.request;
  const checks = [];
  host.agentServer.request = async (options) => {
    if (options.path.startsWith('/api/conversations?')) checks.push(Date.now());
    return request(options);
  };
  await say(page, 'Run the tests');
  for (let second = 0; second < 400; second++) await page.wait(1000);

  // The first asks for your last message, before it's sent.
  const replyChecks = checks.slice(1);
  const gaps = replyChecks.slice(1).map((at, index) => at - replyChecks[index]);
  assert.deepEqual([...new Set(gaps)], [2000, 5000, 10000]);
  assert.equal(gaps.filter((gap) => gap === 2000).length, 29);
});

test('lets the screen sleep through a long run, until the reply is read', async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'Run the tests');
  for (let second = 0; second < 118; second++) await page.wait(1000);
  assert.equal(page.wakeLocks, 1);

  for (let second = 0; second < 6; second++) await page.wait(1000);
  assert.equal(page.wakeLocks, 0);

  host.statuses[A] = 'finished';
  host.turns[A].leaf = 'e2';
  await page.wait(5000);
  assert.deepEqual(page.utterances, ['Done.', 'All tests pass.']);
  assert.equal(page.wakeLocks, 1);
  await page.finishSpeaking();
  assert.equal(listening(page), true);
  assert.equal(page.wakeLocks, 1);
});

test('Alt+V presses the mic, from the message box too', async (t) => {
  const { page } = await voiceChat(t, { keyboardShortcut: true });
  const composer = page.document.querySelector('[data-testid="chat-input"]');
  const event = new page.window.KeyboardEvent('keydown', {
    key: '√',
    code: 'KeyV',
    altKey: true,
    bubbles: true,
    cancelable: true,
  });
  composer.dispatchEvent(event);

  assert.equal(event.defaultPrevented, true);
  assert.equal(listening(page), true);
});

test('holding Alt+V presses the mic once, ignoring auto-repeat', async (t) => {
  const { page } = await voiceChat(t, { keyboardShortcut: true });
  const altV = (repeat) =>
    new page.window.KeyboardEvent('keydown', {
      key: '√',
      code: 'KeyV',
      altKey: true,
      repeat,
      bubbles: true,
      cancelable: true,
    });
  page.document.body.dispatchEvent(altV(false));
  assert.equal(listening(page), true);

  const repeat = altV(true);
  page.document.body.dispatchEvent(repeat);
  assert.equal(repeat.defaultPrevented, true);
  assert.equal(listening(page), true);
});

test('leaves Alt+V alone while a Canvas dialog is open', async (t) => {
  const { page } = await voiceChat(t, { keyboardShortcut: true });
  const dialog = page.document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  page.document.body.append(dialog);
  const event = new page.window.KeyboardEvent('keydown', {
    key: '√',
    code: 'KeyV',
    altKey: true,
    bubbles: true,
    cancelable: true,
  });
  dialog.dispatchEvent(event);

  assert.equal(event.defaultPrevented, false);
  assert.equal(listening(page), false);
});

const readAloud = (page) => page.document.querySelector('[data-voice-read-aloud]');

// A Read aloud button shows it's playing with aria-pressed, its tooltip and
// a stop icon.
function assertPlaying(button, playing) {
  const label = playing ? 'Stop reading' : 'Read aloud';
  assert.equal(button.getAttribute('aria-pressed'), String(playing));
  assert.equal(button.title, label);
  assert.equal(button.getAttribute('aria-label'), label);
  assert.equal(button.querySelector('svg rect') !== null, playing);
}

test("Read aloud buttons read the agent's messages, leaving code on screen", async (t) => {
  const { page } = await voiceChat(t, { readAloud: true });
  const button = readAloud(page);
  assert.equal(button.getAttribute('aria-label'), 'Read aloud');
  assert.equal(button.parentElement, page.document.querySelector('article > div.absolute'));
  assertPlaying(button, false);

  button.click();
  assert.deepEqual(page.utterances, [
    'Done',
    'Fixed the bug.',
    'All tests pass',
    'The code is in the chat.',
    'One file',
  ]);
  assert.equal(button.getAttribute('aria-label'), 'Stop reading');
  assertPlaying(button, true);

  button.click();
  assert.equal(page.window.speechSynthesis.queue.length, 0);
  assert.equal(button.getAttribute('aria-label'), 'Read aloud');
  assertPlaying(button, false);
});

test('Esc stops a Read aloud button', async (t) => {
  const { page } = await voiceChat(t, { readAloud: true });
  const button = readAloud(page);
  button.click();
  page.window.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'Escape' }));

  assert.equal(page.window.speechSynthesis.queue.length, 0);
  assertPlaying(button, false);
});

test('Esc in a dialog closes it without stopping a Read aloud button', async (t) => {
  const { page } = await voiceChat(t, { readAloud: true });
  const button = readAloud(page);
  button.click();
  const answers = [];
  confirmDialog({ title: 'Sure?', description: '', confirm: 'Yes', cancel: 'No', onAnswer: (choice) => answers.push(choice) });
  press(page, 'Escape');

  assert.deepEqual(answers, [null]);
  assert.equal(dialog(page), null);
  assert.notEqual(page.window.speechSynthesis.queue.length, 0);
  assertPlaying(button, true);

  // With the dialog gone, Esc stops it again.
  press(page, 'Escape');
  assert.equal(page.window.speechSynthesis.queue.length, 0);
  assertPlaying(button, false);
});

test('Read aloud buttons stay playing when Canvas draws the message again', async (t) => {
  const { page } = await voiceChat(t, { readAloud: true });
  readAloud(page).click();
  const article = page.document.querySelector('article');
  const again = article.cloneNode(true);
  again.querySelector('[data-voice-read-aloud]').remove();
  article.replaceWith(again);
  await flush();

  const button = readAloud(page);
  assert.equal(button.closest('article'), again);
  assertPlaying(button, true);
  const read = page.utterances.length;
  button.click();
  assert.equal(page.window.speechSynthesis.queue.length, 0);
  assert.equal(page.utterances.length, read);
  assertPlaying(button, false);
});

test('Read aloud buttons read a long sentence in pieces', async (t) => {
  const { page } = await voiceChat(t, { readAloud: true });
  page.document.querySelector('article > div:not(.absolute)').innerHTML = `<p>${LONG}</p>`;
  readAloud(page).click();

  assert.ok(page.utterances.length > 2);
  for (const piece of page.utterances) assert.ok(piece.length <= 200, piece);
  assert.equal(page.utterances.join(' '), LONG);
});

test("Read aloud buttons read a message's bare URLs as links to their hosts", async (t) => {
  const { page } = await voiceChat(t, { readAloud: true });
  page.document.querySelector('article > div:not(.absolute)').innerHTML = [
    '<p>See https://github.com/RobLoach/openhands-app-voice/pull/12 for details.</p>',
    '<p>It is documented (https://www.example.com/docs?page=1).</p>',
    '<ul><li><a href="http://x.com/a">http://x.com/a</a></li></ul>',
  ].join('');
  readAloud(page).click();

  assert.deepEqual(page.utterances, [
    'See a link to github.com for details.',
    'It is documented (a link to example.com).',
    'a link to x.com',
  ]);
  for (const sentence of page.utterances) assert.doesNotMatch(sentence, /https?:\/\//);
});

test('Read aloud buttons go when turned off', async (t) => {
  const { page } = await voiceChat(t, { readAloud: true });
  assert.ok(readAloud(page));
  await page.changeSettings({ readAloud: false });

  assert.equal(readAloud(page), null);
});

test('listens again when the last sentence fails to be read', async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'Run the tests');
  await reply(page, host);
  const last = page.window.speechSynthesis.queue.at(-1);
  page.window.speechSynthesis.queue = [];
  last.onerror({ error: 'synthesis-failed' });
  await flush();

  assert.equal(listening(page), true);
});

test('goes on when the browser cancels the reply, as if it had been read', async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'Run the tests');
  await reply(page, host);
  page.window.speechSynthesis.cancel();
  await flush();
  assert.equal(listening(page), true);
});

test('ends the turn when the browser cancels the reply, without Listen again', async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, readReplies: true, listenAgain: false });
  await say(page, 'Run the tests');
  await reply(page, host);
  page.window.speechSynthesis.cancel();
  await flush();
  assert.equal(listening(page), false);
  assert.equal(page.wakeLocks, 0);
});

test('Read aloud buttons reset for a message with nothing to read', async (t) => {
  const { page } = await voiceChat(t, { readAloud: true });
  page.document.querySelector('article > div:not(.absolute)').replaceChildren();
  const button = page.document.querySelector('[data-voice-read-aloud]');
  button.click();

  assert.deepEqual(page.utterances, []);
  assert.equal(button.getAttribute('aria-label'), 'Read aloud');
});

test("waits to send until it knows your last message, so it knows the reply", async (t) => {
  const { page, host } = await voiceChat(t);
  const request = host.agentServer.request;
  let release;
  const slow = new Promise((resolve) => (release = resolve));
  host.agentServer.request = async (options) => {
    if (options.path.startsWith('/api/conversations?')) await slow;
    return request(options);
  };
  await say(page, 'Run the tests');
  assert.deepEqual(page.sent, []);

  release();
  await flush();
  await page.wait(100);
  assert.deepEqual(page.sent, ['Run the tests']);
  host.agentServer.request = request;
  await reply(page, host);
  assert.deepEqual(page.utterances, ['Done.', 'All tests pass.']);
});

test('waits for your last message longer than it takes to say it, then sends', async (t) => {
  const { page, host } = await voiceChat(t);
  const request = host.agentServer.request;
  let release;
  const slow = new Promise((resolve) => (release = resolve));
  host.agentServer.request = async (options) => {
    if (options.path.startsWith('/api/conversations?')) await slow;
    return request(options);
  };
  await say(page, 'Run the tests');
  await page.wait(5000);
  assert.deepEqual(page.sent, []);

  release();
  await flush();
  await page.wait(100);
  assert.deepEqual(page.sent, ['Run the tests']);
});

test("says it can't reach the agent when your last message can't be had", async (t) => {
  const { page, host } = await voiceChat(t);
  const request = host.agentServer.request;
  host.agentServer.request = async (options) => {
    if (options.path.startsWith('/api/conversations?')) throw new Error('offline');
    return request(options);
  };
  await say(page, 'Run the tests');

  assert.deepEqual(page.sent, []);
  assert.deepEqual(page.utterances, ["Can't reach the agent."]);
  await page.finishSpeaking();
  assert.equal(listening(page), false);
  assert.equal(page.wakeLocks, 0);
});

test('Read aloud buttons go with the app, and come back working', async (t) => {
  const { page, host } = await voiceChat(t, { readAloud: true });
  page.document.querySelector('[data-voice-read-aloud]').click();
  page.dispose();
  assert.equal(page.document.querySelector('[data-voice-read-aloud]'), null);
  assert.equal(page.window.speechSynthesis.queue.length, 0);

  await activateExtension(page, host);
  page.document.querySelector('[data-voice-read-aloud]').click();
  assert.equal(
    page.document.querySelector('[data-voice-read-aloud]').getAttribute('aria-label'),
    'Stop reading',
  );
});

test('plays the listening chime, then listens again', async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, readReplies: true, listeningChime: true, volume: '0.5' });
  await say(page, 'Run the tests');
  await reply(page, host);
  await page.finishSpeaking();

  assert.deepEqual(page.tones, [
    [660, 0.075],
    [880, 0.075],
  ]);
  assert.equal(listening(page), false);
  await page.wait(350);
  assert.equal(listening(page), true);
});

test('a chime still plays when the browser refuses to resume its sound', async (t) => {
  const page = setupPage(t);
  closeChimes();
  page.window.AudioContext.prototype.resume = () => Promise.reject(new Error('Not allowed'));
  playChime();
  await flush();
  assert.equal(page.tones.length, 2);
});

test('listens again without a chime while the Listening chime is off', async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'Run the tests');
  await reply(page, host);
  await page.finishSpeaking();

  assert.deepEqual(page.tones, []);
  assert.equal(listening(page), true);
});

// The first press of the mic, which lets Safari speak afterwards.
const pressMic = (page) =>
  mic(page).dispatchEvent(new page.window.MouseEvent('pointerdown', { bubbles: true }));

test('lets the browser speak on the first press of the mic, in a voice on this device', async (t) => {
  const { page } = await voiceChat(t);
  pressMic(page);

  assert.deepEqual(page.utterances, ['']);
  assert.equal(page.spoken[0].voice.name, 'English (America)');
});

test('says nothing on the first press of the mic when only online voices could', async (t) => {
  const { page } = await voiceChat(t, { autoSend: true, readReplies: true }, [
    { name: 'Google US English', lang: 'en-US', voiceURI: 'Google US English', localService: false },
  ]);
  pressMic(page);

  assert.deepEqual(page.utterances, []);
});

test('a Read aloud button ends the turn whose reply it talks over', async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, readReplies: true, readAloud: true });
  await say(page, 'Run the tests');
  await reply(page, host);
  page.document.querySelector('[data-voice-read-aloud]').click();
  await page.finishSpeaking();
  await page.wait(1000);

  assert.equal(listening(page), false);
  assert.equal(page.wakeLocks, 0);
});

test("a reply read aloud resets the Read aloud button it talks over", async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, readReplies: true, readAloud: true });
  await say(page, 'Run the tests');
  const button = page.document.querySelector('[data-voice-read-aloud]');
  button.click();
  assert.equal(button.getAttribute('aria-label'), 'Stop reading');

  await reply(page, host);
  assert.equal(button.getAttribute('aria-label'), 'Read aloud');
  assert.deepEqual(page.utterances.slice(-2), ['Done.', 'All tests pass.']);
});

test('Talk over replies stops the reply and listens once you talk over it', async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, readReplies: true, talkOver: true });
  await say(page, 'Run the tests');
  await reply(page, host);
  await flush();
  assert.deepEqual(page.utterances, ['Done.', 'All tests pass.']);
  assert.equal(page.micStreams, 1);

  // A cough isn't talking.
  page.micLevel = 0.2;
  await elapse(page, 200);
  page.micLevel = 0;
  await elapse(page, 300);
  assert.equal(listening(page), false);
  assert.equal(page.window.speechSynthesis.speaking, true);

  page.micLevel = 0.2;
  await elapse(page, 450);
  page.micLevel = 0;
  assert.equal(listening(page), true);
  assert.equal(page.window.speechSynthesis.speaking, false);
  assert.equal(page.micStreams, 0);
});

test('Talk over replies lets go of the mic once the reply is read', async (t) => {
  const { page, host } = await voiceChat(t, {
    autoSend: true,
    readReplies: true,
    listenAgain: false,
    talkOver: true,
  });
  await say(page, 'Run the tests');
  await reply(page, host);
  await flush();
  assert.equal(page.micStreams, 1);

  await page.finishSpeaking();
  assert.equal(page.micStreams, 0);
  page.micLevel = 0.2;
  await elapse(page, 1000);
  assert.equal(listening(page), false);
});

test('without Talk over replies, talking over a reply does nothing', async (t) => {
  const { page, host } = await voiceChat(t);
  await say(page, 'Run the tests');
  await reply(page, host);
  await flush();
  assert.equal(page.micStreams, 0);

  page.micLevel = 0.2;
  await elapse(page, 1000);
  assert.equal(listening(page), false);
  assert.equal(page.window.speechSynthesis.speaking, true);
});

const SERVER = { readWith: 'server', speechServer: 'http://tts.test:8880/v1' };

test('reads replies through the speech server, at the chosen speed and volume, then listens again once the last ends', async (t) => {
  const { page, host } = await voiceChat(t, {
    autoSend: true, readReplies: true,
    ...SERVER,
    serverVoice: 'bf_emma',
    readingSpeed: '1.25',
    volume: '0.5',
  });
  await say(page, 'Run the tests');
  await reply(page, host);

  assert.deepEqual(page.utterances, []);
  const sentence = (input) => ({
    model: 'tts-1',
    input,
    voice: 'bf_emma',
    speed: 1.25,
    response_format: 'pcm',
    volume: 0.5,
  });
  // Each is queued to start as the one before ends.
  assert.deepEqual(page.played, [sentence('Done.'), sentence('All tests pass.')]);
  assert.deepEqual(page.starts, [0, 1]);
  const speech = page.server.requests.filter(({ method }) => method === 'POST');
  assert.ok(speech.every(({ url }) => url === 'http://tts.test:8880/v1/audio/speech'));

  await page.finishPlaying();
  assert.equal(listening(page), false);
  await page.finishPlaying();
  assert.equal(listening(page), true);
});

test("reads replies with the browser's voices when the speech server can't be reached, then listens again", async (t) => {
  const { page, host } = await voiceChat(t, { autoSend: true, readReplies: true, ...SERVER });
  page.server.down = true;
  await say(page, 'Run the tests');
  await reply(page, host);

  assert.deepEqual(page.played, []);
  assert.deepEqual(page.utterances, ['Done.', 'All tests pass.']);
  await page.finishSpeaking();
  assert.equal(listening(page), true);
});

test("reads the rest of a reply with the browser's voices when the server fails partway, then listens again", async (t) => {
  const { page, host } = await voiceChat(t, { voiceChat: true, ...SERVER });
  page.server.failing = ['All tests pass.'];
  await say(page, 'Run the tests');
  await reply(page, host);
  assert.deepEqual(page.played.map(({ input }) => input), ['Done.']);
  assert.deepEqual(page.utterances, []);

  await page.finishPlaying();
  assert.deepEqual(page.utterances, ['All tests pass.']);
  assert.equal(listening(page), false);
  await page.finishSpeaking();
  assert.equal(listening(page), true);
});

test("reads replies with the server in browsers that can't read aloud, then listens again", async (t) => {
  const { page, host } = await voiceChat(t, { voiceChat: true, ...SERVER }, []);
  delete page.window.speechSynthesis;
  await say(page, 'Run the tests');
  await reply(page, host);
  assert.deepEqual(page.played.map(({ input }) => input), ['Done.', 'All tests pass.']);
  await page.finishPlaying();
  await page.finishPlaying();
  assert.equal(listening(page), true);
});

test("listens again when the server fails in a browser that can't read aloud", async (t) => {
  const { page, host } = await voiceChat(t, { voiceChat: true, ...SERVER }, []);
  delete page.window.speechSynthesis;
  page.server.status = 500;
  await say(page, 'Run the tests');
  await reply(page, host);

  assert.deepEqual(page.played, []);
  assert.equal(listening(page), true);
});
