// Send when the mic stops, Read replies aloud and Stop the mic when I
// pause: after you speak a message with Canvas's mic, send it, read the
// agent's reply aloud, listen again with Listen again after a reply, and
// stop the mic once you stop talking.

import { describeAction, pendingActions } from './actions.js';
import { CHIME_MS, closeChimes, playChime } from './audio.js';
import {
  canvasBase,
  COMPOSER,
  conversationKey,
  MIC,
  openConversationId,
  SEND,
  sidebarConversations,
  STOP,
} from './canvas.js';
import { answerFor, commandFor } from './commands.js';
import { confirmDialog } from './dialog.js';
import { silenceDetector, speechDetector } from './hands-free.js';
import { spokenSentences } from './sentences.js';
import { readingProblem, settings } from './settings.js';
import { read, stopSpeaking, volume } from './speech.js';

// A run's statuses while it goes.
const ACTIVE_STATUSES = new Set(['running', 'waiting_for_confirmation']);

const MINUTE_MS = 60000;
// How often to ask the Agent Server whether the reply is in, less often the
// longer the run goes on, and how long to wait for what you said to reach
// the message box.
const REPLY_CHECK_MS = 2000;
const replyCheckMs = (waited) =>
  waited < MINUTE_MS ? REPLY_CHECK_MS : waited < 5 * MINUTE_MS ? 5000 : 10000;
// How soon to check once Canvas's Stop goes, as a run stops.
const RUN_STOPPED_CHECK_MS = 500;
const SEND_CHECK_MS = 100;
const SEND_TIMEOUT_MS = 3000;
const TRANSCRIBE_TIMEOUT_MS = 30000;
// How long to wait for you to send what you said yourself.
const DICTATED_TIMEOUT_MS = 300000;
// How long to wait for the mic of a chat you opened, as Canvas opens its page.
const OPEN_TIMEOUT_MS = 5000;
// How many checks for the reply can fail in a row before giving up on it.
const FAILED_CHECKS = 5;
// How long the screen's kept awake waiting for the reply, until it's read.
const AWAKE_WAITING_MS = 2 * MINUTE_MS;

// What's said instead of a reply.
const NEEDS_CONFIRMATION = 'The agent needs your confirmation.';
const SAY = {
  askConfirm: `${NEEDS_CONFIRMATION} Say yes or no.`,
  askConfirmAction: (action) => `The agent wants to ${action}. Say yes or no.`,
  askConfirmActions: (count) => `The agent wants to do ${count} things. Say yes or no.`,
  askConfirmTitle: 'Allow this?',
  askConfirmHint: 'Say "yes" or "no", or choose below.',
  accepted: 'Going ahead.',
  rejected: 'Okay, I told it no.',
  unanswered: "I'll leave it for you.",
  notAnswered: "Couldn't answer the agent.",
  unreachable: "Can't reach the agent.",
  askDelete: 'Delete this chat? Say yes to delete it.',
  askDeleteTitle: 'Delete this chat?',
  askDeleteHint: 'Say "yes" to delete it or "no" to keep it, or choose below.',
  deleted: 'Deleted.',
  kept: 'Kept it.',
  notDeleted: "Couldn't delete this chat.",
  nothingToDelete: "There's no chat to delete.",
  archived: 'Archived.',
  notArchived: "Couldn't archive this chat.",
  nothingToArchive: "There's no chat to archive.",
  noNextChat: "There's no next chat.",
  noPreviousChat: "There's no previous chat.",
};
// What's said instead of a reply when the run stops without one, by its
// status.
const SAY_FOR_STATUS = new Map([
  ['waiting_for_confirmation', NEEDS_CONFIRMATION],
  ['error', 'The agent stopped with an error.'],
  ['stuck', 'The agent got stuck.'],
]);

// A conversation's title as it's read: without its emoji, or a full stop of
// its own.
const spokenTitle = (title) =>
  title
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/[.!?\s]+$/, '')
    .trim();

