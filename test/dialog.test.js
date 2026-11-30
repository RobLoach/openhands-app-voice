import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmDialog } from '../src/dialog.js';
import { setupPage } from './helpers.js';

const escape = (page) =>
  page.document.activeElement.dispatchEvent(
    new page.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  );

test('a dialog that replaces another takes its keys over', (t) => {
  const page = setupPage(t);
  const answers = [];
  const ask = (title) =>
    confirmDialog({ title, description: '', confirm: 'Yes', cancel: 'No', onAnswer: (choice) => answers.push([title, choice]) });
  ask('First');
  ask('Second');
  assert.equal(page.document.querySelectorAll('[role="alertdialog"]').length, 1);

  // Esc answers the dialog on screen, not the one it replaced.
  escape(page);
  assert.deepEqual(answers, [['Second', null]]);
  assert.equal(page.document.querySelector('[role="alertdialog"]'), null);
});
