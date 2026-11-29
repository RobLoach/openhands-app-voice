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
  deleteChat: 'commandDeleteChat',
};

// What you can say to "Delete this chat?" to delete it.
const YES = new Set(['yes', 'yes delete it', 'delete']);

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

export const isYes = (text) => YES.has(heard(text));
