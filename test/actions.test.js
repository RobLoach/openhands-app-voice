import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeAction, pendingActions } from '../src/actions.js';

// An ActionEvent as the Agent Server gives it, with its tool's action.
const actionEvent = (action, extra = {}) => ({
  id: 'a1',
  source: 'agent',
  thought: [],
  action,
  tool_name: 'terminal',
  tool_call_id: 'call-a1',
  llm_response_id: 'response-1',
  security_risk: 'LOW',
  summary: null,
  kind: 'ActionEvent',
  ...extra,
});

test('describes what each tool does, and what to', () => {
  const cases = [
    [{ kind: 'TerminalAction', command: 'npm test' }, 'run a command: npm test'],
    [{ kind: 'FileEditorAction', command: 'str_replace', path: 'src/app.js' }, 'edit a file: src/app.js'],
    [{ kind: 'FileEditorAction', command: 'create', path: 'notes.md' }, 'create a file: notes.md'],
    [{ kind: 'FileEditorAction', command: 'view', path: 'README.md' }, 'read a file: README.md'],
    [{ kind: 'WriteFileAction', file_path: 'a.txt', content: 'hi' }, 'write a file: a.txt'],
    [{ kind: 'BrowserNavigateAction', url: 'https://example.com/' }, 'open a web page: example.com'],
    [{ kind: 'BrowserClickAction', index: 3 }, 'use the browser'],
  ];
  for (const [action, said] of cases) {
    assert.deepEqual(describeAction(actionEvent(action)), { shown: said, spoken: said });
  }
});

test('cuts a long command short on screen, and leaves it out aloud', () => {
  const command = `git commit -m "${'word '.repeat(30).trim()}"`;
  const { shown, spoken } = describeAction(actionEvent({ kind: 'TerminalAction', command }));
  assert.equal(shown.length, 'run a command: '.length + 80);
  assert.ok(shown.endsWith('…'));
  assert.equal(spoken, 'run a command');
});

test("says a long page by its host, and the action's summary when there is one", () => {
  const url = 'https://example.com/a/very/long/path/to/some/page/that/goes/on';
  const page = describeAction(actionEvent({ kind: 'BrowserNavigateAction', url }));
  assert.equal(page.spoken, 'open a web page: example.com');

  const summarized = actionEvent(
    { kind: 'TerminalAction', command: 'npm ci && npm run build && npm test' },
    { summary: 'Install, build and test the project.' },
  );
  assert.deepEqual(describeAction(summarized), {
    shown: 'run a command: npm ci && npm run build && npm test',
    spoken: 'install, build and test the project',
  });
});

test("falls back to the summary, then the tool's name", () => {
  const mcp = { kind: 'MCPToolAction', data: {} };
  assert.deepEqual(describeAction(actionEvent(mcp, { tool_name: 'fetch', summary: 'Fetch the docs' })), {
    shown: 'fetch the docs',
    spoken: 'fetch the docs',
  });
  assert.deepEqual(describeAction(actionEvent(mcp, { tool_name: 'fetch' })), {
    shown: 'use a tool: fetch',
    spoken: 'use a tool: fetch',
  });
  assert.equal(describeAction(actionEvent(null, { tool_name: '' })).shown, 'do something');
});

test("finds the agent's latest actions with nothing back yet, oldest first", () => {
  const events = [
    { id: 'o2', kind: 'ObservationEvent', action_id: 'b2', tool_call_id: 'call-b2' },
    actionEvent({ kind: 'TerminalAction', command: 'ls' }, { id: 'b3', tool_call_id: 'call-b3', llm_response_id: 'r2' }),
    actionEvent({ kind: 'TerminalAction', command: 'pwd' }, { id: 'b2', tool_call_id: 'call-b2', llm_response_id: 'r2' }),
    actionEvent({ kind: 'TerminalAction', command: 'id' }, { id: 'b1', tool_call_id: 'call-b1', llm_response_id: 'r2' }),
    { id: 'u1', kind: 'MessageEvent', source: 'user' },
    // From an earlier response, never answered, as a run that was stopped.
    actionEvent({ kind: 'TerminalAction', command: 'old' }, { id: 'a0', llm_response_id: 'r1' }),
  ];
  assert.deepEqual(
    pendingActions(events).map(({ id }) => id),
    ['b1', 'b3'],
  );
  // Rejected, or failed, they're answered too.
  const answered = [
    { id: 'r', kind: 'UserRejectObservation', action_id: 'b1', tool_call_id: 'call-b1' },
    { id: 'e', kind: 'AgentErrorEvent', tool_call_id: 'call-b3' },
    ...events,
  ];
  assert.deepEqual(pendingActions(answered), []);
  assert.deepEqual(pendingActions(undefined), []);
});
