// The settings page and the switches it shows.

import { el, FOCUS_RING, HAS_FOCUS_RING, textButton } from './dom.js';
import { customizeLayout } from './customize.js';
import { STORAGE_KEY } from './storage.js';
import { settings, SWITCH_GROUPS, SWITCHES } from './settings.js';
import { speechProblem } from './audio.js';
import { recognitionStatus } from './recognition.js';
import { canvasProblems } from './compat.js';
import { automaticDetails, loadVoices, previewVoice, unlistedVoice, voiceGroups } from './speech.js';
import {
  isWebAddress,
  loadServerVoices,
  serverKey,
  serverProblem,
  serverVoices,
  setServerKey,
} from './speech-server.js';

// Class strings mirror Canvas's ToggleSwitchVisual (src/ui/toggle-switch.tsx)
// so the switch picks up the same compiled Tailwind styles. The checkbox it
// stands for says it's a switch, as Canvas's own do, and its hint is read out
// when it changes, e.g. to say why a switch turned itself back off.
const TRACK_CLASS =
  'relative inline-flex shrink-0 items-center rounded-full transition-colors duration-200 ease-in-out motion-reduce:transition-none h-5.5 w-10 border';
const TRACK_ON_CLASS = 'border-contrast bg-contrast';
const TRACK_OFF_CLASS = 'border-border bg-surface-raised';
const THUMB_CLASS =
  'inline-block rounded-full transition-transform duration-200 ease-in-out motion-reduce:transition-none size-4';
const THUMB_ON_CLASS = 'translate-x-5.25 rtl:-translate-x-5.25 bg-base-secondary';
const THUMB_OFF_CLASS = 'translate-x-0.5 rtl:-translate-x-0.5 bg-muted';

// Canvas's formControlFieldClassName (form-control-classes.ts), as its
// settings fields look.
const SELECT_CLASS =
  'h-9 min-h-9 rounded-lg border border-control bg-base-secondary transition-control-shell duration-75 motion-reduce:transition-none focus:border-contrast/40 dark:focus:border-contrast/40 focus:ring-1 focus:ring-contrast/20 focus:outline-none w-full max-w-xs min-w-0 px-3 text-sm text-contrast cursor-pointer';

// Rows as Canvas's settings cards lay them out: a setting's label and hint
// on the left, its control on the right, indented under the switches it
// needs. The hint is read out when it changes, e.g. to say why a switch
// turned itself back off.
const ROW_CLASS = 'flex min-w-0 items-start justify-between gap-4 px-4 py-3';
const HINT_CLASS = 'text-xs leading-relaxed text-tertiary-light';

function rowText(item, id) {
  const label = el('label', 'w-fit cursor-pointer text-sm text-contrast', item.label);
  label.htmlFor = id;
  const hint = el('p', HINT_CLASS, item.description);
  hint.id = `${id}-hint`;
  hint.setAttribute('aria-live', 'polite');
  const text = el('div', `flex min-w-0 flex-1 flex-col gap-1${item.needs ? ' pl-6' : ''}`, label, hint);
  return { text, hint };
}

// A choice as a dropdown, beside its label, or under it when paired.
function buildChoice(item, onChange) {
  const id = `voice-${item.key}`;
  const select = el(
    'select',
    SELECT_CLASS,
    ...item.options.map(([value, text]) => {
      const option = el('option', '', text);
      option.value = value;
      return option;
    }),
  );
  select.id = id;
  select.dataset.testid = `${id}-select`;
  select.value = settings[item.key];
  select.setAttribute('aria-describedby', `${id}-hint`);
  select.addEventListener('change', () => onChange({ ...settings, [item.key]: select.value }));
  const { text, hint } = rowText(item, id);
  const field = el('div', 'w-40 shrink-0', select);
  if (item.paired) text.insertBefore(field, hint);
  return { row: item.paired ? text : el('div', ROW_CLASS, text, field), control: select, hint };
}

// How long a picked voice waits before reading its sample, so arrowing
// through the list reads only the one you stop on.
const SAMPLE_DELAY_MS = 400;
let sampleTimer = 0;
const cancelSample = () => clearTimeout(sampleTimer);

