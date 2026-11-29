import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activateExtension, fakeHost, flush, openSettings, setupPage } from './helpers.js';

const SETTINGS_URL = 'https://canvas.test/extensions/openhands-app-voice/settings';
const SWITCH_KEYS = ['autoSend', 'readReplies', 'handsFree', 'listeningChime', 'keyboardShortcut', 'readAloud'];
const switchFor = (page, key) =>
  page.document.querySelector(`[data-testid="voice-${key}-switch"]`);
const stored = (page) =>
  JSON.parse(page.window.localStorage.getItem('openhands-voice:settings'));

test('lists every switch under its group, off at first but two', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL });
  await openSettings(page);

  for (const key of SWITCH_KEYS) {
    assert.equal(switchFor(page, key).checked, false, key);
    assert.ok(page.document.getElementById(`voice-${key}-hint`).textContent, key);
  }
  // But for Listen again after a reply and Keep voice on this device.
  assert.equal(switchFor(page, 'listenAgain').checked, true);
  assert.equal(switchFor(page, 'onDeviceOnly').checked, true);
});

const hint = (page, key) => page.document.getElementById(`voice-${key}-hint`).textContent;
const pauseSelect = (page) =>
  page.document.querySelector('[data-testid="voice-pauseBeforeSending-select"]');

test('lists Voice input, then Voice output, each with its settings in order', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL });
  await openSettings(page);

  const sections = [...page.document.querySelectorAll('section')].map((section) => [
    section.querySelector('h3').textContent,
    [...section.querySelectorAll('[id^="voice-"][id$="-hint"]')].map((hint) => hint.id.slice(6, -5)),
  ]);
  assert.deepEqual(sections, [
    ['Voice input', ['keyboardShortcut', 'handsFree', 'pauseBeforeSending', 'autoSend', 'listenAgain', 'listeningChime']],
    ['Voice output', ['readReplies', 'readAloud', 'voice', 'readingSpeed', 'volume', 'onDeviceOnly']],
  ]);
  // Two to a row on wide screens, a wide one with a row to itself.
  const cell = (key) => page.document.getElementById(`voice-${key}-hint`).closest('section > .grid > div');
  for (const key of ['keyboardShortcut', 'voice', 'onDeviceOnly']) {
    assert.ok(cell(key).classList.contains('xl:col-span-2'), key);
  }
  for (const key of ['handsFree', 'pauseBeforeSending', 'autoSend', 'listenAgain', 'listeningChime', 'readReplies', 'readAloud']) {
    assert.equal(cell(key).classList.contains('xl:col-span-2'), false, key);
  }
  // Listen again after a reply beside Send when the mic stops.
  assert.equal(cell('autoSend').nextElementSibling, cell('listenAgain'));
});

test('offers Pause before sending under Hands-free, Medium at first', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL, settings: { handsFree: true } });
  await openSettings(page);
  const select = pauseSelect(page);
  assert.equal(select.value, 'medium');
  assert.equal(select.disabled, false);
  assert.deepEqual(
    [...select.options].map((option) => option.textContent),
    ['Short (1.5 s)', 'Medium (3 s)', 'Long (5 s)'],
  );
  assert.equal(hint(page, 'pauseBeforeSending'), 'How long Hands-free waits after you stop talking.');
  const cell = (control) => control.closest('section > .grid > div');
  assert.equal(cell(switchFor(page, 'handsFree')).nextElementSibling, cell(select));

  select.value = 'long';
  select.dispatchEvent(new page.window.Event('change'));
  await flush();
  assert.equal(stored(page).pauseBeforeSending, 'long');
});

test('labels each switch as Canvas does, with its hint under it', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL });
  await openSettings(page);

  for (const key of [...SWITCH_KEYS, 'onDeviceOnly']) {
    const input = switchFor(page, key);
    assert.equal(input.getAttribute('role'), 'switch', key);
    // The label holds the switch and its text, so clicking either turns it.
    const label = input.closest('label');
    assert.ok(label.querySelector('[aria-hidden="true"]'), key);
    assert.ok(label.textContent.trim(), key);
    assert.deepEqual([...input.labels], [label], key);
    // Its hint describes it, under the label's text.
    const hintId = input.getAttribute('aria-describedby');
    const hint = page.document.getElementById(hintId);
    assert.equal(hintId, `voice-${key}-hint`);
    assert.equal(label.contains(hint), false, key);
    assert.equal(hint.parentElement.className, 'pl-12', key);
    assert.equal(hint.parentElement.previousElementSibling, label, key);
  }
  switchFor(page, 'readAloud').closest('label').querySelector('span.text-sm').click();
  await flush();
  assert.equal(switchFor(page, 'readAloud').checked, true);
});

