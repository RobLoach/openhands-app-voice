// Text with each bare URL read as a link to its host, without any user
// name, password or www., stopping before trailing punctuation and a
// closing parenthesis.
export function speakableLinks(text) {
  return text.replace(/https?:\/\/(?:[^\s/?#@]*@)?(?:www\.)?([^\s/?#:)]+)[^\s)]*?(?=[.,;:!?]*(?:[\s)]|$))/g, 'a link to $1');
}

// Replies are Markdown, which is read out as raw text. Strip the syntax,
// read a bare or <autolinked> URL as a link to its host and an autolinked
// email as its address, keep a lone * such as 2 * 3 or *.js, keep a line
// break between lines, such as list items, headings and table rows, whose
// cells are read as a list, and cut on a word boundary without splitting
// an emoji.
export function plainText(markdown, max = 200) {
  const stripped = markdown
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*(?::?-+:?\s*)?$/gm, ' ')
    .replace(/^\s*\|(.*?)\|?\s*$/gm, (_, cells) => cells.split('|').map((cell) => cell.trim()).join(', '))
    .replace(/<(https?:\/\/[^\s<>]+)>/gi, '$1')
    .replace(/<(?:mailto:)?([^\s<>@]+@[^\s<>@]+)>/gi, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/\[\^[^\]]*\]:?/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
  const text = speakableLinks(stripped)
    .replace(/^\s*([-*_])(?:\s*\1){2,}\s*$/gm, ' ')
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, '')
    .replace(/(?<!\w)(__?)(?=\S)(.+?)(?<=\S)\1(?!\w)/g, '$2')
    .replace(/(?<!\w)(\*\*\*?)(?=\S)(.+?)(?<=\S)\1(?!\w)/g, '$2')
    .replace(/(?<!\w)\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?!\w)/g, '$1')
    .replace(/\*{2,}|~~|`+/g, '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const cut = chars.slice(0, max).join('');
  const space = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('\n'));
  return `${(space > cut.length / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