// The speech server's voices, as the Voice setting lists them while it's
// picked, in one group, and what Automatic reads with.
function serverChoices() {
  const voices = serverVoices();
  const automatic = voices.length
    ? `The server's first voice: ${voices[0]}`
    : "The server's default voice, as it lists none";
  return {
    groups: voices.length ? [['Speech server', voices.map((name) => ({ name, label: name, details: '' }))]] : [],
    automatic: serverProblem() ? "Your browser's voices, until the server answers" : automatic,
    unlisted: (name) => ({ label: name, details: 'Not on this server' }),
  };
}

// The voice picked, as the Voice list shows it.
function pickedVoice(choices, name) {
  if (!name) return { label: 'Automatic', details: choices.automatic };
  for (const [, voices] of choices.groups) {
    const voice = voices.find((each) => each.name === name);
    if (voice) return voice;
  }
  return choices.unlisted(name);
}

// The voice picked, with a button reading a sample in it, above the
// browser's voices, or the speech server's, as a list to pick from, which
// opens on demand: each with its quality and whether it's online underneath,
// under their region, with Automatic first and a saved voice this device
// doesn't have kept as it is. Picking one saves it at once and, once you've
// settled on it, reads a sample in it.
function buildVoiceChoice(item, onChange, { open, onToggle }) {
  const choices = item.server
    ? serverChoices()
    : { groups: voiceGroups(), automatic: automaticDetails(), unlisted: unlistedVoice };
  const id = `voice-${item.key}`;
  const options = [];
  const option = (value, label, details) => {
    const input = el('input', 'mt-1 shrink-0 cursor-pointer');
    input.type = 'radio';
    input.name = id;
    input.dataset.testid = `${id}-radio`;
    input.value = value;
    input.checked = value === settings[item.key];
    options.push(input);
    const row = el(
      'label',
      `flex min-w-0 cursor-pointer items-start gap-3 rounded-md px-3 py-2 hover:bg-surface-raised ${HAS_FOCUS_RING}`,
      input,
      el(
        'span',
        'flex min-w-0 flex-col',
        el('span', 'truncate text-sm text-contrast', label),
        el('span', 'text-xs text-tertiary-light', details),
      ),
    );
    row.dataset.testid = `${id}-option`;
    return row;
  };
  const group = (title, ...rows) =>
    el(
      'fieldset',
      'flex min-w-0 flex-col gap-0.5',
      el('legend', 'px-3 pt-3 pb-1 text-xs font-semibold uppercase text-tertiary-light', title),
      ...rows,
    );
  const unlisted = (name) => {
    const { label, details } = choices.unlisted(name);
    return option(name, label, details);
  };
  const { groups } = choices;
  const saved = settings[item.key];
  const known = groups.some(([, voices]) => voices.some(({ name }) => name === saved));
  // Long lists scroll, as voices can number in the dozens.
  const box = el(
    'div',
    'flex min-w-0 max-w-2xl flex-col rounded-lg border border-control bg-base-secondary p-1',
    option('', 'Automatic', choices.automatic),
    ...(saved && !known ? [unlisted(saved)] : []),
    ...groups.map(([title, voices]) =>
      group(title, ...voices.map(({ name, label, details }) => option(name, label, details))),
    ),
  );
  box.style.maxHeight = '22rem';
  box.style.overflowY = 'auto';
  const list = el('fieldset', 'flex min-w-0 flex-col gap-2', el('legend', 'sr-only', item.label), box);
  list.dataset.testid = `${id}-list`;
  list.setAttribute('aria-describedby', `${id}-hint`);
  const picked = () => options.find((input) => input.checked)?.value ?? settings[item.key];

  const name = el('span', 'text-sm text-contrast');
  const details = el('span', HINT_CLASS);
  const current = el('p', 'flex min-w-0 flex-col', name, details);
  current.dataset.testid = `${id}-current`;
  const showPicked = () => {
    const voice = pickedVoice(choices, picked());
    name.textContent = voice.label;
    details.textContent = voice.details;
    for (const input of options) input.closest('label').classList.toggle('bg-tertiary', input.checked);
  };
  showPicked();
  list.addEventListener('change', () => {
    showPicked();
    onChange({ ...settings, [item.key]: picked() });
    cancelSample();
    sampleTimer = setTimeout(() => previewVoice(picked()), SAMPLE_DELAY_MS);
  });

  const summary = el('summary', `w-fit cursor-pointer list-none rounded-sm text-sm underline ${FOCUS_RING}`);
  summary.dataset.testid = `${id}-change`;
  const more = el('details', 'flex min-w-0 flex-col gap-2', summary, list);
  const label = () => (summary.textContent = more.open ? 'Hide voices' : 'Change voice');
  more.open = open;
  label();
  more.addEventListener('toggle', () => {
    label();
    onToggle(more.open);
  });
  const hint = el('p', HINT_CLASS, item.description);
  hint.id = `${id}-hint`;
  const preview = textButton('voice-preview', 'Preview', () => previewVoice(picked()));
  // Without speech, there's nothing to pick or hear.
  const problem = !item.server && speechProblem();
  if (problem) {
    list.disabled = true;
    more.hidden = true;
    preview.hidden = true;
    hint.textContent = problem;
  }
  const row = el(
    'div',
    'flex min-w-0 flex-col gap-3 px-4 py-3',
    el(
      'div',
      'flex min-w-0 items-start justify-between gap-4',
      el('div', 'flex min-w-0 flex-1 flex-col gap-1', el('span', 'text-sm text-contrast', item.label), current, hint),
      preview,
    ),
    more,
  );
  return { row };
}

