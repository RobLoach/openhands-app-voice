// The settings: each feature's switch, kept in localStorage.

import { readJson, STORAGE_KEY, writeJson } from './storage.js';
import { requestMic, speechProblem } from './audio.js';

// Whether Speech server is picked, with an address.
export const usingServer = () => settings.readWith === 'server' && !!settings.speechServer.trim();

// Why nothing can be read aloud: there's no speech server picked, and the
// browser can't, or has no voice it may read with, which speech.js says, as
// it finds the voices.
let voiceProblem = () => null;
export const setVoiceProblem = (problem) => (voiceProblem = problem);
export const readingProblem = () => (usingServer() ? null : speechProblem() || voiceProblem());

// A switch with options is a choice between them instead, starting at its
// default, one with voices a choice of the browser's voices, by name, or the
// speech server's, with server, and one with text a box to type in. shown()
// says whether the settings page shows it now.
// check() says why a switch can't work, e.g. after a permission was revoked;
// enable(), which defaults to check(), may also ask the browser for what it
// needs. needs lists the switches it does nothing without, and the settings
// page hides it until they're all on. Paired choices share a row, and a wide
// one has a row to itself. The settings page lists them under their group,
// in this order, two to a row on wide screens, and those with a subgroup
// under its own smaller heading, after the group's others.
export const SWITCH_GROUPS = ['Voice input', 'Voice output'];
export const SWITCHES = [
  {
    key: 'keyboardShortcut',
    group: 'Voice input',
    wide: true,
    label: 'Keyboard shortcut',
    description: "Alt+V starts or stops Canvas's mic, from the message box too.",
  },
  {
    key: 'handsFree',
    group: 'Voice input',
    label: 'Stop the mic when I pause',
    description: "You don't need to press the mic again. It turns off after you stop talking.",
    enable: requestMic,
  },
  {
    key: 'pauseBeforeSending',
    group: 'Voice input',
    label: 'Pause length',
    description: 'How long to wait before the mic stops.',
    needs: ['handsFree'],
    // Choices as [value, label, the pause in ms]. Short, medium and long
    // keep the values they were first saved as.
    options: [
      ['1s', '1 second', 1000],
      ['short', '1.5 seconds', 1500],
      ['2s', '2 seconds', 2000],
      ['medium', '3 seconds', 3000],
      ['4s', '4 seconds', 4000],
      ['long', '5 seconds', 5000],
    ],
    default: 'medium',
  },
  {
    key: 'autoSend',
    group: 'Voice input',
    label: 'Send when the mic stops',
    description: "Send what you say once the mic stops, unless it's a voice command.",
    check: readingProblem,
  },
  {
    key: 'listenAgain',
    group: 'Voice input',
    label: 'Listen again after a reply',
    description: 'Turn the mic back on once the agent replies.',
    needs: ['autoSend'],
    default: true,
  },
  {
    key: 'listeningChime',
    group: 'Voice input',
    label: 'Listening chime',
    description: 'Chime when Canvas listens again, so you know when to talk.',
    needs: ['autoSend', 'listenAgain'],
  },
  // The spoken commands, each of which is sent as a message while it's off,
  // and Confirm actions, which answers the agent asking you to confirm one,
  // as [key, label, description, whether it's on at first]. Delete chat is
  // off at first, as it deletes, while Archive chat can be undone.
  ...[
    ['commandStop', 'Stop', 'Say "stop" to stop the agent.', true],
    ['commandCancel', 'Never mind', 'Say "never mind" to drop what you said.', true],
    ['commandRepeat', 'Repeat', 'Say "repeat" to hear the last reply again.', true],
    ['commandNewChat', 'New chat', 'Say "new chat" to start a new conversation.', true],
    ['commandNextChat', 'Next chat', 'Say "next chat" to open the next conversation.', true],
    ['commandPreviousChat', 'Previous chat', 'Say "previous chat" to open the previous conversation.', true],
    ['commandConfirm', 'Confirm actions', 'Say "yes" or "no" when the agent asks to confirm.', true],
    ['commandArchiveChat', 'Archive chat', 'Say "archive chat" to archive this conversation.', true],
    ['commandDeleteChat', 'Delete chat', 'Say "delete chat" to delete this conversation.', false],
  ].map(([key, label, description, on]) => ({
    key,
    group: 'Voice input',
    subgroup: 'Voice commands',
    label,
    description,
    needs: ['autoSend'],
    default: on,
  })),
  {
    key: 'onDeviceOnly',
    group: 'Voice output',
    wide: true,
    label: 'Keep voice on this device',
    description: 'Only read aloud and recognise what you say on this device, so neither goes to Google or Microsoft.',
    default: true,
  },
  {
    key: 'readReplies',
    group: 'Voice output',
    label: 'Read replies aloud',
    description: "Read the agent's reply after a message you spoke.",
    check: readingProblem,
  },
  {
    key: 'talkOver',
    group: 'Voice output',
    label: 'Talk over replies',
    description: 'Start talking while a reply is read to stop it and listen. Best with headphones.',
    needs: ['readReplies'],
    enable: requestMic,
  },
  {
    key: 'readAloud',
    group: 'Voice output',
    label: 'Read aloud buttons',
    description: "Add a button to the agent's messages that reads them aloud.",
    check: readingProblem,
  },
  {
    key: 'readWith',
    group: 'Voice output',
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
    group: 'Voice output',
    label: 'Speech server',
    description:
      "Its address, e.g. http://localhost:8880/v1, the model it reads with, if not OpenAI's tts-1, and API key, kept in this tab only.",
    text: true,
    default: '',
    shown: () => settings.readWith === 'server',
  },
  // The speech server's model, on its row, as Speech server.
  {
    key: 'serverModel',
    group: 'Voice output',
    label: 'Model',
    text: true,
    default: '',
    shown: () => false,
  },
  {
    key: 'voice',
    group: 'Voice output',
    wide: true,
    label: 'Voice',
    description: 'Online voices send what they read to Google or Microsoft.',
    voices: true,
    default: '',
    shown: () => settings.readWith !== 'server',
  },
  {
    key: 'serverVoice',
    group: 'Voice output',
    wide: true,
    label: 'Voice',
    description: "Which of your speech server's voices reads aloud.",
    voices: true,
    server: true,
    default: '',
    shown: () => settings.readWith === 'server',
  },
  {
    key: 'readingSpeed',
    group: 'Voice output',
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
    group: 'Voice output',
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
