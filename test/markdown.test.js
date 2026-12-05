import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainText, speakableLinks } from '../src/markdown.js';

test('reads a bare URL as a link to its host', () => {
  assert.equal(plainText('Open https://www.example.com/docs.'), 'Open a link to example.com.');
  assert.equal(plainText('(see https://example.com/a)'), '(see a link to example.com)');
  assert.equal(speakableLinks('Go to https://user:pw@host.com/x now'), 'Go to a link to host.com now');
});

test('reads an autolink as a link and an email autolink as the address', () => {
  assert.equal(plainText('See <https://example.com/docs> now.'), 'See a link to example.com now.');
  assert.equal(plainText('Email me at <rob@example.com>.'), 'Email me at rob@example.com.');
  assert.equal(plainText('Email <mailto:rob@example.com>'), 'Email rob@example.com');
});

test('strips HTML tags', () => {
  assert.equal(plainText('Line one<br>and <b>bold</b> text'), 'Line one and bold text');
});

test('strips emphasis but keeps a lone asterisk', () => {
  assert.equal(plainText('Very *soft*, **loud** and ***both***.'), 'Very soft, loud and both.');
  assert.equal(plainText('*a **b** c* and ~~gone~~ `code`'), 'a b c and gone code');
  assert.equal(plainText('2 * 3 = 6'), '2 * 3 = 6');
  assert.equal(plainText('a*b'), 'a*b');
  assert.equal(plainText('Match *.js and *.ts files'), 'Match *.js and *.ts files');
  assert.equal(plainText('Use __this__ and _that_ but not snake_case_name'), 'Use this and that but not snake_case_name');
});

test('strips headings, lists, quotes and rules, line by line', () => {
  assert.equal(plainText('# Title\n\n- one\n* two\n1. three\n- [x] done\n> quote\n---\nend'), 'Title\none\ntwo\nthree\ndone\nquote\nend');
});

test('drops code fences and reads table cells as a list', () => {
  assert.equal(plainText('Run:\n```sh\nnpm test\n```\nDone.'), 'Run:\nDone.');
  assert.equal(plainText('| Name | Age |\n|---|:-:|\n| Rob | 40 |'), 'Name, Age\nRob, 40');
});

test('reads links and images by their text and cuts on a word boundary', () => {
  assert.equal(plainText('Read [the docs](https://example.com) ![logo](x.png)'), 'Read the docs logo');
  assert.equal(plainText('word '.repeat(10), 22), 'word word word word…');
});