// A text box under its label, saved as it changes.
function textField(id, label, value, onSave) {
  const input = el('input', SELECT_CLASS.replace(' cursor-pointer', ''));
  input.id = id;
  input.dataset.testid = id;
  input.value = value;
  input.addEventListener('change', () => onSave(input.value.trim()));
  const text = el('label', 'w-fit text-sm text-contrast', label);
  text.htmlFor = id;
  return [input, el('div', 'flex min-w-0 flex-col gap-2', text, input)];
}

// The speech server's address and API key, and why it can't be used, if
// it can't. An address that isn't a web one isn't saved. The key stays in
// this tab only.
function buildServerFields(item, onChange, onKey) {
  const id = `voice-${item.key}`;
  const [address, addressField] = textField(id, item.label, settings[item.key], (value) => {
    if (value && !isWebAddress(value)) {
      status.textContent = 'Enter the address with http:// or https://, e.g. http://localhost:8880/v1.';
      status.hidden = false;
      return;
    }
    onChange({ ...settings, [item.key]: value });
  });
  // Text rather than url, which keeps no caret for a redraw to put back.
  address.inputMode = 'url';
  address.spellcheck = false;
  address.placeholder = 'http://localhost:8880/v1';
  address.setAttribute('aria-describedby', `${id}-hint`);
  const [key, keyField] = textField(`${id}-key`, 'API key', serverKey(), (value) => {
    setServerKey(value);
    onKey();
  });
  key.type = 'password';
  key.autocomplete = 'off';
  const hint = el('p', HINT_CLASS, item.description);
  hint.id = `${id}-hint`;
  const status = el('p', 'text-xs leading-relaxed text-contrast', serverProblem() ?? '');
  status.dataset.testid = `${id}-status`;
  status.setAttribute('role', 'status');
  status.hidden = !serverProblem();
  return { row: el('div', 'flex min-w-0 flex-col gap-3 px-4 py-3', addressField, keyField, hint, status) };
}

function buildSwitch(item, onChange) {
  const id = `voice-${item.key}`;
  const { text, hint } = rowText(item, id);
  const toggle = document.createElement('label');
  toggle.className = `relative flex shrink-0 cursor-pointer items-center rounded-sm ${HAS_FOCUS_RING}`;
  toggle.innerHTML = `
    <input class="sr-only" type="checkbox" role="switch" id="${id}" data-testid="${id}-switch" aria-describedby="${id}-hint" />
    <span aria-hidden="true"><span></span></span>`;

  const input = toggle.querySelector('input');
  const track = input.nextElementSibling;
  const enable = item.enable ?? item.check;
  const render = () => {
    track.className = `${TRACK_CLASS} ${input.checked ? TRACK_ON_CLASS : TRACK_OFF_CLASS}`;
    track.firstElementChild.className = `${THUMB_CLASS} ${input.checked ? THUMB_ON_CLASS : THUMB_OFF_CLASS}`;
  };
  input.checked = settings[item.key];
  hint.textContent = (input.checked && item.check?.()) || item.description;
  render();
  input.addEventListener('change', async () => {
    const problem = input.checked && enable ? await enable() : null;
    // Reset, or another tab, rebuilt the switches while the browser asked.
    if (!toggle.isConnected) return;
    if (problem) input.checked = false;
    hint.textContent = problem ?? item.description;
    render();
    onChange({ ...settings, [item.key]: input.checked });
  });
  return { row: el('div', ROW_CLASS, text, toggle), control: input, hint };
}

