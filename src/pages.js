// The settings page and the switches it shows.

import { el, HAS_FOCUS_RING, textButton } from './dom.js';
import { customizeLayout, listOtherApps } from './customize.js';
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
// settings fields look, dimmed while disabled.
const SELECT_CLASS =
  'h-9 min-h-9 rounded-lg border border-border bg-base-secondary transition-[background-color,border-color,box-shadow,opacity] duration-75 motion-reduce:transition-none focus:border-contrast/40 focus:ring-1 focus:ring-contrast/20 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 w-full min-w-0 px-3 text-sm text-contrast cursor-pointer';

// Settings as Canvas's settings pages (Verification, Agent Context) lay them
// out: each a row of its label and control over its hint, in a grid of two
// columns on wide screens. The hint is read out when it changes, e.g. to say
// why a switch turned itself back off.
const GRID_CLASS = 'grid min-w-0 gap-4 xl:grid-cols-2';
const ROW_CLASS = 'flex min-w-0 flex-col gap-1.5';
const HINT_CLASS = 'font-normal text-tertiary-alt text-xs leading-5';
// A switch's label, as Canvas's SettingsSwitch draws it: only the switch and
// its text, with the focus ring around both.
const SWITCH_LABEL_CLASS = `flex cursor-pointer items-center gap-2 rounded-sm ${HAS_FOCUS_RING} w-fit`;

function rowHint(item, id) {
  const hint = el('p', HINT_CLASS, item.description);
  hint.id = `${id}-hint`;
  hint.setAttribute('aria-live', 'polite');
  return hint;
}

// A setting's name, as Canvas's settings fields show it.
const labelText = (text) => el('div', 'flex items-center gap-1', el('span', 'text-sm', text));

// A choice as a dropdown under its label, and paired ones side by side.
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
  const hint = rowHint(item, id);
  const label = el('label', 'flex min-w-0 w-full flex-col gap-2.5', labelText(item.label), select);
  return { row: el('div', ROW_CLASS, label, hint) };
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
    // One saved for another server isn't read with, but kept for it.
    unlisted: (name) => ({
      label: name,
      details: voices.length ? 'Not on this server, so Automatic reads instead' : 'Not listed by this server',
    }),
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
// browser's voices, or the speech server's, as a list to pick from: each
// with its quality and whether it's online underneath, under their region,
// with Automatic first and a saved voice this device doesn't have kept as it
// is. Picking one saves it at once and, once you've settled on it, reads a
// sample in it. reveal() scrolls the list to the voice picked, once it's on
// the page.
function buildVoiceChoice(item, onChange) {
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
    'relative flex min-w-0 flex-col rounded-lg border border-border bg-base-secondary p-1',
    option('', 'Automatic', choices.automatic),
    ...(saved && !known ? [unlisted(saved)] : []),
    ...groups.map(([title, voices]) =>
      group(title, ...voices.map(({ name, label, details }) => option(name, label, details))),
    ),
  );
  box.style.maxHeight = '22rem';
  box.style.overflowY = 'auto';
  const list = el('fieldset', 'flex min-w-0 flex-col gap-2 pt-1', el('legend', 'sr-only', item.label), box);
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

  const hint = rowHint(item, id);
  const preview = textButton('voice-preview', 'Preview', () => previewVoice(picked()));
  // Without speech, there's nothing to pick or hear.
  const problem = !item.server && speechProblem();
  if (problem) {
    list.disabled = true;
    list.hidden = true;
    preview.hidden = true;
    hint.textContent = problem;
  }
  const row = el(
    'div',
    ROW_CLASS,
    el(
      'div',
      'flex min-w-0 items-start justify-between gap-4',
      el('div', 'flex min-w-0 flex-col gap-1.5', labelText(item.label), current),
      preview,
    ),
    hint,
    list,
  );
  const reveal = () => {
    const chosen = options.find((input) => input.checked)?.closest('label');
    if (chosen) box.scrollTop = chosen.offsetTop - (box.clientHeight - chosen.offsetHeight) / 2;
  };
  return { row, reveal };
}

