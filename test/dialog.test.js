import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmDialog } from '../src/dialog.js';
import { setupPage } from './helpers.js';

const press = (page, key, options = {}) =>
  page.document.activeElement.dispatchEvent(
    new page.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }),
  );
const escape = (page) => press(page, 'Escape');
const ask = (onAnswer = () => {}, title = 'Sure?') =>
  confirmDialog({ title, description: '', confirm: 'Yes', cancel: 'No', onAnswer });
const dialog = (page) => page.document.querySelector('[role="alertdialog"]');
const button = (page, testid) => page.document.querySelector(`[data-testid="voice-dialog-${testid}"]`);

test('a dialog that replaces another takes its keys over', (t) => {
  const page = setupPage(t);
  const answers = [];
  for (const title of ['First', 'Second']) ask((choice) => answers.push([title, choice]), title);
  assert.equal(page.document.querySelectorAll('[role="alertdialog"]').length, 1);

  // Esc answers the dialog on screen, not the one it replaced.
  escape(page);
  assert.deepEqual(answers, [['Second', null]]);
  assert.equal(page.document.querySelector('[role="alertdialog"]'), null);
});

test('Shift+Tab and Left and Up go back round its buttons, Tab and Right and Down forward', (t) => {
  const page = setupPage(t);
  ask();
  // From the dialog itself, back goes to the last button, forward to the first.
  for (const [key, options, to] of [
    ['Tab', { shiftKey: true }, 'confirm'],
    ['ArrowLeft', {}, 'confirm'],
    ['ArrowUp', {}, 'confirm'],
    ['Tab', {}, 'cancel'],
    ['ArrowRight', {}, 'cancel'],
    ['ArrowDown', {}, 'cancel'],
  ]) {
    dialog(page).focus();
    assert.equal(press(page, key, options), false, key);
    assert.equal(page.document.activeElement, button(page, to), `${key} ${JSON.stringify(options)}`);
  }
  // From a button, either way goes round to the other.
  button(page, 'confirm').focus();
  press(page, 'Tab', { shiftKey: true });
  assert.equal(page.document.activeElement, button(page, 'cancel'));
  press(page, 'Tab', { shiftKey: true });
  assert.equal(page.document.activeElement, button(page, 'confirm'));
});

test('Alt+Left is the browser\'s, not a move between its buttons', (t) => {
  const page = setupPage(t);
  ask();
  button(page, 'cancel').focus();
  assert.equal(press(page, 'ArrowLeft', { altKey: true }), true);
  assert.equal(page.document.activeElement, button(page, 'cancel'));
});

test('the page behind a dialog is inert until it closes, as it was before', (t) => {
  const page = setupPage(t, { body: '<main>Page</main><aside inert>Already inert</aside>' });
  const main = page.document.querySelector('main');
  const aside = page.document.querySelector('aside');
  const close = ask();
  assert.equal(main.hasAttribute('inert'), true);
  assert.equal(aside.hasAttribute('inert'), true);
  assert.equal(dialog(page).hasAttribute('inert'), false);

  close();
  assert.equal(main.hasAttribute('inert'), false);
  assert.equal(aside.hasAttribute('inert'), true);
});

test('a dialog that replaces another leaves the page as it was once it closes', (t) => {
  const page = setupPage(t, { body: '<main>Page</main><aside inert>Already inert</aside>' });
  const main = page.document.querySelector('main');
  const aside = page.document.querySelector('aside');
  const first = ask();
  ask();
  assert.equal(main.hasAttribute('inert'), true);
  first();
  assert.equal(main.hasAttribute('inert'), true);

  escape(page);
  assert.equal(dialog(page), null);
  assert.equal(main.hasAttribute('inert'), false);
  assert.equal(aside.hasAttribute('inert'), true);
});
