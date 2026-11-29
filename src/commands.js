// Spoken commands: things you can say to Send when the mic stops.

import { settings } from './settings.js';

// Things you can say instead of a message, as what Canvas heard, without
// punctuation, gives them.
const COMMANDS = {
  stop: 'stop',
  'stop it': 'stop',
  pause: 'stop',
  cancel: 'cancel',
  'never mind': 'cancel',
  nevermind: 'cancel',
  repeat: 'repeat',
  'repeat that': 'repeat',
  'say that again': 'repeat',
  'new chat': 'newChat',
  'new conversation': 'newChat',
  'start a new chat': 'newChat',
  'start a new conversation': 'newChat',
  'next chat': 'nextChat',
  'next conversation': 'nextChat',
  'go to the next chat': 'nextChat',
  'go to the next conversation': 'nextChat',
  'previous chat': 'previousChat',
  'previous conversation': 'previousChat',
  'go to the previous chat': 'previousChat',
  'go to the previous conversation': 'previousChat',
  'archive chat': 'archiveChat',
  'archive this chat': 'archiveChat',
  'archive conversation': 'archiveChat',
  'archive this conversation': 'archiveChat',
  'delete chat': 'deleteChat',
  'delete this chat': 'deleteChat',
  'delete conversation': 'deleteChat',
  'delete this conversation': 'deleteChat',
};

// Each command's switch under Voice commands.
const SWITCH_FOR = {
  stop: 'commandStop',
  cancel: 'commandCancel',
  repeat: 'commandRepeat',
  newChat: 'commandNewChat',
  nextChat: 'commandNextChat',
  previousChat: 'commandPreviousChat',
  archiveChat: 'commandArchiveChat',
  deleteChat: 'commandDeleteChat',
};

// What you can say to a question, by the question: Delete chat's "Delete
// this chat?", where anything but yes keeps it, and the agent asking you to
// confirm an action. Either takes a plain yes or no, however it's said.
const YES = ['yes', 'yeah', 'yep', 'sure'];
const NO = ['no', 'nope', 'naw'];
const ANSWERS = {
  deleteChat: { yes: [...YES, 'yes delete it', 'delete'], no: NO },
  confirm: {
    yes: [...YES, 'yes do it', 'approve', 'go ahead'],
    no: [...NO, 'reject', 'dont', 'stop'],
  },
};

const heard = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

// The command you said, when its switch is on, as one that's off is just a
// message.
export function commandFor(text) {
  const command = COMMANDS[heard(text)];
  return command && settings[SWITCH_FOR[command]] ? command : null;
}

// Your answer to the question, 'yes' or 'no', or null when it's neither.
export function answerFor(question, text) {
  const said = heard(text);
  const found = Object.entries(ANSWERS[question]).find(([, phrases]) => phrases.includes(said));
  return found?.[0] ?? null;
}
