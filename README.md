# OpenHands App: Voice

An [OpenHands](https://www.openhands.dev/) Agent Canvas app to talk with the agent: it reads the agent's replies aloud after you use Canvas's mic and listens again, hands-free if you like, adds read aloud buttons to the agent's messages, and understands a few spoken commands, each of which you can turn off.

## Features

The settings page lists these under a heading for each group, laid out as Canvas's own settings pages are. A setting that does nothing without another is hidden until you turn that one on, and **Reset settings** offers to **Undo**.

### Voice input

| Name | What it does |
| :-- | :-- |
| **Keyboard shortcut** | <kbd>Alt</kbd>+<kbd>V</kbd> starts or stops Canvas's mic, from the message box too. |
| **Hands-free** | Stops Canvas's mic once you stop talking, or after 10 seconds of silence, so with Send when the mic stops and Read replies aloud you never have to tap it. |
| **Pause before sending** | How long Hands-free waits after you stop talking before it stops the mic: Short (1.5 s), Medium (3 s, the default) or Long (5 s). |
| **Send when the mic stops** | After you speak a message with Canvas's mic, sends it, unless it's one of the voice commands below that's on. |
| **Listen again after a reply** | On by default. With Send when the mic stops on, turns Canvas's mic back on once the agent replies, for your next message, after reading the reply when Read replies aloud is on. Turn it off to speak one message at a time. |
| **Listening chime** | With Listen again after a reply on, plays a short chime when Canvas listens again after a reply, so you know when to talk. |

#### Voice commands

With Send when the mic stops on, a switch for each thing you can say instead of a message. A command that's off is sent to the agent as what you said.

| Name | Say | What it does |
| :-- | :-- | :-- |
| **Stop** | "stop", "stop it" or "pause" | On by default. Presses Canvas's Stop, for a run you talked over. |
| **Never mind** | "never mind", "nevermind" or "cancel" | On by default. Sends nothing. |
| **Repeat** | "repeat", "repeat that" or "say that again" | On by default. Reads the last reply again. |
| **New chat** | "new chat", "new conversation", "start a new chat" or "start a new conversation" | On by default. Starts a new conversation and turns the mic on there, even with Listen again after a reply off, so what you say next is its first message. |
| **Confirm actions** | "yes", "yes, do it", "approve" or "go ahead"; "no", "reject", "don't" or "stop" | On by default. Not a command, but your answer when the agent asks you to confirm an action: it asks "The agent needs your confirmation. Say yes or no." and turns the mic on for your answer, even with Read replies aloud or Listen again after a reply off. Yes accepts the action and no rejects it, as Canvas's buttons do, and it waits for the agent to go on, reading its reply or listening again as usual; anything else, or nothing, leaves it for you to confirm on screen. Your answer isn't sent to the agent. Off, it only says the agent needs your confirmation, with Read replies aloud on. |
| **Archive chat** | "archive chat", "archive this chat", "archive conversation" or "archive this conversation" | On by default, as you can unarchive it in Canvas. Archives the conversation, as Canvas does, keeping its other tags, like pinned, then opens a new chat and says "Archived." It doesn't ask first, or turn the mic on after. |
| **Delete chat** | "delete chat", "delete this chat", "delete conversation" or "delete this conversation" | Off by default. Asks "Delete this chat? Say yes to delete it." and turns the mic on for your answer, even with Listen again after a reply off. "Yes", "yes, delete it" or "delete" deletes the conversation and opens a new chat; anything else, or nothing, keeps it. Your answer isn't sent to the agent. |

### Voice output

| Name | What it does |
| :-- | :-- |
| **Keep voice on this device** | On by default. Keeps your voice on your device: what's read aloud only uses voices that run on it, and what you say to Canvas's mic is only recognised on it, so neither goes to Google or Microsoft. With no voice on your device to read with, nothing is read. Voices count as online when the browser says so, or when they're named as Microsoft's online ones, have network ids, or are Google's without a local id. Without a **Voice input** server under Canvas's **Settings**, its mic uses your browser's speech recognition, which this asks to work on your device: Chrome 139 and later can, once it downloads the language, which the settings page offers to do. Elsewhere Canvas's mic is blocked. Turn it off for the online voices, such as Edge's "Natural" ones and Chrome's Google voices, which often sound better. |
| **Read replies aloud** | After you speak a message with Canvas's mic and it's sent, by you or by Send when the mic stops, reads the agent's reply aloud, keeping a phone's screen awake meanwhile. Code stays in the chat rather than being read out, and it tells you when the agent needs your confirmation or stops with an error. With Send when the mic stops and Listen again after a reply on too, it then turns the mic back on for your next message. Pressing a key while it waits or reads, or opening another conversation, stops it. |
| **Read aloud buttons** | Adds a button beside the copy button on the agent's messages that reads the message aloud, or stops reading it. <kbd>Esc</kbd> stops it too. |
| **Voice** | Which of your browser's English voices reads aloud. **Automatic** picks the best one for your region, as [Readium Speech](https://github.com/readium/speech) rates them. The list groups them by region, best first, with each one's quality and whether it sends what it reads online underneath, hides novelty voices, and reads a sample in each voice you pick, which **Preview** plays again. The settings page shows the voice picked above the list, which scrolls when it's long. |
| **Reading speed** | How fast replies and messages are read, from 0.75× to 2×. |
| **Volume** | How loud replies, messages and the listening chime are, from 25% to 100% of your device's volume. |

With both Send when the mic stops and Read replies aloud on, it's a voice conversation: speak, and Canvas sends it, reads the reply aloud, then, with Listen again after a reply on, as it is by default, listens again. With Read replies aloud off, it listens again once the reply arrives, without reading it.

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

## Development

- The app's source is in [`src/`](src), one module per feature, from [`src/index.js`](src/index.js). Canvas loads an app from one file, so `npm run build` bundles them, and [Readium Speech](https://github.com/readium/speech), with Rollup into [`extension.js`](extension.js), which is checked in. `npm test` builds it first, and CI checks it matches `src/`.
- Readium Speech finds, rates and ranks the browser's voices, from its recommended voices. Only its English ones are bundled so far, as the app only reads English; `LANGUAGES` in [`rollup.config.js`](rollup.config.js) adds others. The licenses of what it bundles are in [`THIRD_PARTY_LICENSES.txt`](THIRD_PARTY_LICENSES.txt), which the build writes too.
- The settings page is an app page, which Canvas serves at `/extensions/openhands-app-voice/settings`, as it has no way for an app to add a page under Customize. The app adds the settings page to Customize's menu itself, after [Extras](https://github.com/RobLoach/openhands-app-extras)' when that's installed too, and hides its own sidebar link.
- Canvas has no app API for its mic, chat or menus. The app works with Canvas's markup directly (its mic, message box, send and stop buttons, the agent's messages and Customize's menu), by the test ids in [`src/canvas.js`](src/canvas.js), so an OpenHands update that changes them can break a feature. A few seconds after you open a conversation or a Customize page, the app checks the ones that should be there are (the message box, send button, mic and Customize's menu), and the settings page warns about any it couldn't find.
- To keep Canvas's mic on your device, Keep voice on this device replaces the browser's `SpeechRecognition` and `webkitSpeechRecognition` with ones that start with `processLocally` set, or not at all where it can't be, while it's on. It reads Canvas's Voice input settings from `localStorage` (`openhands-transcription-endpoint`) to tell when Canvas sends what you say to your own server instead.
- Settings, and the parts of Canvas the app couldn't find, are kept in the browser's `localStorage`, under `openhands-voice:settings` and `:canvas`, so they're per browser rather than per backend.
- While Read replies aloud waits for you to send or for a reply, or Send when the mic stops waits for one to listen again after or to hear the agent ask you to confirm, it asks the Agent Server about that one conversation every 2 seconds. Confirm actions answers by posting to the Agent Server's `/api/conversations/{id}/events/respond_to_confirmation`. Hands-free opens a second stream from the mic to hear when you've stopped talking, as Canvas's mic gives no sign of it.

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
