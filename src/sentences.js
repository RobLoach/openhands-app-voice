// Text as speech: split into sentences, a reply's Markdown stripped and its
// code left on screen, and the agent's messages on the page read in full.

import { canvasLanguage, MESSAGE_ACTIONS } from './canvas.js';
import { plainText, speakableLinks } from './markdown.js';

// Replies are cut to this many characters, and read a sentence at a time,
// as Chrome stops reading a long utterance after about 15 seconds.
const MAX_SPOKEN = 1500;

// Sentences longer than this are read in pieces, for the same reason.
export const MAX_SENTENCE = 200;

// A long sentence in pieces, broken at its last comma or semicolon that
// leaves a piece at least half as long, else at a space.
function piecesOf(sentence) {
  const pieces = [];
  let rest = sentence;
  while (rest.length > MAX_SENTENCE) {
    const head = rest.slice(0, MAX_SENTENCE);
    const pause = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '));
    const space = head.lastIndexOf(' ');
    const end = pause > MAX_SENTENCE / 2 ? pause + 1 : space > 0 ? space : MAX_SENTENCE;
    pieces.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  return [...pieces, rest];
}

// Text split into sentences in Canvas's language, or in one go for a
// language the browser doesn't know, with long ones in pieces.
function sentencesOf(text) {
  let segments;
  try {
    segments = [...new Intl.Segmenter(canvasLanguage(), { granularity: 'sentence' }).segment(text)];
  } catch {
    segments = [{ segment: text }];
  }
  return segments.map(({ segment }) => segment.trim()).filter(Boolean).flatMap(piecesOf);
}

// A reply as speech: Markdown stripped, code left on screen, and lines,
// such as list items and headings, as separate sentences. A cut reply ends
// by pointing to the chat, rather than with plainText's trailing ellipsis.
export function spokenSentences(markdown) {
  const text = markdown.replace(/```[\s\S]*?(?:```|$)/g, ' The code is in the chat. ');
  const spoken = plainText(text, MAX_SPOKEN);
  const cut = spoken !== plainText(text, Infinity);
  const sentences = (cut ? spoken.slice(0, -1) : spoken).split('\n').flatMap(sentencesOf);
  return cut ? [...sentences, 'The rest is in the chat.'] : sentences;
}

// One of the agent's messages on the page as speech, read in full, with
// paragraphs, items and cells as separate sentences, and bare URLs read
// as links to their hosts.
export function messageSentences(article) {
  const copy = article.cloneNode(true);
  for (const node of copy.querySelectorAll(`${MESSAGE_ACTIONS}, button`)) node.remove();
  for (const code of copy.querySelectorAll('pre')) code.replaceWith(' The code is in the chat. ');
  for (const block of copy.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote')) {
    block.append('\n');
  }
  return copy.textContent.split(/\n+/).flatMap((line) => sentencesOf(speakableLinks(line.replace(/\s+/g, ' '))));
}
