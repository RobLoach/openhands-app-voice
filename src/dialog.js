// Also in openhands-app-extras; keep the two in step.

// A question on screen, as Canvas asks before deleting a conversation, for
// Delete chat and Confirm actions to ask as it's spoken, so it can be
// answered by a click too.

import { el, FOCUS_RING, OWN_ATTR } from './dom.js';

const DIALOG_ID = 'openhands-voice-dialog';

// Class strings mirror Canvas's ModalBackdrop and the dialog it asks
// before deleting a conversation from its menu, so this one picks up the
// same compiled Tailwind styles, kept within a phone's screen. Its buttons
// are Canvas's BrandButton, in its secondary, primary and danger looks.
const ROOT_CLASS = 'fixed inset-0 flex items-center justify-center outline-none z-60';
const BACKDROP_CLASS = 'fixed inset-0 bg-black opacity-60';
const BODY_CLASS =
  'bg-base-secondary flex flex-col gap-6 p-6 rounded-xl w-96 max-w-[90vw] items-start border border-border';
const TITLE_CLASS = 'text-xl leading-6 -tracking-[0.01em] font-medium text-modal-title';
const DESCRIPTION_CLASS = 'flex flex-col gap-2 text-sm text-modal-muted';
const DETAILS_CLASS = 'text-contrast break-words';
const BUTTON_CLASS = `h-9 min-h-9 inline-flex w-fit cursor-pointer items-center justify-center gap-2 px-3 rounded-lg transition-[background-color,border-color,box-shadow,opacity] duration-75 motion-reduce:transition-none text-sm font-normal ${FOCUS_RING}`;
const SECONDARY_CLASS = 'border border-border bg-base-secondary text-contrast hover:bg-surface-raised';
const PRIMARY_CLASS = 'bg-primary text-[var(--oh-accent-foreground)] hover:opacity-80';
const DANGER_CLASS = 'bg-feedback-error text-contrast-foreground hover:bg-feedback-error/90';

// The keys that move between its buttons, back or forward, going round;
// Tab goes back with Shift. With Alt, Ctrl or Meta they're the browser's,
// e.g. Alt+← going back a page.
const BACK = ['ArrowLeft', 'ArrowUp'];
const FORWARD = ['ArrowRight', 'ArrowDown'];

// Which way a key moves: -1 back, 1 forward, or 0 if it doesn't.
function step(event) {
  if (event.altKey || event.ctrlKey || event.metaKey) return 0;
  if (event.key === 'Tab') return event.shiftKey ? -1 : 1;
  if (BACK.includes(event.key)) return -1;
  return FORWARD.includes(event.key) ? 1 : 0;
}

// The open dialog's close().
let closeOpen = null;

function button(testid, text, look, onClick) {
  const element = el('button', `${BUTTON_CLASS} ${look}`, text);
  element.type = 'button';
  element.dataset.testid = testid;
  element.addEventListener('click', onClick);
  return element;
}

// Asks the question, with what it's about, as a line or a list of them,
// above its description, and a button to cancel and one to confirm, which
// has focus, in the danger look unless it isn't. Without confirm, it only
// tells you something, with the one button. Keys stay in the dialog while
// it's open, so Canvas's shortcuts don't run, and Tab and the arrow keys go
// round its buttons; Enter and Space press one as usual. It calls
// onAnswer(true) or (false) for the buttons, or (null) for Esc or a click
// outside it, once, and goes; returns a close() that takes it away without
// an answer. Focus goes back to where it was as it closes. The page behind
// it is inert while it's open. There's one at a time.
export function confirmDialog({
  title,
  details = [],
  description,
  confirm,
  cancel,
  danger = true,
  onAnswer,
}) {
  closeOpen?.();
  const before = document.activeElement;
  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    if (closeOpen === close) closeOpen = null;
    window.removeEventListener('keydown', onKeyDown, true);
    for (const element of madeInert) element.removeAttribute('inert');
    const hadFocus = root.contains(document.activeElement);
    root.remove();
    if (hadFocus && before?.isConnected) before.focus?.();
  };
  const answer = (choice) => {
    if (!open) return;
    close();
    onAnswer(choice);
  };

  const titleElement = el('span', TITLE_CLASS, title);
  titleElement.id = `${DIALOG_ID}-title`;
  const detailsElements =
    details.length > 1
      ? [el('ul', `${DETAILS_CLASS} list-disc pl-5`, ...details.map((line) => el('li', '', line)))]
      : details.map((line) => el('span', DETAILS_CLASS, line));
  const descriptionElement = el('div', DESCRIPTION_CLASS, ...detailsElements, el('span', '', description));
  descriptionElement.id = `${DIALOG_ID}-description`;
  const cancelButton = button('voice-dialog-cancel', cancel, SECONDARY_CLASS, () => answer(false));
  const confirmLook = danger ? DANGER_CLASS : PRIMARY_CLASS;
  const confirmButton =
    confirm && button('voice-dialog-confirm', confirm, confirmLook, () => answer(true));
  const buttons = confirmButton ? [cancelButton, confirmButton] : [cancelButton];
  const backdrop = el('div', BACKDROP_CLASS);
  backdrop.addEventListener('click', () => answer(null));
  const root = el(
    'div',
    ROOT_CLASS,
    backdrop,
    el(
      'div',
      'relative',
      el(
        'div',
        BODY_CLASS,
        el('div', 'flex flex-col gap-2', titleElement, descriptionElement),
        el('div', 'flex justify-end gap-2 w-full', ...buttons),
      ),
    ),
  );
  root.id = DIALOG_ID;
  root.tabIndex = -1;
  root.setAttribute('role', 'alertdialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', titleElement.id);
  root.setAttribute('aria-describedby', descriptionElement.id);
  root.setAttribute(OWN_ATTR, '');

  function onKeyDown(event) {
    event.stopImmediatePropagation();
    const by = step(event);
    if (event.key === 'Escape') {
      event.preventDefault();
      answer(null);
    } else if (by) {
      event.preventDefault();
      const at = buttons.indexOf(document.activeElement);
      const to = at === -1 ? (by > 0 ? 0 : buttons.length - 1) : (at + by + buttons.length) % buttons.length;
      buttons[to].focus();
    }
  }
  window.addEventListener('keydown', onKeyDown, true);
  // Makes the rest of the page inert, leaving what already was for close()
  // to leave as it was.
  const madeInert = [...document.body.children].filter((element) => !element.hasAttribute('inert'));
  for (const element of madeInert) element.setAttribute('inert', '');
  document.body.append(root);
  buttons.at(-1).focus();
  closeOpen = close;
  return close;
}
