// Checks the selectors this app depends on against a running Agent Canvas:
// npm run check:canvas. It only opens pages: the home page, a conversation
// and Customize > Apps. CANVAS_URL is Canvas's address, CANVAS_API_KEY its
// session API key (or ~/.openhands/agent-canvas/api-key.txt) and
// CANVAS_CONVERSATION the conversation to open, the sidebar's first by default.

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import {
  AGENT_MESSAGE,
  CANVAS_DIALOG,
  CARD_TITLE,
  COMPOSER,
  CONVERSATION_CARD,
  CONVERSATION_PATH,
  CUSTOMIZE_APPS,
  MESSAGE_ACTIONS,
  MIC,
  SEND,
  STOP,
} from '../src/canvas.js';
import { APP_SIDEBAR_LINKS, appSidebarLink } from '../src/customize.js';
import { OWN_ATTR } from '../src/dom.js';

const { name: APP_NAME } = JSON.parse(
  readFileSync(new URL('../canvas-extension.json', import.meta.url), 'utf8'),
);

const CHAT = ['home', 'conversation'];
// Each selector, the pages it's looked for on, and whether Canvas always has
// it there. A selector only seen in some states, e.g. the stop button while
// the agent runs, is "not seen" when missing rather than a failure. A within
// entry counts matches inside each of those elements, for :scope selectors,
// and a cardLink entry the cards whose link is to a conversation.
const SELECTORS = [
  { name: 'Message box', selector: COMPOSER, pages: CHAT, always: true },
  { name: 'Mic', selector: MIC, pages: CHAT, always: true },
  { name: 'Send button', selector: SEND, pages: CHAT, always: true },
  { name: 'Stop button', selector: STOP, pages: ['conversation'], always: false },
  { name: 'Agent messages', selector: AGENT_MESSAGE, pages: ['conversation'], always: false },
  { name: 'Message actions', selector: MESSAGE_ACTIONS, within: AGENT_MESSAGE, pages: ['conversation'], always: false },
  { name: 'Conversation cards', selector: CONVERSATION_CARD, pages: ['conversation'], always: true },
  { name: 'Conversation card links', selector: CONVERSATION_CARD, cardLink: true, pages: ['conversation'], always: true },
  { name: 'Conversation card titles', selector: CARD_TITLE, pages: ['conversation'], always: true },
  { name: 'Dialogs', selector: CANVAS_DIALOG, pages: CHAT, always: false },
  { name: 'App settings sidebar link', selector: appSidebarLink(APP_NAME), pages: ['home'], always: false },
  { name: 'App sidebar links', selector: APP_SIDEBAR_LINKS, pages: ['home'], always: false },
  { name: 'Customize Apps link', selector: CUSTOMIZE_APPS, pages: ['apps'], always: true },
];

const base = new URL(process.env.CANVAS_URL || 'http://localhost:8000');
const keyFile = join(homedir(), '.openhands', 'agent-canvas', 'api-key.txt');
const apiKey =
  process.env.CANVAS_API_KEY?.trim() ||
  (existsSync(keyFile) ? readFileSync(keyFile, 'utf8').trim() : '');

// A problem reaching Canvas, rather than with its markup.
class SetupError extends Error {}
function fail(message) {
  throw new SetupError(message);
}

let browser;
try {
  browser = await chromium.launch();
} catch (error) {
  console.error(
    `Couldn't start Chromium (${error.message.split('\n')[0]}).\n` +
      'Install the one playwright-core expects with: npx playwright-core install chromium',
  );
  process.exit(2);
}