// A setting greyed out, saying what to turn on, while a switch it needs is
// off.
const labelOf = (key) => SWITCHES.find((item) => item.key === key).label;
function showNeeds({ item, row, control, hint }) {
  const missing = item.needs.filter((key) => !settings[key]);
  control.disabled = missing.length > 0;
  row.classList.toggle('opacity-60', missing.length > 0);
  const text = missing.length
    ? `Turn on ${new Intl.ListFormat('en', { type: 'conjunction' }).format(missing.map(labelOf))} to use this.`
    : item.description;
  if (hint.textContent !== text) hint.textContent = text;
}

// What Send when the mic stops and Read replies aloud do together.
function voiceChatSummary() {
  if (settings.autoSend && settings.readReplies) {
    return 'Speak, and Canvas sends it, reads the reply aloud, then listens again.';
  }
  if (settings.autoSend) return 'Speak, and Canvas sends it.';
  if (settings.readReplies) return 'Speak, check it and send it yourself, then hear the reply.';
  return '';
}

// What happens to what you say to Canvas's mic while Keep voice on this
// device is on, found out after it's drawn, with a button to download the
// language when the browser can recognise it on this device once it has.
function recognitionNote() {
  const text = el('p', 'text-xs leading-relaxed text-tertiary-light');
  text.dataset.testid = 'voice-recognition-status';
  text.setAttribute('aria-live', 'polite');
  const note = el('div', 'flex min-w-0 flex-col gap-2', text);
  async function show() {
    const { text: status, install } = await recognitionStatus();
    text.textContent = status;
    note.querySelector('button')?.remove();
    if (!install) return;
    const button = textButton('voice-recognition-install', 'Download', async () => {
      button.disabled = true;
      text.textContent = 'Downloading…';
      await Promise.resolve(install()).catch(() => {});
      show();
    });
    note.append(button);
  }
  show();
  return note;
}

// A warning that this version of Canvas may not be supported, naming the
// parts of it the app couldn't find, when there are any.
function canvasWarning() {
  const missing = canvasProblems();
  if (!missing.length) return [];
  const names = new Intl.ListFormat('en', { type: 'conjunction' }).format(missing);
  const warning = el(
    'p',
    'rounded-lg border border-status-error/40 px-4 py-3 text-sm text-contrast',
    `This version of Canvas may not be supported: Voice couldn't find its ${names} the last time it looked, so features that need ${missing.length > 1 ? 'them' : 'it'} may not work.`,
  );
  warning.dataset.testid = 'voice-canvas-warning';
  warning.setAttribute('role', 'status');
  return [warning];
}