const findMic = () => document.querySelector(MIC);
const pressed = (mic) => mic?.getAttribute('aria-pressed') === 'true';
const busy = (mic) => mic?.getAttribute('aria-busy') === 'true';
// Whether it's waited too long since it started for what you said to reach
// the message box: longer while the mic's turning it into text, or it's
// slow for another reason.
const tooLong = (started, mic, slow = false) =>
  Date.now() - started >= (slow || busy(mic) ? TRANSCRIBE_TIMEOUT_MS : SEND_TIMEOUT_MS);
// What a turn knows of the reply it waits for, to carry on to the next.
const carry = ({ baseline, sawActive, prompt }) => ({ baseline, sawActive, prompt });

// The send button beside the mic, as there may be other message boxes.
function sendButton(mic) {
  for (let node = mic?.parentElement; node; node = node.parentElement) {
    const button = node.querySelector(SEND);
    if (button) return button;
  }
  return null;
}

// A turn goes listening → sending → waiting → speaking, then listens again
// by pressing the mic, or without Listen again after a reply, ends. Without
// Send when the mic stops, it goes listening → dictated, until you send, →
// waiting → speaking, and without Read replies aloud, it ends once sent.
// Delete chat asks first, and with Confirm actions, so does the agent
// needing your confirmation, saying what it wants to do; each asks on
// screen too, and listens for one answer, as a turn that's asking. Pressing
// a key while it waits or speaks, leaving the conversation or turning both
// off ends it. Each step that waits checks the turn is still the current
// one after.
export function voiceChat(host) {
  // Conversations from the Agent Server, by id, as its batch endpoint gives
  // them.
  const loadConversations = (ids) =>
    host.agentServer.request({
      path: `/api/conversations?${ids.map((id) => `ids=${conversationKey(id)}`).join('&')}`,
    });
  // The turn: its stage, the conversation it's in, null on a new chat until
  // Canvas opens it, when it started, your last message there then, whether
  // the run answering you was seen going, and the agent's latest event when
  // it asked you to confirm, and once you've answered.
  let turn = null;
  let wasPressed = false;
  let timer = 0;
  // Whether the reply's next check is due, and whether Canvas's Stop has gone
  // since the last, which it shows while a run goes.
  let checkDue = false;
  let runStopped = false;
  let stopShown = !!document.querySelector(STOP);
  // Clearing what the mic heard for a question that's been answered.
  let clearing = 0;
  let stopDetector = null;
  // Talk over replies' listening for you to start talking over a reply.
  let stopTalkOver = null;
  let unlocked = false;
  // The screen's wake lock while a turn goes, but for a long wait for the
  // reply, as a promise of it.
  let wakeLock = null;
  // The question asked, 'deleteChat' or 'confirm', with the turn that asked
  // it, as the mic is pressed for the answer.
  let asking = null;
  // The question on screen, with the conversation it's for, while it waits
  // for your answer.
  let dialog = null;

  const chatting = () => settings.autoSend || settings.readReplies;
  const on = () => chatting() || settings.handsFree;
  const at = (stage) => turn?.stage === stage;
  // Listen again after a reply works with Send when the mic stops alone.
  const again = () => settings.autoSend && settings.listenAgain;
  // Confirm actions works with Send when the mic stops, as the commands do.
  const confirms = () => settings.autoSend && settings.commandConfirm;
  // A turn waits for the reply to read it aloud, to listen again after it,
  // or for the agent to ask you to confirm.
  const awaitsReply = () => settings.readReplies || again() || confirms();
  const waitedForReply = () => (at('waiting') ? Date.now() - turn.waiting : 0);

  // Ends the turn, and stops whatever's read aloud, such as its reply, and
  // closes the question on screen, unless it's still waiting for the answer.
  function end({ keepDialog = false } = {}) {
    if (!keepDialog) closeDialog();
    turn = null;
    clearTimeout(timer);
    timer = 0;
    checkDue = false;
    runStopped = false;
    letSleep();
    stopTalkOver?.();
    stopTalkOver = null;
    stopSpeaking();
  }

  // Phones sleep, and stop listening, after a while without a touch.
  function keepAwake() {
    if (wakeLock || document.hidden || !window.navigator.wakeLock) return;
    wakeLock = window.navigator.wakeLock.request('screen').catch(() => null);
  }

  function letSleep() {
    const lock = wakeLock;
    wakeLock = null;
    lock?.then((sentinel) => sentinel?.release()).catch(() => {});
  }

  // The browser lets go of the lock when the tab's hidden.
  function onVisibility() {
    if (document.hidden || !turn || waitedForReply() >= AWAKE_WAITING_MS) return;
    letSleep();
    keepAwake();
  }

  function stopListening() {
    stopDetector?.();
    stopDetector = null;
  }

  function onListen() {
    if (settings.handsFree && !stopDetector) {
      stopDetector = silenceDetector(() => {
        stopDetector = null;
        const mic = findMic();
        if (pressed(mic)) mic.click();
      });
    }
    const asked = asking;
    asking = null;
    if (!chatting()) return;
    // Pressing the mic while the reply is read talks over it.
    end({ keepDialog: !!asked });
    const id = openConversationId();
    const current = {
      stage: 'listening',
      id,
      started: Date.now(),
      baseline: id ? undefined : null,
      sawActive: false,
    };
    // The answer goes on with the turn that asked, still waiting for its
    // reply once you've confirmed.
    if (asked?.id === id) Object.assign(current, { asked: asked.question, ...carry(asked) });
    turn = current;
    keepAwake();
    if (!id || current.baseline !== undefined) return;
    loadConversations([id])
      .then(([info]) => {
        current.baseline = info?.last_user_message_id ?? null;
      })
      // Without it, there's no telling the reply from the last one, so what
      // you say isn't sent.
      .catch(() => {
        current.lost = true;
      });
  }

  // Once what you said is in the message box, send it, or wait for you to.
  function onStopped() {
    stopListening();
    if (!at('listening')) return;
    if (!settings.autoSend && !turn.asked) {
      turn.stage = 'dictated';
      turn.dictated = Date.now();
      scheduleCheck(REPLY_CHECK_MS);
      return;
    }
    turn.stage = 'sending';
    const started = Date.now();
    const trySend = () => {
      const mic = findMic();
      const composer = document.querySelector(COMPOSER);
      const send = sendButton(mic);
      const text = composer?.textContent.trim();
      const command = text && !busy(mic) && commandFor(text);
      // Your last message before this one tells its reply from the last, so
      // it waits for it as long as for what you said.
      const known = turn.baseline !== undefined;
      // The answer to a question is never sent, nor heard as a command.
      if (turn.asked) {
        if (text && !busy(mic)) {
          clearComposer(composer);
          answer(turn.asked, answerFor(turn.asked, text));
        } else if (!tooLong(started, mic)) {
          timer = setTimeout(trySend, SEND_CHECK_MS);
        } else {
          answer(turn.asked, null);
        }
      } else if (command) {
        clearComposer(composer);
        runCommand(command);
      } else if (text && known && send && !send.disabled && !busy(mic)) {
        send.click();
        if (awaitsReply()) waitForReply();
        else end();
      } else if (text && turn.lost && !busy(mic)) {
        speak([SAY.unreachable]);
      } else if (!tooLong(started, mic, text && !known)) {
        timer = setTimeout(trySend, SEND_CHECK_MS);
      } else if (text && !known) {
        speak([SAY.unreachable]);
      } else {
        end();
      }
    };
    timer = setTimeout(trySend, SEND_CHECK_MS);
  }

  // From now on, the turn's waiting for the reply.
  const markWaiting = (t) => Object.assign(t, { stage: 'waiting', waiting: Date.now() });

  function waitForReply() {
    markWaiting(turn);
    scheduleCheck(REPLY_CHECK_MS);
  }

  // Checks for the reply after ms, or soon once the run's stopped.
  function scheduleCheck(ms) {
    checkDue = true;
    timer = setTimeout(
      () => {
        checkDue = false;
        runStopped = false;
        checkReply();
      },
      runStopped ? RUN_STOPPED_CHECK_MS : ms,
    );
  }

  // Canvas swaps its Stop for Send as a run stops, so the reply's checked
  // for then, rather than at the next check, which a long run puts up to 10
  // seconds away.
  function onRunChange() {
    const shown = !!document.querySelector(STOP);
    if (stopShown && !shown && turn) {
      runStopped = true;
      if (checkDue) {
        clearTimeout(timer);
        scheduleCheck(RUN_STOPPED_CHECK_MS);
      }
    }
    stopShown = shown;
  }

  // Canvas's message box keeps its text in its own state, which hears input.
  function clearComposer(composer) {
    composer.textContent = '';
    composer.dispatchEvent(new window.InputEvent('input', { bubbles: true }));
  }

  // "Stop" presses Canvas's Stop, for a run you talked over; "repeat" reads
  // the last reply again; "new chat" opens one and listens there, even
  // without Listen again after a reply, as "next chat" and "previous chat"
  // do in the conversation they open; "archive chat" archives it without
  // asking, as it can be undone; "delete chat" asks whether to, then listens
  // for the answer, even without Listen again after a reply.
  function runCommand(command) {
    const current = turn;
    if (command === 'stop') {
      document.querySelector(STOP)?.click();
      speak(['Stopped.']);
    } else if (command === 'cancel') {
      end();
    } else if (command === 'newChat') {
      // Canvas draws the new chat's page, and its mic, afresh.
      const stale = findMic();
      toNewChat();
      speak(['New chat.'], () => listenAgain({ opened: null, stale }));
    } else if (command === 'nextChat') {
      openNeighbour(1);
    } else if (command === 'previousChat') {
      openNeighbour(-1);
    } else if (command === 'repeat' && current.id) {
      readReply(current);
    } else if (command === 'archiveChat') {
      if (current.id) archiveChat();
      else speak([SAY.nothingToArchive]);
    } else if (command === 'deleteChat') {
      if (current.id) {
        ask('deleteChat', { title: SAY.askDeleteTitle, description: SAY.askDeleteHint });
        speak([SAY.askDelete], () => listenAgain({ question: 'deleteChat' }));
      } else {
        speak([SAY.nothingToDelete]);
      }
    } else {
      end();
    }
  }

  // Opens the conversation after the open one in the sidebar, or before it,
  // as Extras' Alt+↓ and Alt+↑ do, by the card's link, without wrapping
  // round. On a new chat, the next is the sidebar's first and there's no
  // previous. It says the conversation's title, then listens there.
  function openNeighbour(step) {
    const current = turn;
    const conversations = sidebarConversations();
    const index = conversations.findIndex(({ key }) => key === current.id);
    const target = index === -1 && step < 0 ? null : conversations[index + step];
    if (!target) {
      speak([step > 0 ? SAY.noNextChat : SAY.noPreviousChat]);
      return;
    }
    // Canvas draws a conversation's page afresh after the new chat's, but
    // keeps its mic from one conversation to the next.
    const stale = current.id ? null : findMic();
    const basePath = new URL(canvasBase()).pathname;
    host.navigate(`/${(target.url.pathname + target.url.search).slice(basePath.length)}`);
    current.id = null;
    const name = step > 0 ? 'Next chat' : 'Previous chat';
    const title = spokenTitle(target.title);
    speak([title ? `${name}: ${title}.` : `${name}.`], () =>
      listenAgain({ opened: target.key, stale }),
    );
  }

  // Your answer to the question, 'yes', 'no' or null for neither, however
  // it's given, which closes it on screen: anything but yes keeps the chat,
  // and the agent's left for you to confirm on screen without one.
  function answer(question, said) {
    closeDialog();
    if (question === 'deleteChat') {
      if (said === 'yes') deleteChat();
      else speak([SAY.kept]);
    } else if (said) {
      respondToConfirmation(said === 'yes');
    } else {
      speak([SAY.unanswered]);
    }
  }

  // Shows the question as it's asked, to answer by a click instead, as if
  // you'd said yes or no, or neither for Esc or a click outside it. That
  // stops listening for the answer, and anything the mic heard by then isn't
  // answered or sent. The answer goes on with the turn that asked.
  function ask(question, options) {
    closeDialog();
    const { id } = turn;
    const carried = carry(turn);
    const close = confirmDialog({
      ...options,
      confirm: 'Yes',
      cancel: 'No',
      onAnswer(choice) {
        dialog = null;
        dropAnswer();
        turn = { stage: 'answered', id, ...carried };
        answer(question, choice === null ? null : choice ? 'yes' : 'no');
      },
    });
    dialog = { id, close };
  }

  // Asks you to confirm the agent's actions still waiting, saying what they
  // are, or how many, and listing them on screen, or that it needs your
  // confirmation when they can't be found. Approving one the agent rates a
  // high risk is in the danger look.
  async function askConfirm() {
    const current = turn;
    const actions = await host.agentServer
      .request({
        path: `/api/conversations/${current.id}/events/search?sort_order=TIMESTAMP_DESC&limit=100`,
      })
      .then((page) => pendingActions(page?.items), () => []);
    if (turn !== current) return;
    const described = actions.map(describeAction);
    const shown = described.map(({ shown }) => shown[0].toUpperCase() + shown.slice(1));
    ask('confirm', {
      title: SAY.askConfirmTitle,
      details: shown.length ? shown : [NEEDS_CONFIRMATION],
      description: SAY.askConfirmHint,
      danger: actions.some((action) => action.security_risk === 'HIGH'),
    });
    let question = SAY.askConfirm;
    if (described.length === 1) question = SAY.askConfirmAction(described[0].spoken);
    else if (described.length > 1) question = SAY.askConfirmActions(described.length);
    speak([question], () => listenAgain({ question: 'confirm' }));
  }

  function closeDialog() {
    const open = dialog;
    dialog = null;
    open?.close();
  }

  // Stops waiting for the answer to the question: the mic, if it's
  // listening for it, and what it heard, cleared from the message box once
  // it's in, unless you've pressed the mic again by then.
  function dropAnswer() {
    const answering = !!turn?.asked;
    asking = null;
    end({ keepDialog: true });
    const mic = findMic();
    if (!answering || !mic) return;
    if (pressed(mic)) mic.click();
    const started = Date.now();
    const clear = () => {
      const composer = document.querySelector(COMPOSER);
      if (pressed(mic) || !mic.isConnected || !composer) return;
      if (composer.textContent.trim() && !busy(mic)) clearComposer(composer);
      else if (!tooLong(started, mic)) clearing = setTimeout(clear, SEND_CHECK_MS);
    };
    clearTimeout(clearing);
    clearing = setTimeout(clear, SEND_CHECK_MS);
  }

  // Whether the request worked, while the turn that made it is still the
  // current one, saying the failure if it didn't.
  async function worked(current, request, failure) {
    const ok = await request.then(() => true, () => false);
    if (turn !== current) return false;
    if (!ok) speak([failure]);
    return ok;
  }

  // Opens a new chat, which the turn goes on in.
  function toNewChat() {
    host.navigate('/conversations');
    turn.id = null;
  }

  // Archives the conversation as Canvas does, with an archived tag, and
  // opens a new chat. Saving tags replaces them all, so the chat's own are
  // read first, to keep it pinned and its other tags.
  async function archiveChat() {
    const path = `/api/conversations/${turn.id}`;
    const archiving = host.agentServer.request({ path }).then((conversation) =>
      host.agentServer.request({
        path,
        method: 'PATCH',
        body: { tags: { ...conversation?.tags, archived: 'true' } },
      }),
    );
    return leaveChat(archiving, SAY.notArchived, SAY.archived);
  }

  // Deletes the conversation once you've said yes, as Extras' Alt+Delete
  // does, and opens a new chat.
  async function deleteChat() {
    const path = `/api/conversations/${turn.id}`;
    const deleting = host.agentServer.request({ path, method: 'DELETE' });
    return leaveChat(deleting, SAY.notDeleted, SAY.deleted);
  }

  // Opens a new chat once the request on this one works.
  async function leaveChat(request, failure, done) {
    const current = turn;
    if (!(await worked(current, request, failure))) return;
    toNewChat();
    speak([done]);
  }

  // Accepts or rejects the action the agent asked about, as Canvas's buttons
  // do, then waits for the agent to go on, or to answer the rejection.
  async function respondToConfirmation(accept) {
    const current = turn;
    const body = accept ? { accept } : { accept, reason: 'Rejected by voice.' };
    const sending = host.agentServer.request({
      path: `/api/conversations/${current.id}/events/respond_to_confirmation`,
      method: 'POST',
      body,
    });
    if (!(await worked(current, sending, SAY.notAnswered))) return;
    // Until the agent goes on, it still looks like it's asking.
    current.responded = current.prompt;
    speak([accept ? SAY.accepted : SAY.rejected], waitForReply);
  }

  // The reply is in once the run that answers your message has stopped:
  // the run was seen going, or the agent has added to the conversation since
  // your message. Without Read replies aloud, it only listens again. With
  // Confirm actions, the agent asking you to confirm asks you, whether or
  // not replies are read.
  async function checkReply() {
    if (!awaitsReply()) {
      end();
      return;
    }
    const current = turn;
    const id = current.id ?? openConversationId();
    let failed = false;
    const info = id
      ? await loadConversations([id])
          .then(([result]) => result)
          .catch(() => {
            failed = true;
            return null;
          })
      : null;
    if (turn !== current) return;
    // A new chat's turn goes on in the chat Canvas opens for it, but not in
    // one that was there before it started, such as one you've opened since.
    if (!current.id && info) {
      if (Date.parse(info.created_at) < current.started) {
        end();
        return;
      }
      current.id = id;
    }
    current.failures = failed ? (current.failures ?? 0) + 1 : 0;
    if (current.failures >= FAILED_CHECKS) {
      if (settings.readReplies) speak([SAY.unreachable]);
      else end();
      return;
    }
    const status = info?.execution_status;
    const message = info?.last_user_message_id;
    const answered =
      !!message && current.baseline !== undefined && message !== current.baseline;
    const running = ACTIVE_STATUSES.has(status);
    if (answered && current.stage === 'dictated') markWaiting(current);
    if (
      current.stage === 'dictated' &&
      (current.lost || Date.now() - current.dictated >= DICTATED_TIMEOUT_MS)
    ) {
      end();
      return;
    }
    if (answered && running) current.sawActive = true;
    const agentActed = !!info?.leaf_event_id && info.leaf_event_id !== message;
    const needsYou =
      status === 'waiting_for_confirmation' && info.leaf_event_id !== current.responded;
    if (!answered || (running && !needsYou) || (!running && !current.sawActive && !agentActed)) {
      // A long run can go on without the screen, until its reply's read.
      if (waitedForReply() >= AWAKE_WAITING_MS) letSleep();
      scheduleCheck(replyCheckMs(waitedForReply()));
      return;
    }
    if (needsYou && confirms()) {
      current.prompt = info.leaf_event_id;
      askConfirm();
    } else if (!settings.readReplies) {
      if (status === 'finished') listenAgain();
      else end();
    } else if (status === 'finished') {
      readReply(current);
    } else if (SAY_FOR_STATUS.has(status)) {
      speak([SAY_FOR_STATUS.get(status)]);
    } else {
      end();
    }
  }

  // Reads the agent's last reply, then listens again.
  async function readReply(current) {
    const result = await host.agentServer
      .request({ path: `/api/conversations/${current.id}/agent_final_response` })
      .catch(() => null);
    if (turn !== current) return;
    speak(spokenSentences(result?.response ?? ''), listenAgain);
    // Talking over it presses the mic, which stops it, as pressing it does.
    if (settings.talkOver && at('speaking') && turn === current) {
      stopTalkOver = speechDetector(() => {
        stopTalkOver = null;
        const mic = findMic();
        if (turn === current && mic && !mic.disabled && !pressed(mic)) mic.click();
      });
    }
  }

  // Reads the sentences, keeping the screen awake, then does what's next,
  // such as listening again, or for the answer to a question, or by default
  // ends the turn. Reading something else, such as with a Read aloud button,
  // ends the turn.
  function speak(sentences, next = end) {
    if (!sentences.length || readingProblem()) {
      next();
      return;
    }
    const current = turn;
    current.stage = 'speaking';
    keepAwake();
    read(sentences, {
      onDone: () => {
        if (turn === current) next();
      },
      onStopped: () => {
        if (turn === current) end();
      },
    });
  }

  // Presses the mic, if you're still looking at the conversation, with Send
  // when the mic stops and Listen again after a reply both on, or for the
  // answer to a question, or on the chat you asked to open, by its key, or
  // null for a new chat, after the listening chime when it's on, so the
  // chime isn't heard as you talking. That chat's page may still be opening,
  // so it waits for it, and for its mic rather than the stale one of the
  // last page.
  function listenAgain({ question = null, opened, stale = null } = {}) {
    const carried = carry(turn);
    const opening = opened !== undefined;
    const id = opening ? opened : turn.id;
    end({ keepDialog: !!question });
    const allowed = () => (question || opening ? chatting() : again());
    if (!allowed()) return;
    let started;
    const press = () => {
      started ??= Date.now();
      if (!allowed() || document.hidden) return;
      const mic = findMic();
      const ready = openConversationId() === id && mic && mic !== stale && !mic.disabled && !busy(mic);
      if (!ready) {
        if (opening && Date.now() - started < OPEN_TIMEOUT_MS) {
          timer = setTimeout(press, SEND_CHECK_MS);
        }
        return;
      }
      if (pressed(mic)) return;
      asking = question ? { question, id, ...carried } : null;
      mic.click();
    };
    if (!again() || !settings.listeningChime) {
      press();
      return;
    }
    playChime(volume());
    timer = setTimeout(press, CHIME_MS);
  }

  // Browsers only let a page speak after a click or key press on it, and
  // Safari only from one, so the first press of the mic says nothing, in the
  // voice replies will be read in: never an online one while Keep voice on
  // this device is on.
  function onPointerDown(event) {
    if (unlocked || !chatting() || !event.target?.closest?.(MIC)) return;
    if (readingProblem()) return;
    unlocked = true;
    read(['']);
  }

  // A key press ends the turn, unless it's while you're talking, as dictation
  // takes keys too, or in the question on screen, which takes its own.
  function onKeyDown(event) {
    if (dialog || (!at('waiting') && !at('speaking'))) return;
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
    end();
  }

  function onMicChange() {
    const now = pressed(findMic());
    if (now !== wasPressed) {
      wasPressed = now;
      if (now) onListen();
      else onStopped();
    }
    // Leaving the conversation ends its turn, and closes its question.
    if (turn?.id && openConversationId() !== turn.id) end();
    if (dialog && openConversationId() !== dialog.id) closeDialog();
  }

  // Canvas's mic only changes attributes as it starts and stops, which the
  // app's own page observer doesn't hear.
  const attributes = new MutationObserver(onMicChange);
  let listening = false;

  function listen(next) {
    if (next === listening) return;
    listening = next;
    if (next) {
      attributes.observe(document.body, {
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-pressed', 'aria-busy'],
      });
      window.addEventListener('pointerdown', onPointerDown, true);
      window.addEventListener('keydown', onKeyDown, true);
      document.addEventListener('visibilitychange', onVisibility);
      wasPressed = pressed(findMic());
    } else {
      attributes.disconnect();
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('visibilitychange', onVisibility);
      clearTimeout(clearing);
      stopListening();
      end();
    }
  }

  return {
    refresh() {
      listen(on());
      if (!settings.handsFree) stopListening();
      if (!chatting() && (turn || dialog)) end();
    },
    onDomChange() {
      if (listening) onMicChange();
      onRunChange();
    },
    dispose() {
      listen(false);
      closeChimes();
    },
  };
}
