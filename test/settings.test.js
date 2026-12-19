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

const COMMAND_KEYS = [
  'commandStop',
  'commandCancel',
  'commandRepeat',
  'commandNewChat',
  'commandNextChat',
  'commandPreviousChat',
  'commandConfirm',
  'commandArchiveChat',
  'commandDeleteChat',
];

test('lists Voice commands in Voice input once Send when the mic stops is on', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL });
  await openSettings(page);
  const box = page.document.querySelector('[data-testid="voice-voice-commands"]');
  const section = box.closest('section');
  assert.equal(section.querySelector('h3').textContent, 'Voice input');
  // Across both of Voice input's columns, under its own heading and grid.
  assert.equal(box.parentElement.parentElement, section);
  assert.ok(box.classList.contains('xl:col-span-2'));
  assert.equal(box.getAttribute('role'), 'group');
  const heading = box.querySelector('h4');
  assert.equal(heading.textContent, 'Voice commands');
  assert.equal(box.getAttribute('aria-labelledby'), heading.id);
  assert.ok(box.querySelector(':scope > .grid.xl\\:grid-cols-2'));
  assert.equal(box.hidden, true);
  for (const key of COMMAND_KEYS) assert.equal(switchFor(page, key).closest('.grid > div').hidden, true, key);

  switchFor(page, 'autoSend').click();
  await flush();
  assert.equal(box.hidden, false);
  const switches = [...box.querySelectorAll('[role="switch"]')];
  assert.deepEqual(
    switches.map((input) => [input.id.slice(6), input.closest('label').textContent.trim(), input.checked]),
    [
      ['commandStop', 'Stop', true],
      ['commandCancel', 'Never mind', true],
      ['commandRepeat', 'Repeat', true],
      ['commandNewChat', 'New chat', true],
      ['commandNextChat', 'Next chat', true],
      ['commandPreviousChat', 'Previous chat', true],
      ['commandConfirm', 'Confirm actions', true],
      ['commandArchiveChat', 'Archive chat', true],
      ['commandDeleteChat', 'Delete chat', false],
    ],
  );
  for (const input of switches) assert.equal(input.closest('.grid > div').hidden, false, input.id);
  assert.equal(hint(page, 'commandNextChat'), 'Say "next chat" to open the next conversation.');
  assert.equal(hint(page, 'commandPreviousChat'), 'Say "previous chat" to open the previous conversation.');
  assert.equal(hint(page, 'commandArchiveChat'), 'Say "archive chat" to archive this conversation.');
  assert.equal(hint(page, 'commandDeleteChat'), 'Say "delete chat" to delete this conversation.');
  assert.equal(hint(page, 'commandConfirm'), 'Say "yes" or "no" when the agent asks to confirm.');
  assert.equal(hint(page, 'autoSend'), "Send what you say once the mic stops, unless it's a voice command.");

  switchFor(page, 'commandDeleteChat').click();
  switchFor(page, 'commandStop').click();
  await flush();
  assert.equal(stored(page).commandDeleteChat, true);
  assert.equal(stored(page).commandStop, false);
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
    [
      'Voice input',
      [
        'keyboardShortcut',
        'handsFree',
        'pauseBeforeSending',
        'autoSend',
        'listenAgain',
        'listeningChime',
        ...COMMAND_KEYS,
      ],
    ],
    ['Voice output', ['onDeviceOnly', 'readReplies', 'talkOver', 'readAloud', 'readWith', 'voice', 'readingSpeed', 'volume']],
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

test('offers Pause length under Stop the mic when I pause, Medium at first', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL, settings: { handsFree: true } });
  await openSettings(page);
  const select = pauseSelect(page);
  assert.equal(select.value, 'medium');
  assert.equal(select.disabled, false);
  assert.deepEqual(
    [...select.options].map((option) => option.textContent),
    ['1 second', '1.5 seconds', '2 seconds', '3 seconds', '4 seconds', '5 seconds'],
  );
  assert.equal(hint(page, 'pauseBeforeSending'), 'How long to wait before the mic stops.');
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

// A setting's cell in its section's grid, which is hidden while it's off.
const cellOf = (page, key) => page.document.getElementById(`voice-${key}-hint`).closest('section > .grid > div');
const shown = (page, key) => !cellOf(page, key).hidden;

test('hides a setting until the switches it needs are on, keeping focus', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL });
  await openSettings(page);
  assert.equal(shown(page, 'pauseBeforeSending'), false);
  assert.equal(shown(page, 'listenAgain'), false);
  assert.equal(shown(page, 'listeningChime'), false);
  for (const key of ['keyboardShortcut', 'handsFree', 'autoSend']) assert.equal(shown(page, key), true, key);
  assert.equal(page.document.body.textContent.includes('to use this'), false);

  switchFor(page, 'handsFree').focus();
  switchFor(page, 'handsFree').click();
  await flush();
  assert.equal(shown(page, 'pauseBeforeSending'), true);
  assert.equal(page.document.activeElement, switchFor(page, 'handsFree'));
  assert.equal(pauseSelect(page).disabled, false);

  switchFor(page, 'autoSend').focus();
  switchFor(page, 'autoSend').click();
  await flush();
  assert.equal(shown(page, 'listenAgain'), true);
  assert.equal(shown(page, 'listeningChime'), true);
  assert.equal(page.document.activeElement, switchFor(page, 'autoSend'));
  assert.equal(switchFor(page, 'listenAgain').disabled, false);
  assert.equal(switchFor(page, 'listeningChime').closest('label').classList.contains('opacity-50'), false);
  assert.equal(hint(page, 'listenAgain'), 'Turn the mic back on once the agent replies.');

  switchFor(page, 'listenAgain').focus();
  switchFor(page, 'listenAgain').click();
  await flush();
  assert.equal(stored(page).listenAgain, false);
  assert.equal(shown(page, 'listenAgain'), true);
  assert.equal(shown(page, 'listeningChime'), false);
  assert.equal(page.document.activeElement, switchFor(page, 'listenAgain'));

  switchFor(page, 'handsFree').click();
  await flush();
  assert.equal(shown(page, 'pauseBeforeSending'), false);
});

