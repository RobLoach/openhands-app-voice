// The settings: each feature's switch, kept in localStorage.

import { readJson, STORAGE_KEY, writeJson } from './storage.js';
import { requestMic, speechProblem } from './audio.js';

// Whether Speech server is picked, with an address.
export const usingServer = () => settings.readWith === 'server' && !!settings.speechServer.trim();

// Why nothing can be read aloud: there's no speech server picked, and the
// browser can't.
export const readingProblem = () => (usingServer() ? null : speechProblem());

// A switch with options is a choice between them instead, starting at its
// default, one with voices a choice of the browser's voices, by name, or the
// speech server's, with server, and one with text a box to type in. shown()
// says whether the settings page shows it now.
// check() says why a switch can't work, e.g. after a permission was revoked;
// enable(), which defaults to check(), may also ask the browser for what it
// needs. needs lists the switches it does nothing without, and paired
// choices share a row. The settings page lists them under their group, in
// this order.
export const SWITCH_GROUPS = ['Voice chat', 'Mic', 'Reading aloud', 'Privacy'];
export const SWITCHES = [
  {
    key: 'autoSend',
    group: 'Voice chat',
    label: 'Send when the mic stops',
    description: 'Send what you say once the mic stops. Say "stop", "repeat" or "new chat" instead to control the agent.',
    check: readingProblem,
  },
  {
    key: 'readReplies',
    group: 'Voice chat',
    label: 'Read replies aloud',
    description: "Read the agent's reply after a message you spoke.",
    check: readingProblem,
  },
  {
    key: 'listeningChime',
    group: 'Voice chat',
    label: 'Listening chime',
    description: 'Chime when Canvas listens again, so you know when to talk.',
    needs: ['autoSend', 'readReplies'],
  },
  {
    key: 'handsFree',
    group: 'Mic',
    label: 'Hands-free',
    description: 'Stop the mic once you stop talking.',
    enable: requestMic,
  },
  {
    key: 'pauseBeforeSending',
    group: 'Mic',
    label: 'Pause before sending',
    description: 'How long Hands-free waits after you stop talking.',
    needs: ['handsFree'],
    // Choices as [value, label, the pause in ms].
    options: [
      ['short', 'Short (1.5 s)', 1500],
      ['medium', 'Medium (3 s)', 3000],
      ['long', 'Long (5 s)', 5000],
    ],
    default: 'medium',
  },
  {
    key: 'keyboardShortcut',
    group: 'Mic',
    label: 'Keyboard shortcut',
    description: "Alt+V starts or stops Canvas's mic, from the message box too.",
  },
  {
    key: 'readAloud',
    group: 'Reading aloud',
    label: 'Read aloud buttons',
    description: "Add a button to the agent's messages that reads them aloud.",
    check: readingProblem,
  },
  {
    key: 'readWith',
    group: 'Reading aloud',
    label: 'Read with',
    description: "Your browser's voices, or a speech server of your own, which keeps what's read on your network.",
    options: [
      ['browser', 'Browser'],
      ['server', 'Speech server'],
    ],
    default: 'browser',
  },
  {
    key: 'speechServer',
    group: 'Reading aloud',
    label: 'Speech server',
    description: 'Its address, e.g. http://localhost:8880/v1, and API key, kept in this tab only.',
    text: true,
    default: '',
    shown: () => settings.readWith === 'server',
  },
  {
    key: 'voice',
    group: 'Reading aloud',
    label: 'Voice',
    description: 'Online voices send what they read to Google or Microsoft.',
    voices: true,
    default: '',
    shown: () => settings.readWith !== 'server',
  },
  {
    key: 'serverVoice',
    group: 'Reading aloud',
    label: 'Voice',
    description: "Which of your speech server's voices reads aloud.",
    voices: true,
    server: true,
    default: '',
    shown: () => settings.readWith === 'server',
  },
  {
    key: 'readingSpeed',
    group: 'Reading aloud',
    label: 'Reading speed',
    description: 'How fast replies and messages are read.',
    paired: true,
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
    description: "Of replies, messages and the chime, as part of your device's.",
    paired: true,
    // Choices as [value, label, the volume].
    options: [
      ['0.25', '25%', 0.25],
      ['0.5', '50%', 0.5],
      ['0.75', '75%', 0.75],
      ['1', '100%', 1],
    ],
    default: '1',
  },
  {
    key: 'onDeviceOnly',
    group: 'Privacy',
    label: 'Keep voice on this device',
    description: 'Only read aloud and recognise what you say on this device, so neither goes to Google or Microsoft.',
    default: true,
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
        : typeof value === (item.voices || item.text ? 'string' : 'boolean');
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
