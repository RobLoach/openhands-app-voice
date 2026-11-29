// Send when the mic stops, Read replies aloud and Hands-free: after you
// speak a message with Canvas's mic, send it, read the agent's reply aloud,
// and with both and Listen again after a reply, listen again, and stop the
// mic once you stop talking.

import { CHIME_MS, closeChimes, playChime, speechProblem } from './audio.js';
import { COMPOSER, conversationKey, MIC, openConversationId, SEND, STOP } from './canvas.js';
import { commandFor, isYes } from './commands.js';
import { silenceDetector } from './hands-free.js';
import { spokenSentences } from './sentences.js';
import { settings } from './settings.js';
import { read, stopSpeaking, volume } from './speech.js';

// A run's statuses while it goes.
const ACTIVE_STATUSES = new Set(['running', 'waiting_for_confirmation']);

// How often to ask the Agent Server whether the reply is in, and how long to
// wait for what you said to reach the message box.
const REPLY_CHECK_MS = 2000;
const SEND_CHECK_MS = 100;
const SEND_TIMEOUT_MS = 3000;
const TRANSCRIBE_TIMEOUT_MS = 30000;
// How long to wait for you to send what you said yourself.
const DICTATED_TIMEOUT_MS = 300000;
// How many checks for the reply can fail in a row before giving up on it.
const FAILED_CHECKS = 5;

// What's said instead of a reply.
const SAY = {
  waiting_for_confirmation: 'The agent needs your confirmation.',
  error: 'The agent stopped with an error.',
  stuck: 'The agent got stuck.',
  unreachable: "Can't reach the agent.",
  askDelete: 'Delete this chat? Say yes to delete it.',
  deleted: 'Deleted.',
  kept: 'Kept it.',
  notDeleted: "Couldn't delete this chat.",
  nothingToDelete: "There's no chat to delete.",
};