test('greys out a setting until the switches it needs are on', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL });
  await openSettings(page);
  assert.equal(pauseSelect(page).disabled, true);
  assert.equal(hint(page, 'pauseBeforeSending'), 'Turn on Hands-free to use this.');
  assert.equal(switchFor(page, 'listeningChime').disabled, true);
  const chimeLabel = switchFor(page, 'listeningChime').closest('label');
  assert.ok(chimeLabel.classList.contains('opacity-50'));
  assert.ok(chimeLabel.classList.contains('cursor-not-allowed'));
  assert.equal(
    hint(page, 'listeningChime'),
    'Turn on Send when the mic stops and Read replies aloud to use this.',
  );

  switchFor(page, 'autoSend').click();
  await flush();
  assert.equal(hint(page, 'listeningChime'), 'Turn on Read replies aloud to use this.');
  switchFor(page, 'readReplies').click();
  await flush();
  assert.equal(switchFor(page, 'listeningChime').disabled, false);
  assert.ok(switchFor(page, 'listeningChime').closest('label').classList.contains('cursor-pointer'));
  assert.equal(
    switchFor(page, 'listeningChime').closest('label').classList.contains('opacity-50'),
    false,
  );
  assert.equal(hint(page, 'listeningChime'), 'Chime when Canvas listens again, so you know when to talk.');
});

test('greys out Listen again after a reply, and Listening chime with it off', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL });
  await openSettings(page);
  assert.equal(switchFor(page, 'listenAgain').checked, true);
  assert.equal(switchFor(page, 'listenAgain').disabled, true);
  assert.ok(switchFor(page, 'listenAgain').closest('label').classList.contains('opacity-50'));
  assert.equal(
    hint(page, 'listenAgain'),
    'Turn on Send when the mic stops and Read replies aloud to use this.',
  );

  switchFor(page, 'autoSend').click();
  await flush();
  assert.equal(switchFor(page, 'listenAgain').disabled, true);
  assert.equal(hint(page, 'listenAgain'), 'Turn on Read replies aloud to use this.');
  switchFor(page, 'readReplies').click();
  await flush();
  assert.equal(switchFor(page, 'listenAgain').disabled, false);
  assert.equal(hint(page, 'listenAgain'), "Turn the mic back on once the agent's reply has been read.");
  assert.equal(switchFor(page, 'listeningChime').disabled, false);

  switchFor(page, 'listenAgain').click();
  await flush();
  assert.equal(stored(page).listenAgain, false);
  assert.equal(switchFor(page, 'listeningChime').disabled, true);
  assert.ok(switchFor(page, 'listeningChime').closest('label').classList.contains('opacity-50'));
  assert.equal(hint(page, 'listeningChime'), 'Turn on Listen again after a reply to use this.');
});

test('names every switch Listening chime needs while all are off', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL, settings: { listenAgain: false } });
  await openSettings(page);
  assert.equal(
    hint(page, 'listeningChime'),
    'Turn on Send when the mic stops, Read replies aloud, and Listen again after a reply to use this.',
  );
});

test('Undo puts back the settings Reset settings cleared', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL, settings: { readAloud: true, volume: '0.5' } });
  await openSettings(page);
  page.document.querySelector('[data-testid="voice-reset-settings"]').click();
  await flush();
  assert.equal(stored(page), null);
  assert.equal(switchFor(page, 'readAloud').checked, false);

  page.document.querySelector('[data-testid="voice-undo-reset"]').click();
  await flush();
  assert.equal(stored(page).readAloud, true);
  assert.equal(stored(page).volume, '0.5');
  assert.equal(switchFor(page, 'readAloud').checked, true);
  assert.equal(page.document.querySelector('[data-testid="voice-undo-reset"]'), null);
});

