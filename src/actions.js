// What the agent wants to do when it asks you to confirm: its actions still
// waiting, from the Agent Server's events, in plain words, to show and to say.

// How long an action's command, path or page can be on screen, and said.
const SHOWN_MAX = 80;
const SPOKEN_MAX = 40;

// The actions waiting for your confirmation, oldest first, from the
// conversation's events, newest first: the agent's latest actions, from its
// last response, with no observation, rejection or error for them yet.
export function pendingActions(events) {
  const answered = new Set();
  const pending = [];
  let latest;
  for (const event of events ?? []) {
    if (event.kind !== 'ActionEvent') {
      if (event.action_id) answered.add(event.action_id);
      if (event.tool_call_id) answered.add(event.tool_call_id);
      continue;
    }
    latest ??= event.llm_response_id;
    if (event.llm_response_id !== latest) break;
    if (!answered.has(event.id) && !answered.has(event.tool_call_id)) pending.unshift(event);
  }
  return pending;
}

// What a file editor's command does to its file.
const FILE_COMMANDS = { view: 'read a file', create: 'create a file' };

const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const page = (url) => oneLine(url).replace(/^https?:\/\//, '').replace(/\/$/, '');

// An action as what it does and what it does it to, as Canvas words its
// tools, and that as it's said, when it's different.
function plain(action) {
  switch (action?.kind) {
    case 'TerminalAction':
    case 'ExecuteBashAction':
      return ['run a command', action.command];
    case 'FileEditorAction':
    case 'StrReplaceEditorAction':
    case 'PlanningFileEditorAction':
      return [FILE_COMMANDS[action.command] ?? 'edit a file', action.path];
    case 'ReadFileAction':
      return ['read a file', action.file_path];
    case 'WriteFileAction':
      return ['write a file', action.file_path];
    case 'EditAction':
      return ['edit a file', action.file_path];
    case 'BrowserNavigateAction':
      return ['open a web page', page(action.url), page(action.url).split('/')[0]];
    default:
      return action?.kind?.startsWith('Browser') ? ['use the browser'] : [];
  }
}

// An action in plain words, to follow "The agent wants to": as shown, with
// its command, path or page cut short, and as said, by the agent's own
// summary of it when there is one, as long commands aren't read out.
// Others are the summary, or the tool's name.
export function describeAction(event) {
  const [phrase, detail, said = detail] = plain(event?.action);
  let summary = oneLine(event?.summary).replace(/[.!?]+$/, '');
  if (/^\p{Lu}\p{Ll}/u.test(summary)) summary = summary[0].toLowerCase() + summary.slice(1);
  if (!phrase) {
    const tool = oneLine(event?.tool_name);
    const fallback = summary || (tool ? `use a tool: ${tool}` : 'do something');
    return { shown: clip(fallback, SHOWN_MAX), spoken: fallback };
  }
  const shown = oneLine(detail) ? `${phrase}: ${clip(oneLine(detail), SHOWN_MAX)}` : phrase;
  const short = oneLine(said);
  const spoken = summary || (short && short.length <= SPOKEN_MAX ? `${phrase}: ${short}` : phrase);
  return { shown, spoken };
}