try {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  // Canvas keeps its backends in localStorage: point it at its own ingress,
  // with the session key, past its first-run onboarding.
  await context.addInitScript((key) => {
    if (key) {
      localStorage.setItem(
        'openhands-backends',
        JSON.stringify([
          { id: 'default-local', name: 'Local', host: location.origin, apiKey: key, kind: 'local' },
        ]),
      );
      localStorage.setItem('openhands-active-backend', 'default-local');
    }
    localStorage.setItem('openhands-onboarded', '1');
  }, apiKey);
  // Only Canvas itself: no telemetry or other third parties.
  await context.route((url) => url.origin !== base.origin, (route) => route.abort());
  const page = await context.newPage();
  let rejected = false;
  page.on('response', (response) => {
    if (response.status() === 401 && new URL(response.url()).pathname.startsWith('/api/')) {
      rejected = true;
    }
  });

  const open = async (path, ready) => {
    await page
      .goto(new URL(path, base).href, { waitUntil: 'networkidle' })
      .catch((error) => fail(`Couldn't open ${base.origin}${path}: ${error.message.split('\n')[0]}`));
    await page.waitForSelector(ready, { timeout: 20000 }).catch(() => {});
    // Let late chat events and lazy panels render.
    await page.waitForTimeout(1500);
  };
  // Canvas's own elements only: this app, if it's installed, marks what it
  // adds with OWN_ATTR.
  const count = (entry) =>
    page.evaluate(
      ({ selector, within, cardLink, own, path }) => {
        const scopes = within ? [...document.querySelectorAll(within)] : [document];
        const pattern = new RegExp(path, 'i');
        return scopes
          .flatMap((scope) => [...scope.querySelectorAll(selector)])
          .filter((element) => !element.closest(`[${own}]`))
          .filter((card) => {
            if (!cardLink) return true;
            const href = card.closest('a[href]')?.getAttribute('href');
            return href && pattern.test(new URL(href, location.href).pathname);
          }).length;
      },
      {
        selector: entry.selector,
        within: entry.within,
        cardLink: !!entry.cardLink,
        own: OWN_ATTR,
        path: CONVERSATION_PATH.source,
      },
    );

  const results = [];
  const visited = {};
  async function check(pageName) {
    visited[pageName] = new URL(page.url()).pathname;
    for (const entry of SELECTORS.filter(({ pages }) => pages.includes(pageName))) {
      const matched = await count(entry);
      results.push({ entry, pageName, matched });
    }
  }

  await open('/', COMPOSER);
  if (await page.$('[data-testid="first-run-onboarding-screen"]')) {
    fail(
      `Canvas at ${base.origin} is asking for a backend: set CANVAS_API_KEY ` +
        `or put its session API key in ${keyFile}.`,
    );
  }
  if (rejected) {
    fail(`Canvas's Agent Server at ${base.origin} rejected the session API key.`);
  }
  await check('home');

  // The sidebar's first link to a conversation.
  const id =
    process.env.CANVAS_CONVERSATION ||
    (await page.evaluate((path) => {
      for (const link of document.querySelectorAll('a[href]')) {
        const href = link.getAttribute('href');
        const id = new URL(href, location.href).pathname.match(new RegExp(path, 'i'))?.[1];
        if (id) return id;
      }
      return null;
    }, CONVERSATION_PATH.source));
  if (id) {
    await open(`/conversations/${id}`, COMPOSER);
    await check('conversation');
  }

  await open('/apps', CUSTOMIZE_APPS);
  await check('apps');

  console.log(`Agent Canvas at ${base.origin}`);
  for (const [pageName, path] of Object.entries(visited)) {
    console.log(`  ${pageName.padEnd(13)} ${path}`);
  }
  if (!id) console.log('  conversation  none in the sidebar, so not checked');
  console.log('');
  const width = Math.max(...SELECTORS.map(({ name }) => name.length));
  let missing = 0;
  for (const { entry, pageName, matched } of results) {
    let result = String(matched);
    if (!matched && entry.always) {
      result = 'MISSING';
      missing++;
    } else if (!matched) {
      result = 'not seen';
    }
    console.log(`${entry.name.padEnd(width)}  ${pageName.padEnd(12)}  ${result}`);
  }
  console.log('');
  console.log(
    missing
      ? `${missing} selector(s) Canvas should always have are missing.`
      : 'Every selector Canvas should always have matched.',
  );
  process.exitCode = missing ? 1 : 0;
} catch (error) {
  if (!(error instanceof SetupError)) throw error;
  console.error(error.message);
  process.exitCode = 2;
} finally {
  await browser.close();
}
