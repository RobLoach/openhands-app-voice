import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerFor, commandFor } from '../src/commands.js';
import { saveSettings, settings } from '../src/settings.js';

// The settings as they are at first, with the given switches turned.
const withSwitches = (values) => saveSettings({ ...settings, ...values });

test('knows each command, without punctuation or case', () => {
  withSwitches({ commandDeleteChat: true });
  assert.equal(commandFor('Stop!'), 'stop');
  assert.equal(commandFor('Never mind.'), 'cancel');
  assert.equal(commandFor('Say that again'), 'repeat');
  for (const phrase of ['New chat', 'new conversation', 'Start a new chat', 'start a new conversation.']) {
    assert.equal(commandFor(phrase), 'newChat', phrase);
  }
  for (const phrase of ['Next chat', 'next conversation.', 'Go to the next chat', 'go to the next conversation']) {
    assert.equal(commandFor(phrase), 'nextChat', phrase);
  }
  for (const phrase of ['Previous chat', 'previous conversation.', 'Go to the previous chat', 'go to the previous conversation']) {
    assert.equal(commandFor(phrase), 'previousChat', phrase);
  }
  assert.equal(commandFor('last chat'), null);
  for (const phrase of ['Archive chat', 'archive this chat', 'Archive conversation.', 'archive this conversation']) {
    assert.equal(commandFor(phrase), 'archiveChat', phrase);
  }
  for (const phrase of ['Delete chat', 'delete this chat', 'Delete conversation.', 'delete this conversation']) {
    assert.equal(commandFor(phrase), 'deleteChat', phrase);
  }
  assert.equal(commandFor('Run the tests'), null);
});

test('ignores commands whose switch is off, as Delete chat is at first', () => {
  saveSettings(null);
  assert.equal(commandFor('stop'), 'stop');
  assert.equal(commandFor('archive chat'), 'archiveChat');
  assert.equal(commandFor('delete chat'), null);
  withSwitches({
    commandStop: false,
    commandCancel: false,
    commandRepeat: false,
    commandNewChat: false,
    commandNextChat: false,
    commandPreviousChat: false,
    commandArchiveChat: false,
  });
  for (const phrase of ['stop', 'pause', 'never mind', 'repeat that', 'new chat', 'next chat', 'previous chat', 'archive this chat']) {
    assert.equal(commandFor(phrase), null, phrase);
  }
});

test('hears yes to Delete chat', () => {
  for (const answer of ['Yes.', 'Yeah', 'Yep!', 'Sure.', 'yes, delete it', 'Delete']) {
    assert.equal(answerFor('deleteChat', answer), 'yes', answer);
  }
  for (const answer of ['No.', 'Nope', 'Naw']) {
    assert.equal(answerFor('deleteChat', answer), 'no', answer);
  }
  for (const answer of ['yes please keep it', 'maybe', '']) {
    assert.equal(answerFor('deleteChat', answer), null, answer);
  }
});

test("hears yes or no to the agent's confirmation", () => {
  for (const answer of ['Yes.', 'Yeah', 'Yep!', 'Sure.', 'Yes, do it.', 'Approve', 'Go ahead!']) {
    assert.equal(answerFor('confirm', answer), 'yes', answer);
  }
  for (const answer of ['No.', 'Nope', 'Naw', 'Reject', "Don't", 'Stop!']) {
    assert.equal(answerFor('confirm', answer), 'no', answer);
  }
  for (const answer of ['maybe', 'delete', '']) assert.equal(answerFor('confirm', answer), null, answer);
});
