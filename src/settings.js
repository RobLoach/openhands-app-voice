// The settings: each feature's switch, kept in localStorage.

import { readJson, STORAGE_KEY, writeJson } from './storage.js';
import { requestMic, speechProblem } from './audio.js';

// A switch with options is a choice between them instead, starting at its
// default, and one with voices a choice of the browser's voices, by name.
// check() says why a switch can't work, e.g. after a permission was revoked;
// enable(), which defaults to check(), may also ask the browser for what it
// needs. The settings page lists them under their group, in this order.
export const SWITCH_GROUPS = ['Talking', 'Reading aloud'];
export const SWITCHES = [
  {
    key: 'autoSend',
    group: 'Talking',
    label: 'Send when the mic stops',
    description:
      'Send what you say as soon as the mic stops. Say "stop", "repeat" or "new chat" to control the agent.',
    check: speechProblem,
  },
  {
    key: 'readReplies',
    group: 'Talking',
    label: 'Read replies aloud',
    description:
      "Read the agent's reply aloud after a message you spoke. With both on, Canvas listens again after reading.",
    check: speechProblem,
  },
  {
    key: 'handsFree',
    group: 'Talking',
    label: 'Hands-free',
    description: 'Stop the mic once you stop talking, so you never have to tap it.',
    enable: requestMic,
  },
  {
    key: 'pauseBeforeSending',
    group: 'Talking',
    label: 'Pause before sending',
    description: 'How long Hands-free waits after you stop talking.',
    // Choices as [value, label, the pause in ms].
    options: [
      ['short', 'Short (1.5 s)', 1500],
      ['medium', 'Medium (3 s)', 3000],
      ['long', 'Long (5 s)', 5000],
    ],
    default: 'medium',
  },
  {
    key: 'listeningChime',
    group: 'Talking',
    label: 'Listening chime',
    description: 'Play a short chime when Canvas listens again after reading a reply, so you know when to talk.',
  },
  {
    key: 'keyboardShortcut',
    group: 'Talking',
    label: 'Keyboard shortcut',
    description: "Press Alt+V to start or stop Canvas's mic, from the message box too.",
  },
  {
    key: 'readAloud',
    group: 'Reading aloud',
    label: 'Read aloud buttons',
    description: "Add a button to the agent's messages that reads them aloud.",
    check: speechProblem,
  },
  {
    key: 'onDeviceOnly',
    group: 'Reading aloud',
    label: 'Keep voice on this device',
    description:
      "Only read aloud with voices that run on this device, and only recognise what you say to Canvas's mic on it, so neither goes to Google or Microsoft.",
    default: true,
  },
  {
    key: 'voice',
    group: 'Reading aloud',
    label: 'Voice',
    description:
      "Which of your browser's English voices reads aloud. Voices marked online send what they read to Google or Microsoft.",
    voices: true,
    default: '',
  },
  {
    key: 'readingSpeed',
    group: 'Reading aloud',
    label: 'Reading speed',
    description: 'How fast replies and messages are read.',
    // Choices as [value, label, the speech rate].
    options: [
      ['0.75', '0.75×', 0.75],
      ['1', '1×', 1],
      ['1.25', '1.25×', 1.25],
      ['1.5', '1.5×', 1.5],
      ['1.75', '1.75×', 1.75],
      ['2', '2×', 2],
    ],
    default: '1',
  },
  {
    key: 'volume',
    group: 'Reading aloud',
    label: 'Volume',
    description: "How loud replies, messages and the listening chime are, as part of your device's volume.",
    // Choices as [value, label, the volume].
    options: [
      ['0.25', '25%', 0.25],
      ['0.5', '50%', 0.5],
      ['0.75', '75%', 0.75],
      ['1', '100%', 1],
    ],
    default: '1',
  },
];
const DEFAULT_SETTINGS = Object.fromEntries(
  SWITCHES.map((item) => [item.key, item.default ?? false]),
);

export let settings = DEFAULT_SETTINGS;

// Each switch's stored value, or its default where there's none, or it's
// not one of its choices. Voice chat was Send when the mic stops and Read
// replies aloud as one switch.
export function loadSettings() {
  let stored = readJson(STORAGE_KEY, {});
  if (stored?.voiceChat === true) stored = { autoSend: true, readReplies: true, ...stored };
  settings = Object.fromEntries(
    SWITCHES.map((item) => {
      const value = stored?.[item.key];
      const valid = item.options
        ? item.options.some(([option]) => option === value)
        : typeof value === (item.voices ? 'string' : 'boolean');
      return [item.key, valid ? value : DEFAULT_SETTINGS[item.key]];
    }),
  );
}

// A choice's value, e.g. Reading speed's rate.
export const chosen = (key) =>
  SWITCHES.find((item) => item.key === key).options.find(([value]) => value === settings[key])?.[2] ?? 1;

// Saves the settings, or with none, removes them, turning every feature off.
export function saveSettings(next) {
  settings = next ?? DEFAULT_SETTINGS;
  writeJson(STORAGE_KEY, next ?? null);
}
