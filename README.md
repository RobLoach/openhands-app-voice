# OpenHands App: Voice

An [OpenHands](https://www.openhands.dev/) Agent Canvas app to talk with the agent: it reads the agent's replies aloud after you use Canvas's mic and listens again, stopping the mic when you pause if you like, adds read aloud buttons to the agent's messages, and understands a few voice commands, each of which you can turn off.

## Features

The settings page lists these under a heading for each group, laid out as Canvas's own settings pages are. A setting that does nothing without another is hidden until you turn that one on, and **Reset settings** offers to **Undo**.

### Voice input

| Name | What it does |
| :-- | :-- |
| **Keyboard shortcut** | Lets <kbd>Alt</kbd>+<kbd>V</kbd> start or stop Canvas's mic, as listed below. |
| **Stop the mic when I pause** | Stops Canvas's mic once you stop talking, or after 10 seconds of silence. With Send when the mic stops, Read replies aloud and Listen again after a reply on too (as it is by default), you never have to tap it. |
| **Pause length** | How long to wait before the mic stops: 1, 1.5, 2, 3 (the default), 4 or 5 seconds. |
| **Send when the mic stops** | After you speak a message with Canvas's mic, sends it, unless it's one of the voice commands below that's on. |
| **Listen again after a reply** | On by default. With Send when the mic stops on, turns Canvas's mic back on once the agent replies, after reading the reply when Read replies aloud is on. Turn it off to speak one message at a time. |
| **Listening chime** | With Send when the mic stops and Listen again after a reply on, plays a short chime when Canvas listens again after a reply, so you know when to talk. |

#### Keyboard shortcuts

| Keys | What it does |
| :-- | :-- |
| <kbd>Alt</kbd>+<kbd>V</kbd> | Starts or stops Canvas's mic, from the message box too, with Keyboard shortcut on. |
| <kbd>Esc</kbd> | Stops a Read aloud button reading. |
| Any key | Stops a reply being read or waited on, but not while the mic listens. Alt, Ctrl, Shift and ⌘ alone don't. |

#### Voice commands

With Send when the mic stops on, a switch for each thing you can say instead of a message. A command that's off is sent to the agent as what you said.

| Name | Say | What it does |
| :-- | :-- | :-- |
| **Stop** | "stop", "stop it" or "pause" | On by default. Presses Canvas's Stop, for a run you talked over, and says "Stopped." |
| **Never mind** | "never mind", "nevermind" or "cancel" | On by default. Sends nothing. |
| **Repeat** | "repeat", "repeat that" or "say that again" | On by default. Reads the last reply again. Does nothing on the new chat page. |
| **New chat** | "new chat", "new conversation", "start a new chat" or "start a new conversation" | On by default. Starts a new conversation and turns the mic on there, even with Listen again after a reply off, so what you say next is its first message. |
| **Next chat** | "next chat", "next conversation", "go to the next chat" or "go to the next conversation" | On by default. Opens the conversation below this one in the sidebar, or its first on the new chat page, says "Next chat:" and its title, and turns the mic on there, even with Listen again after a reply off. At the bottom it says "There's no next chat." |
| **Previous chat** | "previous chat", "previous conversation", "go to the previous chat" or "go to the previous conversation" | On by default. Opens the conversation above this one in the sidebar, says "Previous chat:" and its title, and turns the mic on there, even with Listen again after a reply off. At the top, or on the new chat page, it says "There's no previous chat." |
| **Confirm actions** | "yes", "yeah", "yep", "sure", "yes, do it", "approve" or "go ahead"; "no", "nope", "naw", "reject", "don't" or "stop" | On by default. When the agent asks you to confirm an action, it says what the agent wants to do and asks you to say yes or no, showing a Yes/No dialog too, and your answer isn't sent to the agent. Yes accepts the action and no rejects it, as Canvas's buttons do; anything else, or closing the dialog, leaves it for you to confirm on screen. |
| **Archive chat** | "archive chat", "archive this chat", "archive conversation" or "archive this conversation" | On by default, as you can unarchive it in Canvas. Archives the conversation, keeping its other tags, like pinned, then opens a new chat and says "Archived." It doesn't ask first. |
| **Delete chat** | "delete chat", "delete this chat", "delete conversation" or "delete this conversation" | Off by default. Asks "Delete this chat? Say yes to delete it.", also in a dialog with **Yes** and **No** buttons, and listens for your answer, which isn't sent to the agent. "Yes", "yeah", "yep", "sure", "yes, delete it" or "delete" deletes it, opens a new chat and says "Deleted."; anything else says "Kept it." |

### Voice output

| Name | What it does |
| :-- | :-- |
| **Keep voice on this device** | On by default. Reads aloud and recognises what you say only on this device, so neither goes to Google or Microsoft. Recognition needs Chrome 139 or later, or a Voice input server, while a feature you talk to Canvas's mic with is on; otherwise Canvas's mic is left alone. Turn it off for online voices, such as Edge's "Natural" ones and Chrome's Google voices, which often sound better. |
| **Read replies aloud** | After you speak a message with Canvas's mic and it's sent, reads the agent's reply aloud, keeping a phone's screen awake meanwhile, though it may sleep after 2 minutes of waiting for a long run. Code stays in the chat, and it tells you when the agent needs your confirmation or stops with an error. Pressing a key while it waits or reads, or opening another conversation, stops it. |
| **Talk over replies** | With Read replies aloud on, start talking while a reply is read to stop it and turn Canvas's mic on, as pressing it does, so you can cut in hands-free. A cough or a word or two doesn't count. The reply reaches the mic too, which the browser tries to take out, so it works best with headphones. |
| **Read aloud buttons** | Adds a button beside the copy button on the agent's messages that reads the message aloud, or stops reading it. <kbd>Esc</kbd> stops it too. |
| **Read with** | **Browser**, the default, reads aloud with your browser's voices. **Speech server** reads with a [speech server](#speech-server) of your own instead, such as [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI), for natural voices that keep what's read on your network. Its address, starting with `http://` or `https://`, the **Model** it reads with, if not OpenAI's `tts-1`, and API key, if it has one, go underneath; the key is kept for the tab only, in `sessionStorage`. When the server can't be reached, fails, takes over 12 seconds to start answering, or a minute to send a sentence, your browser's voices read the rest instead, and the settings page says why, with the server's own reason when it gives one. Read replies aloud and Read aloud buttons work with the server alone, in browsers that can't read aloud themselves. |
| **Voice** | With **Speech server**, which of the server's voices reads aloud, from its list; **Automatic** reads with its first, or its default when it has no list. A voice picked for another server that this one doesn't list is kept, but Automatic reads instead. Otherwise, which of your browser's English voices reads aloud. **Automatic** picks the best one for your region, as [Readium Speech](https://github.com/readium/speech) rates them. The list shows each voice's quality and whether it's online, and reads a sample when you pick one, which **Preview** plays again. |
| **Reading speed** | How fast replies and messages are read, from 0.75× to 2×. |
| **Volume** | How loud replies, messages and the listening chime are, from 25% to 100% of your device's volume. |

## Install

Voice is checked against Agent Canvas with OpenHands Agent Server 1.59. It needs a local Agent Server, as Canvas doesn't offer apps on OpenHands Cloud backends.

1. Visit **Customize > Apps** (`/apps`)
2. Click **Add app** at the top right
3. For the App source, enter:
   ```
   github:RobLoach/openhands-app-voice
   ```
4. Click **Install**
5. **Enable** the Voice app
6. Open **Customize > Voice**, under Apps, and turn on the features you want

Without a **Voice input** server under Canvas's **Settings**, Canvas's mic uses your browser's speech recognition. A [Whisper-compatible server](https://github.com/hwdsl2/scribecrate) of your own keeps it on your network and works in Firefox too.

### Speech server

**Read with** > **Speech server** works with servers that have OpenAI's speech API: `POST /v1/audio/speech` to read each sentence, as `pcm` audio at 24 kHz, which plays as it arrives, and `GET /v1/audio/voices`, if it has it, to list voices, as [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI) does. The last minute or so of audio is kept for the tab, so reading a message or a voice's sample again doesn't ask the server again. It can run beside a Whisper server for **Voice input**, with Docker:

```yaml
# compose.yaml
services:
  kokoro:
    image: ghcr.io/remsky/kokoro-fastapi-cpu:latest
    ports:
      - "8880:8880"
```

Run `docker compose up -d`, then enter `http://localhost:8880/v1` as the **Speech server** under **Customize > Voice**. Canvas runs in your browser, which only lets it ask another address for speech when that answers with CORS headers, which Kokoro-FastAPI already sends, letting any site use it, so it needs no proxy for them.

Browsers block an `http://` server from an `https://` Canvas, unless it's on `localhost`, so serve it over HTTPS then, e.g. with a reverse proxy such as [Caddy](https://caddyserver.com/) in place of the `ports` above. To only let Canvas use it, set Canvas's address with `>`, which waits for Kokoro-FastAPI's response and replaces its `*`, rather than leaving two headers, which browsers refuse:

```
# Caddyfile
tts.example.com {
	header >Access-Control-Allow-Origin "https://canvas.example.com"
	reverse_proxy kokoro:8880
}
```

## Development

- The app's source is in [`src/`](src), one module per feature, from [`src/index.js`](src/index.js). Canvas loads an app from one file, so `npm run build` bundles them, and [Readium Speech](https://github.com/readium/speech), with Rollup into [`extension.js`](extension.js), which is checked in. `npm test` builds it first, and CI checks it matches `src/`.
- Readium Speech finds, rates and ranks the browser's voices, from its recommended voices. Only its English ones are bundled so far, as the app only reads English; `LANGUAGES` in [`rollup.config.js`](rollup.config.js) adds others. The licenses of what it bundles are in [`THIRD_PARTY_LICENSES.txt`](THIRD_PARTY_LICENSES.txt), which the build writes too.
- The settings page is an app page, which Canvas serves at `/extensions/openhands-app-voice/settings`, as it has no way for an app to add a page under Customize. The app adds the settings page to Customize's menu itself, after [Extras](https://github.com/RobLoach/openhands-app-extras)' when that's installed too, and hides its own sidebar link.
- Canvas has no app API for its mic, chat or menus. The app works with Canvas's markup directly (its mic, message box, send and stop buttons, the agent's messages, the sidebar's conversations and Customize's menu), by the test ids in [`src/canvas.js`](src/canvas.js), so an OpenHands update that changes them can break a feature. A few seconds after you open a conversation or a Customize page, the app checks the ones that should be there are (the message box, send button, mic and Customize's menu), and the settings page warns about any it couldn't find.
- Keep voice on this device counts voices as online when the browser says so, or when they're named as Microsoft's online ones, have network ids, or are Google's without a local id. With no voice on your device to read with, nothing is read.
- To keep Canvas's mic on your device, Keep voice on this device replaces the browser's `SpeechRecognition` and `webkitSpeechRecognition` with ones that start with `processLocally` set while it's on and so is Keyboard shortcut, Stop the mic when I pause, Send when the mic stops or Read replies aloud, or don't start at all where it can't be, which blocks Canvas's mic. Chrome 139 and later can, once it downloads the language, which the settings page offers to do. It reads Canvas's Voice input settings from `localStorage` (`openhands-transcription-endpoint`) to tell when Canvas sends what you say to your own server instead.
- Settings, and the parts of Canvas the app couldn't find, are kept in the browser's `localStorage`, under `openhands-voice:settings` and `:canvas`, so they're per browser rather than per backend. The speech server's API key is kept in `sessionStorage` instead, under `openhands-voice:speech-server-key`.
- While Read replies aloud waits for you to send or for a reply, or Send when the mic stops waits for one to listen again after or to hear the agent ask you to confirm, it asks the Agent Server about that one conversation every 2 seconds, then every 5 after a minute, and every 10 after 5 minutes, and half a second after Canvas's Stop button goes, as a run stops. Confirm actions reads what the agent wants to do from the Agent Server's `/api/conversations/{id}/events/search`, and answers by posting to its `/api/conversations/{id}/events/respond_to_confirmation`. Stop the mic when I pause opens a second stream from the mic to hear when you've stopped talking, as Canvas's mic gives no sign of it. Talk over replies opens one too while a reply is read, with the browser's echo cancellation, to hear you start.

### Tests

The tests run `extension.js` against a Canvas-like page in [jsdom](https://github.com/jsdom/jsdom) with Node's built-in test runner. They need Node 24 or newer, as Readium Speech does.

```
npm ci
npm test
```

GitHub Actions runs them on every pull request and push to `main`.

`npm run check:canvas` opens a running Agent Canvas (`CANVAS_URL`, http://localhost:8000 by default, with the session key from `CANVAS_API_KEY` or `~/.openhands/agent-canvas/api-key.txt`) in Playwright's Chromium and reports which of the selectors the app depends on still match, without changing anything. It's not part of `npm test`; set `CANVAS_CONVERSATION` to a conversation id to check one other than the sidebar's first.

### Releases

1. Bump `"version"` in [`canvas-extension.json`](canvas-extension.json)
2. Merge it to `main`

Once the tests pass, GitHub Actions tags `v<version>` and publishes a release, whose generated notes are the changelog.

## License

[MIT](LICENSE)