const findMic = () => document.querySelector(MIC);
const pressed = (mic) => mic?.getAttribute('aria-pressed') === 'true';
const busy = (mic) => mic?.getAttribute('aria-busy') === 'true';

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
// Delete chat asks first, and listens for one answer, as a turn that's
// asking. Pressing a key while it waits or speaks, leaving the conversation
// or turning both off ends it. Each step that waits checks the turn is still the
// current one after.
export function voiceChat(host) {
  // Conversations from the Agent Server, by id, as its batch endpoint gives
  // them.
  const loadConversations = (ids) =>
    host.agentServer.request({
      path: `/api/conversations?${ids.map((id) => `ids=${conversationKey(id)}`).join('&')}`,
    });
  // The turn: its stage, the conversation it's in, null on a new chat until
  // Canvas opens it, your last message there when it started, and whether
  // the run answering you was seen going.
  let turn = null;
  let wasPressed = false;
  let timer = 0;
  let stopDetector = null;
  let unlocked = false;
  // The screen's wake lock while a turn goes, as a promise of it.
  let wakeLock = null;
  // The conversation Delete chat asks about, as the mic is pressed for the
  // answer.
  let asking = null;

  const chatting = () => settings.autoSend || settings.readReplies;
  const on = () => chatting() || settings.handsFree;
  const at = (stage) => turn?.stage === stage;
  // Listen again after a reply works with Send when the mic stops alone.
  const again = () => settings.autoSend && settings.listenAgain;
  // A turn waits for the reply to read it aloud, or to listen again after it.
  const awaitsReply = () => settings.readReplies || again();

  // Ends the turn, and stops whatever's read aloud, such as its reply.
  function end() {
    turn = null;
    clearTimeout(timer);
    timer = 0;
    letSleep();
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
    if (document.hidden || !turn) return;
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
    end();
    const id = openConversationId();
    const current = { stage: 'listening', id, baseline: id ? undefined : null, sawActive: false };
    if (asked && asked === id) current.asked = id;
    turn = current;
    keepAwake();
    if (!id) return;
    loadConversations([id])
      .then(([info]) => {
        current.baseline = info?.last_user_message_id ?? null;
      })
      // Without it, there's no telling the reply from the last one.
      .catch(() => {
        if (turn === current) end();
      });
  }

  // Once what you said is in the message box, send it, or wait for you to.
  function onStopped() {
    stopListening();
    if (!at('listening')) return;
    if (!settings.autoSend && !turn.asked) {
      turn.stage = 'dictated';
      turn.dictated = Date.now();
      timer = setTimeout(checkReply, REPLY_CHECK_MS);
      return;
    }
    turn.stage = 'sending';
    const started = Date.now();
    const trySend = () => {
      const mic = findMic();
      const composer = document.querySelector(COMPOSER);
      const send = sendButton(mic);
      const waited = Date.now() - started;
      const text = composer?.textContent.trim();
      const command = text && !busy(mic) && commandFor(text);
      // Your last message before this one tells its reply from the last.
      const known = turn.baseline !== undefined;
      // The answer to Delete chat's question is never sent.
      if (turn.asked) {
        if (text && !busy(mic)) {
          clearComposer(composer);
          if (isYes(text)) deleteChat(turn.asked);
          else speak([SAY.kept], false);
        } else if (waited < (busy(mic) ? TRANSCRIBE_TIMEOUT_MS : SEND_TIMEOUT_MS)) {
          timer = setTimeout(trySend, SEND_CHECK_MS);
        } else {
          speak([SAY.kept], false);
        }
      } else if (command) {
        clearComposer(composer);
        runCommand(command);
      } else if (text && known && send && !send.disabled && !busy(mic)) {
        send.click();
        if (!awaitsReply()) {
          end();
          return;
        }
        turn.stage = 'waiting';
        timer = setTimeout(checkReply, REPLY_CHECK_MS);
      } else if (waited < (busy(mic) ? TRANSCRIBE_TIMEOUT_MS : SEND_TIMEOUT_MS)) {
        timer = setTimeout(trySend, SEND_CHECK_MS);
      } else {
        end();
      }
    };
    timer = setTimeout(trySend, SEND_CHECK_MS);
  }

  // Canvas's message box keeps its text in its own state, which hears input.
  function clearComposer(composer) {
    composer.textContent = '';
    composer.dispatchEvent(new window.InputEvent('input', { bubbles: true }));
  }

  // "Stop" presses Canvas's Stop, for a run you talked over; "repeat" reads
  // the last reply again; "new chat" opens one and listens there; "delete
  // chat" asks whether to, then listens for the answer, even without Listen
  // again after a reply.
  async function runCommand(command) {
    const current = turn;
    if (command === 'stop') {
      document.querySelector(STOP)?.click();
      speak(['Stopped.'], false);
    } else if (command === 'cancel') {
      end();
    } else if (command === 'newChat') {
      host.navigate('/conversations');
      current.id = null;
      speak(['New chat.'], true);
    } else if (command === 'repeat' && current.id) {
      const result = await host.agentServer
        .request({ path: `/api/conversations/${current.id}/agent_final_response` })
        .catch(() => null);
      if (turn !== current) return;
      speak(spokenSentences(result?.response ?? ''), true);
    } else if (command === 'deleteChat') {
      if (current.id) speak([SAY.askDelete], 'ask');
      else speak([SAY.nothingToDelete], false);
    } else {
      end();
    }
  }

  // Deletes the conversation once you've said yes, as Extras' Alt+Delete
  // does, and opens a new chat.
  async function deleteChat(id) {
    const current = turn;
    const deleted = await host.agentServer
      .request({ path: `/api/conversations/${id}`, method: 'DELETE' })
      .then(
        () => true,
        () => false,
      );
    if (turn !== current) return;
    if (!deleted) {
      speak([SAY.notDeleted], false);
      return;
    }
    host.navigate('/conversations');
    current.id = null;
    speak([SAY.deleted], false);
  }

  // The reply is in once the run that answers your message has stopped:
  // the run was seen going, or the agent has added to the conversation since
  // your message. Without Read replies aloud, it only listens again.
  async function checkReply() {
    if (!awaitsReply()) {
      end();
      return;
    }
    const current = turn;
    current.id ??= openConversationId();
    let failed = false;
    const info = current.id
      ? await loadConversations([current.id])
          .then(([result]) => result)
          .catch(() => {
            failed = true;
            return null;
          })
      : null;
    if (turn !== current) return;
    current.failures = failed ? (current.failures ?? 0) + 1 : 0;
    if (current.failures >= FAILED_CHECKS) {
      if (settings.readReplies) speak([SAY.unreachable], false);
      else end();
      return;
    }
    const status = info?.execution_status;
    const message = info?.last_user_message_id;
    const answered =
      !!message && current.baseline !== undefined && message !== current.baseline;
    const running = ACTIVE_STATUSES.has(status);
    if (answered && current.stage === 'dictated') current.stage = 'waiting';
    if (current.stage === 'dictated' && Date.now() - current.dictated >= DICTATED_TIMEOUT_MS) {
      end();
      return;
    }
    if (answered && running) current.sawActive = true;
    const agentActed = !!info?.leaf_event_id && info.leaf_event_id !== message;
    const needsYou = status === 'waiting_for_confirmation';
    if (!answered || (running && !needsYou) || (!running && !current.sawActive && !agentActed)) {
      timer = setTimeout(checkReply, REPLY_CHECK_MS);
      return;
    }
    if (!settings.readReplies) {
      if (status === 'finished') listenAgain();
      else end();
    } else if (status === 'finished') {
      const result = await host.agentServer
        .request({ path: `/api/conversations/${current.id}/agent_final_response` })
        .catch(() => null);
      if (turn !== current) return;
      speak(spokenSentences(result?.response ?? ''), true);
    } else if (SAY[status]) {
      speak([SAY[status]], false);
    } else {
      end();
    }
  }

  // Reads the sentences, then, after a reply, listens again if you're still
  // looking at the conversation, or after a question ('ask'), listens for
  // the answer. Reading something else, such as with a Read aloud button,
  // ends the turn.
  function speak(sentences, again) {
    const done = () => (again ? listenAgain(again === 'ask') : end());
    if (!sentences.length || speechProblem()) {
      done();
      return;
    }
    const current = turn;
    current.stage = 'speaking';
    read(sentences, {
      onDone: () => {
        if (turn === current) done();
      },
      onStopped: () => {
        if (turn === current) end();
      },
    });
  }

  // Presses the mic, with Send when the mic stops and Listen again after a
  // reply both on, or for the answer to a question, after the listening
  // chime when it's on, so the chime isn't heard as you talking.
  function listenAgain(ask = false) {
    const { id } = turn;
    end();
    const allowed = () => (ask ? chatting() : again());
    if (!allowed()) return;
    const press = () => {
      const mic = findMic();
      if (!allowed() || document.hidden || openConversationId() !== id) return;
      if (!mic || mic.disabled || pressed(mic) || busy(mic)) return;
      asking = ask ? id : null;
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
    if (speechProblem()) return;
    unlocked = true;
    read(['']);
  }

  // A key press ends the turn, unless it's while you're talking, as dictation
  // takes keys too.
  function onKeyDown(event) {
    if (!at('waiting') && !at('speaking')) return;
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
    // Leaving the conversation ends its turn.
    if (turn?.id && openConversationId() !== turn.id) end();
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
      stopListening();
      end();
    }
  }

  return {
    refresh() {
      listen(on());
      if (!settings.handsFree) stopListening();
      if (!chatting() && turn) end();
    },
    onDomChange() {
      if (listening) onMicChange();
    },
    dispose() {
      listen(false);
      closeChimes();
    },
  };
}
