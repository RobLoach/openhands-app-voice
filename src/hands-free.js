// Stop the mic when I pause: stops Canvas's mic once you stop talking, from the mic's
// level on a second stream, as Canvas's own recognition gives no sign until
// it's stopped. Talk over replies hears you start talking the same way.

import { audioContextClass, closeAudio } from './audio.js';
import { chosen } from './settings.js';

// It listens to the mic's level every LEVEL_MS: once you've talked for
// SPEECH_MS, a pause as long as Pause length stops the mic, as
// does saying nothing for QUIET_MS.
const LEVEL_MS = 50;
const SPEECH_MS = 250;
const QUIET_MS = 10000;
const MIN_LEVEL = 0.015;

// Listens for you to stop talking, then calls onSilence, until stopped by
// what it returns.
export function silenceDetector(onSilence) {
  const pause = chosen('pauseBeforeSending');
  let spoke = 0;
  let quiet = 0;
  let elapsed = 0;
  return watchMic(true, (loud) => {
    elapsed += LEVEL_MS;
    if (loud) {
      spoke += LEVEL_MS;
      quiet = 0;
    } else {
      quiet += LEVEL_MS;
    }
    const talked = spoke >= SPEECH_MS;
    if ((talked && quiet >= pause) || (!talked && elapsed >= QUIET_MS)) {
      onSilence();
      return true;
    }
    return false;
  });
}

// Talk over replies: listens for you to start talking, then calls onSpeech,
// until stopped by what it returns. What's read aloud reaches the mic too,
// so it asks the browser to take it out, and waits for TALK_OVER_MS of
// talking, which a short gap between words takes back as much as it lasts.
const TALK_OVER_MS = 400;
export function speechDetector(onSpeech) {
  let spoke = 0;
  return watchMic({ echoCancellation: true, noiseSuppression: true }, (loud) => {
    spoke = Math.max(0, spoke + (loud ? LEVEL_MS : -LEVEL_MS));
    if (spoke < TALK_OVER_MS) return false;
    onSpeech();
    return true;
  });
}

// Hears the mic's level on a stream of its own, with the audio constraints
// given, every LEVEL_MS, telling
// onLevel whether it's loud, until onLevel says it's done or it's stopped by
// what it returns.
function watchMic(audio, onLevel) {
  let stopped = false;
  let stream = null;
  let context = null;
  let timer = 0;

  async function start() {
    const Context = audioContextClass();
    if (!Context || !window.navigator.mediaDevices?.getUserMedia) return;
    try {
      stream = await window.navigator.mediaDevices.getUserMedia({ audio });
    } catch {
      return;
    }
    if (stopped) {
      stop();
      return;
    }
    context = new Context();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    // The room's own level, so a noisy one still reads as quiet: it drops to
    // any quieter moment, such as between words, and creeps up otherwise.
    let floor = MIN_LEVEL;
    const tick = () => {
      if (stopped) return;
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += sample * sample;
      const level = Math.sqrt(sum / samples.length);
      floor = Math.min(level, floor) * 0.998 + level * 0.002;
      if (onLevel(level > Math.max(MIN_LEVEL, floor * 2.5))) {
        stop();
        return;
      }
      timer = setTimeout(tick, LEVEL_MS);
    };
    timer = setTimeout(tick, LEVEL_MS);
  }

  function stop() {
    stopped = true;
    clearTimeout(timer);
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = null;
    closeAudio(context);
    context = null;
  }

  // The mic is let go of if its level can't be heard.
  start().catch(stop);
  return stop;
}
