# Agent Canvas App: Voice

An [OpenHands](https://www.openhands.dev/) Agent Canvas app to talk with the agent: it reads the agent's replies aloud after you use Canvas's mic and listens again, hands-free if you like, adds read aloud buttons to the agent's messages, and understands a few spoken commands.

## Features

The settings page puts these in a card for each group. A setting that does nothing without another is greyed out until you turn that one on, and **Reset settings** offers to **Undo**.

### Voice chat

| Name | What it does |
| :-- | :-- |
| **Send when the mic stops** | After you speak a message with Canvas's mic, sends it. Say "stop" to press Canvas's Stop, "never mind" to send nothing, "repeat that" to hear the last reply again, or "new chat" to start one. |
| **Read replies aloud** | After you speak a message with Canvas's mic and it's sent, by you or by Send when the mic stops, reads the agent's reply aloud, keeping a phone's screen awake meanwhile. Code stays in the chat rather than being read out, and it tells you when the agent needs your confirmation or stops with an error. With Send when the mic stops on too, it then turns the mic back on for your next message. Pressing a key while it waits or reads, or opening another conversation, stops it. |
| **Listening chime** | Plays a short chime when Canvas listens again after reading a reply, so you know when to talk. |

With both Send when the mic stops and Read replies aloud on, it's a voice conversation: speak, and Canvas sends it, reads the reply aloud, then listens again. The settings page says what the two do together.

### Mic

| Name | What it does |
| :-- | :-- |
| **Hands-free** | Stops Canvas's mic once you stop talking, or after 10 seconds of silence, so with Send when the mic stops and Read replies aloud you never have to tap it. |
| **Pause before sending** | How long Hands-free waits after you stop talking before it stops the mic: Short (1.5 s), Medium (3 s, the default) or Long (5 s). |
| **Keyboard shortcut** | <kbd>Alt</kbd>+<kbd>V</kbd> starts or stops Canvas's mic, from the message box too. |

### Reading aloud

| Name | What it does |
| :-- | :-- |
| **Read aloud buttons** | Adds a button beside the copy button on the agent's messages that reads the message aloud, or stops reading it. <kbd>Esc</kbd> stops it too. |
| **Read with** | **Browser**, the default, reads aloud with your browser's voices. **Speech server** reads with a [speech server](#speech-server) of your own instead, such as [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI), for natural voices that keep what's read on your network. Its address, starting with `http://` or `https://`, and API key, if it has one, go underneath; the key is kept for the tab only, in `sessionStorage`. When the server can't be reached, fails or takes over 12 seconds for a sentence, your browser's voices read the rest instead, and the settings page says why. Read replies aloud and Read aloud buttons work with the server alone, in browsers that can't read aloud themselves. |
| **Voice** | With **Speech server**, which of the server's voices reads aloud, from its list; **Automatic** reads with its first, or its default when it has no list. Otherwise, which of your browser's English voices reads aloud. **Automatic** picks the best one for your region, as [Readium Speech](https://github.com/readium/speech) rates them. The list groups them by region, best first, with each one's quality and whether it sends what it reads online underneath, hides novelty voices, and reads a sample in each voice you pick, which **Preview** plays again. The settings page shows the voice picked, with the list folded under **Change voice**. |
| **Reading speed** | How fast replies and messages are read, from 0.75× to 2×. |
| **Volume** | How loud replies, messages and the listening chime are, from 25% to 100% of your device's volume. |

### Privacy

| Name | What it does |
| :-- | :-- |
| **Keep voice on this device** | On by default. Keeps your voice on your device: what's read aloud only uses voices that run on it, and what you say to Canvas's mic is only recognised on it, so neither goes to Google or Microsoft. With no voice on your device to read with, nothing is read. Voices count as online when the browser says so, or when they're named as Microsoft's online ones, have network ids, or are Google's without a local id. Without a **Voice input** server, Canvas's mic uses your browser's speech recognition, which this asks to work on your device: Chrome 139 and later can, once it downloads the language, which the settings page offers to do. Elsewhere Canvas's mic is blocked. Turn it off for the online voices, such as Edge's "Natural" ones and Chrome's Google voices, which often sound better. |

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

Send when the mic stops and Read replies aloud use Canvas's own mic. Without a **Voice input** server under Canvas's **Settings**, it uses your browser's speech recognition: with **Keep voice on this device** on, only Chrome 139 and later's on-device recognition, and otherwise, in Chrome, Google's. A [Whisper-compatible server](https://github.com/hwdsl2/scribecrate) of your own, under **Settings > Voice input**, keeps it on your network and works in Firefox too.

### Speech server

**Read with** > **Speech server** works with servers that have OpenAI's speech API: `POST /v1/audio/speech` to read each sentence, and `GET /v1/audio/voices`, if it has it, to list voices, as [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI) does. It can run beside a Whisper server for **Voice input**, with Docker:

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
- The settings page is an app page, which Canvas serves at `/extensions/openhands-app-voice/settings`, as it has no way for an app to add a page under Customize. The app adds the settings page to Customize's menu itself, after [Extras](https://github.com/RobLoach/agent-canvas-app-extras)' when that's installed too, and hides its own sidebar link.
- Canvas has no app API for its mic, chat or menus. The app works with Canvas's markup directly (its mic, message box, send and stop buttons, the agent's messages and Customize's menu), by the test ids in [`src/canvas.js`](src/canvas.js), so an OpenHands update that changes them can break a feature. A few seconds after you open a conversation or a Customize page, the app checks the ones that should be there are (the message box, send button, mic and Customize's menu), and the settings page warns about any it couldn't find.
- To keep Canvas's mic on your device, Keep voice on this device replaces the browser's `SpeechRecognition` and `webkitSpeechRecognition` with ones that start with `processLocally` set, or not at all where it can't be, while it's on. It reads Canvas's Voice input settings from `localStorage` (`openhands-transcription-endpoint`) to tell when Canvas sends what you say to your own server instead.
- Settings, and the parts of Canvas the app couldn't find, are kept in the browser's `localStorage`, under `openhands-voice:settings` and `:canvas`, so they're per browser rather than per backend. The speech server's API key is kept in `sessionStorage` instead, under `openhands-voice:speech-server-key`.
- While Read replies aloud waits for you to send or for a reply, it asks the Agent Server about that one conversation every 2 seconds. Hands-free opens a second stream from the mic to hear when you've stopped talking, as Canvas's mic gives no sign of it.

### Tests

The tests run `extension.js` against a Canvas-like page in [jsdom](https://github.com/jsdom/jsdom) with Node's built-in test runner. They need Node 20.19, 22.13 or 24 and newer.

```
npm ci
npm test
```

GitHub Actions runs them on every pull request and push to `main`.

`npm run check:canvas` opens a running Agent Canvas (`CANVAS_URL`, http://localhost:8000 by default, with the session key from `CANVAS_API_KEY` or `~/.openhands/agent-canvas/api-key.txt`) in Playwright's Chromium and reports which of the selectors the app depends on still match, without changing anything. It's not part of `npm test`; set `CANVAS_CONVERSATION` to a conversation id to check one other than the sidebar's first.

## License

[MIT](LICENSE)
