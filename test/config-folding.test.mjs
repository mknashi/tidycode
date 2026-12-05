import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { ensureSyntaxTree, foldable, StreamLanguage } from '@codemirror/language';
import { yaml } from '@codemirror/lang-yaml';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { tomlFolding } from '../src/utils/codemirror/tomlFolding.js';

function stateFor(doc, extensions) {
  const state = EditorState.create({ doc, extensions });
  ensureSyntaxTree(state, doc.length, 1000);
  return state;
}
function fold(state, number) {
  const line = state.doc.line(number);
  return foldable(state, line.from, line.to);
}
const tomlState = doc => stateFor(doc, [StreamLanguage.define(toml), tomlFolding]);

test('YAML folds nested mappings, sequences, and block strings', () => {
  const state = stateFor('server:\n  hosts:\n    - localhost\n    - example.com\n  description: |\n    first line\n    second line\n', yaml());
  for (const line of [1, 2, 5]) assert.ok(fold(state, line), `line ${line}`);
  assert.equal(fold(state, 3), null);
});

test('TOML table folds stop before the next table, including arrays of tables', () => {
  const state = tomlState('[server]\nhost = "localhost"\nport = 8080\n\n[[products]]\nname = "first"\n[[products]]\nname = "second"\n');
  for (const line of [1, 5, 7]) assert.ok(fold(state, line));
  assert.equal(state.doc.sliceString(fold(state, 1).from, fold(state, 1).to), '\nhost = "localhost"\nport = 8080');
  assert.equal(state.doc.sliceString(fold(state, 5).from, fold(state, 5).to), '\nname = "first"');
  assert.equal(fold(state, 2), null);
});

test('TOML multiline values fold without consuming closing delimiters', () => {
  const state = tomlState('values = [\n  [\n    1,\n    2\n  ],\n  3\n]\ntext = """\nhello\nworld\n"""\nsingle = [1, 2]\n');
  for (const line of [1, 2, 8]) assert.ok(fold(state, line));
  assert.equal(state.doc.sliceString(fold(state, 1).to, fold(state, 1).to + 1), ']');
  assert.equal(state.doc.sliceString(fold(state, 8).to, fold(state, 8).to + 3), '"""');
  assert.equal(fold(state, 12), null);
});

test('TOML ignores headers inside strings and tolerates incomplete edits', () => {
  const state = tomlState('text = """\n[fake]\n"""\n[empty]\n');
  assert.equal(fold(state, 2), null);
  assert.equal(fold(state, 4), null);
  const incomplete = tomlState('[server]\nvalues = [\n');
  assert.equal(fold(incomplete, 1), null);
  const repaired = incomplete.update({ changes: { from: incomplete.doc.length, insert: '1]\n' } }).state;
  assert.ok(fold(repaired, 1));
});