// The app's settings page, as declared in canvas-extension.json, which Canvas
// serves under /extensions/<app name>/ and the app links from Customize's
// menu: the settings in a card for each group, and a button putting every
// one back, which offers to undo that. Settings changed in another tab, and
// voices the browser finds, redraw it.
export function settingsPage(host, onChange) {
  let list = null;
  let actions = null;
  // The settings greyed out while a switch they need is off, and what Send
  // when the mic stops and Read replies aloud do together.
  let dependents = [];
  let summary = null;
  // Whether the Voice list is open, kept as the page redraws.
  let voicesOpen = false;
  // The settings and speech server's key before Reset, until you undo it or
  // change one.
  let beforeReset = null;
  let keyBeforeReset = '';

  // The voices listed depend on Keep voice on this device, and Read with
  // and the speech server, as last drawn.
  let drawn = null;
  const drawnFor = () =>
    [settings.onDeviceOnly, settings.readWith, settings.speechServer].join('\n');

  // The speech server's voices, asked for again with force, e.g. with a new
  // key, then drawn.
  const loadServer = (options) =>
    loadServerVoices(options).then(() => {
      if (list) render();
    });

  const change = (next) => {
    beforeReset = null;
    onChange(next);
    showActions();
  };

  // Reset settings, and after it, that it's done, and Undo.
  function showActions() {
    if (!actions) return;
    const [reset] = actions.children;
    if (!beforeReset) {
      actions.replaceChildren(reset);
      return;
    }
    const status = el('span', 'text-sm text-tertiary-light', 'Every setting is back to its default.');
    status.setAttribute('role', 'status');
    const undo = textButton('voice-undo-reset', 'Undo', () => {
      setServerKey(keyBeforeReset);
      change(beforeReset);
      render();
      reset.focus();
    });
    actions.replaceChildren(reset, status, undo);
  }

  function showDependents() {
    dependents.forEach(showNeeds);
    if (!summary) return;
    // Only there when there's something to say, as the card puts a line
    // between its rows.
    summary.text.textContent = voiceChatSummary();
    if (!summary.text.textContent) summary.text.remove();
    else if (!summary.text.isConnected) summary.card.append(summary.text);
  }

  // Redraws the page, keeping focus where it was, e.g. on a switch just
  // turned, or on a voice, whose radios share a test id and differ by value.
  // A sample still waiting to be read is dropped. A text box keeps what's
  // being typed in it, which is only saved once it changes.
  function render() {
    if (!list) return;
    cancelSample();
    drawn = drawnFor();
    const active = document.activeElement;
    const focused = list.contains(active) && active.dataset.testid;
    const typing = focused && active.matches('input:not([type="radio"], [type="checkbox"])');
    const { value, selectionStart, selectionEnd } = active ?? {};
    dependents = [];
    summary = null;
    const build = (item) => {
      if (item.text) return buildServerFields(item, change, () => loadServer({ force: true }));
      if (item.voices) {
        return buildVoiceChoice(item, change, { open: voicesOpen, onToggle: (open) => (voicesOpen = open) });
      }
      const built = (item.options ? buildChoice : buildSwitch)(item, change);
      if (item.needs) dependents.push({ item, ...built });
      return built;
    };
    const cards = SWITCH_GROUPS.map((group) => {
      const rows = [];
      let pair = null;
      for (const item of SWITCHES.filter((each) => each.group === group && (each.shown?.() ?? true))) {
        const { row } = build(item);
        if (!item.paired) {
          rows.push(row);
          pair = null;
        } else if (pair) {
          pair.append(row);
        } else {
          pair = el('div', 'grid min-w-0 gap-4 px-4 py-3 sm:grid-cols-2', row);
          rows.push(pair);
        }
        if (item.key === 'onDeviceOnly' && settings.onDeviceOnly) {
          rows.push(el('div', 'px-4 py-3', recognitionNote()));
        }
      }
      const card = el('div', 'flex min-w-0 flex-col divide-y divide-border rounded-xl border border-border', ...rows);
      if (group === 'Voice chat') {
        summary = { card, text: el('p', `${HINT_CLASS} px-4 py-3`) };
        summary.text.dataset.testid = 'voice-chat-summary';
      }
      return el(
        'section',
        'flex min-w-0 flex-col gap-3',
        el('h3', 'text-base font-semibold text-foreground', group),
        card,
      );
    });
    list.replaceChildren(...canvasWarning(), ...cards);
    showDependents();
    if (!focused) return;
    const matches = [...list.querySelectorAll(`[data-testid="${focused}"]`)];
    const match = matches.find((match) => match.value === active.value) ?? matches[0];
    match?.focus();
    if (typing && match) {
      match.value = value;
      match.setSelectionRange(selectionStart, selectionEnd);
    }
  }

  function mount({ container }) {
    const own = el('div', 'flex min-w-0 flex-col gap-8');
    const mine = el(
      'div',
      'flex flex-wrap items-center gap-3',
      textButton('voice-reset-settings', 'Reset settings', () => {
        const before = settings;
        keyBeforeReset = serverKey();
        setServerKey('');
        change(null);
        beforeReset = before;
        render();
        showActions();
      }),
    );
    const header = el(
      'div',
      'min-w-0 space-y-1',
      el(
        'div',
        'flex min-w-0 flex-wrap items-center justify-between gap-3',
        el('h2', 'text-xl font-semibold leading-6 text-foreground', 'Voice'),
        mine,
      ),
      el(
        'p',
        'max-w-2xl text-sm text-tertiary-light',
        "Talk with the agent and hear its replies, with your browser's voices or a speech server of your own. Settings are kept in this browser.",
      ),
    );
    const root = customizeLayout(host, header, own);
    list = own;
    actions = mine;
    render();
    container.append(root);
    loadVoices().then(() => {
      if (list === own) render();
    });
    loadServer({ force: true });
    // Canvas may clean up a mount after the next one has started.
    return () => {
      if (list === own) {
        list = null;
        actions = null;
      }
      cancelSample();
      root.remove();
    };
  }

  return {
    mount,
    refresh() {
      if (drawnFor() !== drawn) {
        render();
        loadServer();
      } else showDependents();
    },
    onStorage(key) {
      if (key === STORAGE_KEY) render();
    },
    dispose: cancelSample,
    voicesFound: render,
  };
}