// A text box under its label, saved as it changes, as Canvas's settings
// fields look.
function textField(id, label, value, onSave) {
  const input = el('input', SELECT_CLASS.replace(' cursor-pointer', ''));
  input.id = id;
  input.dataset.testid = id;
  input.value = value;
  input.addEventListener('change', () => onSave(input.value.trim()));
  return [input, el('label', 'flex min-w-0 w-full flex-col gap-2.5', labelText(label), input)];
}

// The speech server's address, model and API key, and why it can't be
// used, if it can't. An address that isn't a web one isn't saved. The key
// stays in this tab only.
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
  const [model, modelField] = textField('voice-serverModel', 'Model', settings.serverModel, (value) =>
    onChange({ ...settings, serverModel: value }),
  );
  model.spellcheck = false;
  model.placeholder = 'tts-1';
  const [key, keyField] = textField(`${id}-key`, 'API key', serverKey(), (value) => {
    setServerKey(value);
    onKey();
  });
  key.type = 'password';
  // Rather than off, which password managers pass over for a password.
  key.autocomplete = 'new-password';
  const hint = rowHint(item, id);
  const status = el('p', 'text-xs leading-5 text-contrast', serverProblem() ?? '');
  status.dataset.testid = `${id}-status`;
  status.setAttribute('role', 'status');
  status.hidden = !serverProblem();
  const fields = el('div', 'flex min-w-0 flex-col gap-4', addressField, modelField, keyField);
  return { row: el('div', ROW_CLASS, fields, hint, status) };
}

// A switch with its label beside it, and its hint under the label's text.
function buildSwitch(item, onChange) {
  const id = `voice-${item.key}`;
  const hint = rowHint(item, id);
  const toggle = document.createElement('label');
  toggle.className = SWITCH_LABEL_CLASS;
  toggle.innerHTML = `
    <input class="sr-only" type="checkbox" role="switch" id="${id}" data-testid="${id}-switch" aria-describedby="${id}-hint" />
    <span aria-hidden="true"><span></span></span>`;
  toggle.append(labelText(item.label));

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
  return { row: el('div', ROW_CLASS, toggle, el('div', 'pl-12', hint)) };
}

// A setting is hidden while a switch it needs is off, keeping its value,
// and shown again once they're all on. A hidden cell takes no place in the
// grid, so the settings after it close up.
function showNeeds({ item, cell }) {
  cell.hidden = !item.needs.every((key) => settings[key]);
}

// A subgroup, under its heading, is hidden while all of its settings are.
function showSubgroup({ box, cells }) {
  box.hidden = cells.every((cell) => cell.hidden);
}

// A subgroup of a group's settings, such as Voice commands, across both of
// its columns: under a smaller heading, with a grid of its own.
function subgroupBox(title) {
  const id = `voice-${title.toLowerCase().replace(/\W+/g, '-')}`;
  const heading = el('h4', 'text-base font-medium', title);
  heading.id = `${id}-heading`;
  const grid = el('div', GRID_CLASS);
  const box = el('div', 'flex min-w-0 flex-col gap-4 pt-2 xl:col-span-2', heading, grid);
  box.dataset.testid = id;
  box.setAttribute('role', 'group');
  box.setAttribute('aria-labelledby', heading.id);
  return { box, grid, cells: [] };
}