test('Undo goes once you change a setting after Reset settings', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL });
  await openSettings(page);
  page.document.querySelector('[data-testid="voice-reset-settings"]').click();
  await flush();
  switchFor(page, 'readAloud').click();
  await flush();

  assert.equal(page.document.querySelector('[data-testid="voice-undo-reset"]'), null);
});

test('saves a switch, and Reset settings puts them all back', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL });
  await openSettings(page);
  switchFor(page, 'readAloud').click();
  await flush();
  assert.deepEqual(stored(page).readAloud, true);

  page.document.querySelector('[data-testid="voice-reset-settings"]').click();
  await flush();
  assert.equal(stored(page), null);
  assert.equal(switchFor(page, 'readAloud').checked, false);
});

test('shows settings changed in another tab', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL });
  await openSettings(page);
  await page.changeSettings({ autoSend: true, readReplies: true });

  assert.equal(switchFor(page, 'autoSend').checked, true);
});

test('leaves Alt+V alone while the Keyboard shortcut is off', async (t) => {
  const page = setupPage(t, {
    url: 'https://canvas.test/conversations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    body: '<button type="button" data-testid="chat-dictation-button" aria-pressed="false"></button>',
  });
  await activateExtension(page, fakeHost());
  let pressed = 0;
  page.document
    .querySelector('[data-testid="chat-dictation-button"]')
    .addEventListener('click', () => (pressed += 1));
  const event = new page.window.KeyboardEvent('keydown', {
    code: 'KeyV',
    altKey: true,
    cancelable: true,
  });
  page.window.dispatchEvent(event);

  assert.equal(pressed, 0);
  assert.equal(event.defaultPrevented, false);
});

test('stops the copy already running when activated again', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL });
  const first = fakeHost();
  await activateExtension(page, first);
  const second = fakeHost();
  await activateExtension(page, second);

  assert.equal(first.pages.size, 0);
  assert.equal(second.pages.size, 1);
});

// Customize's menu, as Canvas renders it, and Extras' link, which that app
// puts right after Apps.
const MENU =
  '<div id="menu"><a data-testid="sidebar-extensions-/plugins" href="/plugins">Plugins</a><a data-testid="sidebar-extensions-/apps" href="/apps">Apps</a></div>';
const EXTRAS = '<a data-testid="sidebar-extensions-extras" href="/extras">Extras</a>';
const menuLinks = (page) =>
  [...page.document.querySelectorAll('#menu > a')].map((link) => link.textContent);

test("adds Voice under Apps in Customize's menu, and takes it away with the app", async (t) => {
  const page = setupPage(t, { body: MENU });
  const host = fakeHost();
  const dispose = await activateExtension(page, host);

  assert.deepEqual(menuLinks(page), ['Plugins', 'Apps', 'Voice']);
  page.document.querySelector('[data-testid="sidebar-extensions-voice"]').click();
  assert.deepEqual(host.navigations, ['/extensions/openhands-app-voice/settings']);

  dispose();
  assert.deepEqual(menuLinks(page), ['Plugins', 'Apps']);
});

test("puts Voice after Extras' link, whichever app comes first", async (t) => {
  const page = setupPage(t, { body: MENU.replace('Apps</a>', `Apps</a>${EXTRAS}`) });
  await activateExtension(page, fakeHost());
  assert.deepEqual(menuLinks(page), ['Plugins', 'Apps', 'Extras', 'Voice']);

  // Extras adds its link after Voice's, right after Apps.
  page.document.querySelector('[data-testid="sidebar-extensions-extras"]').remove();
  page.document
    .querySelector('[data-testid="sidebar-extensions-/apps"]')
    .insertAdjacentHTML('afterend', EXTRAS);
  await flush();
  assert.deepEqual(menuLinks(page), ['Plugins', 'Apps', 'Extras', 'Voice']);
});

test("hides the settings page's sidebar link, and shows Customize's menu on it", async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL });
  await openSettings(page);

  assert.match(
    page.document.getElementById('openhands-voice-sidebar').textContent,
    /sidebar-canvas-extension-openhands-app-voice-settings/,
  );
  const current = page.document.querySelector('aside [aria-current="page"]');
  assert.equal(current.textContent, 'Voice');
});