test('keeps the values of the settings it hides', async (t) => {
  const page = setupPage(t, {
    url: SETTINGS_URL,
    settings: { handsFree: true, pauseBeforeSending: 'long', autoSend: true, listeningChime: true },
  });
  await openSettings(page);
  assert.equal(shown(page, 'pauseBeforeSending'), true);
  assert.equal(shown(page, 'listeningChime'), true);

  switchFor(page, 'handsFree').click();
  switchFor(page, 'autoSend').click();
  await flush();
  assert.equal(shown(page, 'pauseBeforeSending'), false);
  assert.equal(shown(page, 'listenAgain'), false);
  assert.equal(shown(page, 'listeningChime'), false);
  assert.equal(stored(page).pauseBeforeSending, 'long');
  assert.equal(stored(page).listenAgain, true);
  assert.equal(stored(page).listeningChime, true);

  switchFor(page, 'handsFree').click();
  switchFor(page, 'autoSend').click();
  await flush();
  assert.equal(shown(page, 'pauseBeforeSending'), true);
  assert.equal(pauseSelect(page).value, 'long');
  assert.equal(shown(page, 'listeningChime'), true);
  assert.equal(switchFor(page, 'listeningChime').checked, true);
});

test('hides Listening chime while Listen again after a reply is off', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL, settings: { autoSend: true, listenAgain: false } });
  await openSettings(page);
  assert.equal(shown(page, 'listenAgain'), true);
  assert.equal(shown(page, 'listeningChime'), false);
});

test('starts Voice output with Keep voice on this device', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL });
  await openSettings(page);
  const output = [...page.document.querySelectorAll('section')].find(
    (section) => section.querySelector('h3').textContent === 'Voice output',
  );
  const first = output.querySelector('.grid > div');
  assert.equal(first, cellOf(page, 'onDeviceOnly'));
  assert.ok(first.querySelector('[data-testid="voice-recognition-status"]'));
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

test('goes back to the defaults when another tab clears storage', async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL, settings: { autoSend: true, readReplies: true } });
  await openSettings(page);
  assert.equal(switchFor(page, 'autoSend').checked, true);

  page.window.localStorage.clear();
  page.window.dispatchEvent(new page.window.StorageEvent('storage', { key: null }));
  await flush();

  assert.equal(switchFor(page, 'autoSend').checked, false);
  assert.equal(switchFor(page, 'readReplies').checked, false);
  assert.equal(switchFor(page, 'listenAgain').checked, true);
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

// Canvas's sidebar links to app pages, as it renders them.
const appLink = (name, label) =>
  `<a data-testid="sidebar-canvas-extension-${name}-settings" href="/extensions/${name}/settings"><span><svg width="18" height="18" viewBox="0 0 24 24"><rect width="18" height="18" x="3" y="3" rx="2"></rect></svg></span><span>${label}</span></a>`;
const asideLinks = (page) => [...page.document.querySelectorAll('aside a')];

test("lists other apps' settings pages after Voice in Customize's menu", async (t) => {
  const page = setupPage(t, {
    url: SETTINGS_URL,
    body: appLink('openhands-app-extras', 'Extras') + appLink('openhands-app-voice', 'Voice'),
  });
  const host = fakeHost();
  await openSettings(page, host);

  const links = asideLinks(page);
  assert.deepEqual(links.map((link) => link.textContent), ['MCP Servers', 'Skills', 'Plugins', 'Apps', 'Voice', 'Extras']);
  const extras = links.at(-1);
  assert.equal(new URL(extras.href).pathname, '/extensions/openhands-app-extras/settings');
  assert.equal(extras.getAttribute('aria-current'), null);
  assert.equal(extras.querySelector('svg').getAttribute('width'), '16');
  assert.equal(extras.querySelector('svg').getAttribute('height'), '16');
  extras.click();
  assert.deepEqual(host.navigations, ['/extensions/openhands-app-extras/settings']);

  // Rendered again, Canvas's sidebar adds no second Extras, nor redraws it.
  page.document.body.insertAdjacentHTML('beforeend', appLink('openhands-app-extras', 'Extras'));
  await flush();
  assert.equal(asideLinks(page).length, 6);
  assert.equal(asideLinks(page).at(-1), extras);

  // Until its icon changes.
  for (const link of page.document.querySelectorAll('body > a')) {
    link.outerHTML = link.outerHTML.replace('rx="2"', 'rx="4"');
  }
  await flush();
  assert.equal(asideLinks(page).at(-1).querySelector('rect').getAttribute('rx'), '4');
});

test("lists nothing more in Customize's menu without other apps, until Canvas links one", async (t) => {
  const page = setupPage(t, { url: SETTINGS_URL, body: appLink('openhands-app-voice', 'Voice') });
  await openSettings(page);
  const labels = () => asideLinks(page).map((link) => link.textContent).slice(4);
  assert.deepEqual(labels(), ['Voice']);

  page.document.body.insertAdjacentHTML('beforeend', appLink('openhands-app-extras', 'Extras'));
  await flush();
  assert.deepEqual(labels(), ['Voice', 'Extras']);
});