// What happens to what you say to Canvas's mic while Keep voice on this
// device is on, found out after it's drawn, with a button to download the
// language when the browser can recognise it on this device once it has.
function recognitionNote() {
  const text = el('p', HINT_CLASS);
  text.dataset.testid = 'voice-recognition-status';
  text.setAttribute('aria-live', 'polite');
  const note = el('div', 'flex min-w-0 flex-col gap-2 pt-1.5', text);
  async function show() {
    const { text: status, install } = await recognitionStatus();
    text.textContent = status;
    note.querySelector('button')?.remove();
    if (!install) return;
    const button = textButton('voice-recognition-install', 'Download', async () => {
      button.disabled = true;
      text.textContent = 'Downloading…';
      await Promise.resolve().then(install).catch(() => {});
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
// menu: the settings under a heading for each group, and a button putting
// every one back, which offers to undo that. Settings changed in another
// tab, and voices the browser finds, redraw it.
export function settingsPage(host, onChange) {
  let list = null;
  let actions = null;
  // The page's layout, whose Customize menu lists other apps' pages too.
  let layout = null;
  // The settings hidden while a switch they need is off, and the subgroups
  // they're in, and the Voice list's way to scroll to the voice picked.
  let dependents = [];
  let subgroups = [];
  let reveal = null;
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

  const showDependents = () => {
    dependents.forEach(showNeeds);
    subgroups.forEach(showSubgroup);
  };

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
    subgroups = [];
    reveal = null;
    const build = (item) => {
      if (item.text) return buildServerFields(item, change, () => loadServer({ force: true }));
      if (item.voices) return ({ reveal } = buildVoiceChoice(item, change));
      return (item.options ? buildChoice : buildSwitch)(item, change);
    };
    const sections = SWITCH_GROUPS.map((group) => {
      const rows = [];
      const boxes = new Map();
      let pair = null;
      for (const item of SWITCHES.filter((each) => each.group === group && (each.shown?.() ?? true))) {
        const { row } = build(item);
        // Each in a cell, as Canvas's are, a wide one across both, but a
        // paired one is hidden on its own, in its pair's cell.
        const cell =
          item.subgroup || !item.paired
            ? el('div', item.wide ? 'min-w-0 xl:col-span-2' : 'min-w-0', row)
            : row;
        if (item.subgroup) {
          if (!boxes.has(item.subgroup)) {
            const sub = subgroupBox(item.subgroup);
            boxes.set(item.subgroup, sub);
            subgroups.push(sub);
            rows.push(sub.box);
          }
          const sub = boxes.get(item.subgroup);
          sub.grid.append(cell);
          sub.cells.push(cell);
          pair = null;
        } else if (!item.paired) {
          rows.push(cell);
          pair = null;
        } else if (pair) {
          pair.append(row);
        } else {
          pair = el('div', 'grid min-w-0 gap-4 sm:grid-cols-2 xl:col-span-2', row);
          rows.push(pair);
        }
        if (item.needs) dependents.push({ item, cell });
        if (item.key === 'onDeviceOnly' && settings.onDeviceOnly) {
          row.lastElementChild.append(recognitionNote());
        }
      }
      const heading = el('h3', 'text-lg font-medium', group);
      return el('section', 'flex min-w-0 flex-col gap-4', heading, el('div', GRID_CLASS, ...rows));
    });
    list.replaceChildren(...canvasWarning(), ...sections);
    reveal?.();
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
    // Headed as Canvas's settings screens are.
    const header = el(
      'header',
      'min-w-0 space-y-1',
      el(
        'div',
        'flex min-w-0 flex-wrap items-center justify-between gap-3',
        el('h2', 'text-xl font-medium leading-6 -tracking-[0.02em] text-contrast', 'Voice'),
        mine,
      ),
      el(
        'p',
        'max-w-2xl text-sm leading-5 text-tertiary-light',
        "Talk with the agent and hear its replies, with your browser's voices or a speech server of your own. Settings are kept in this browser.",
      ),
    );
    const root = customizeLayout(host, header, own);
    list = own;
    actions = mine;
    layout = root;
    render();
    listOtherApps(host, root);
    container.append(root);
    reveal?.();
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
      if (layout === root) layout = null;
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
    // Also when another tab clears storage.
    onStorage(key) {
      if (key === STORAGE_KEY || key === null) render();
    },
    onDomChange() {
      if (layout) listOtherApps(host, layout);
    },
    dispose: cancelSample,
    voicesFound: render,
  };
}
