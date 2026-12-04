import test from 'node:test';
import assert from 'node:assert/strict';
import { editableJSONStructure, jsonNodeChange, changedJSONNode, jsonNodeTemplates } from '../src/utils/jsonStructureEditing.js';
const apply = (text, node, action, key, value) => {
  const change = jsonNodeChange(text, node, action, key, value);
  return text.slice(0, change.from) + change.insert + text.slice(change.to);
};
test('templates retain nested shape and replace all leaf values with null', () => {
  const text = '{"book":{"id":123,"title":"Private","available":true,"meta":{"price":4.5},"tags":["secret",null],"empty":{}},"simple":1}';
  const [root] = editableJSONStructure(text);
  const templates = jsonNodeTemplates(root);
  assert.equal(templates.length, 1);
  assert.deepEqual(JSON.parse(templates[0].value), { id: null, title: null, available: null, meta: { price: null }, tags: [null, null], empty: {} });
  const formatted = JSON.stringify(JSON.parse(apply(text, root, 'add', 'newBook', templates[0].value)), null, 2);
  const selected = changedJSONNode(formatted, root, 'add', 'newBook');
  assert.deepEqual(JSON.parse(formatted.slice(selected.from, selected.to)), JSON.parse(templates[0].value));
  assert.deepEqual(JSON.parse(formatted).book, JSON.parse(text).book);
});
test('array items can use existing object and array shapes, including empty containers', () => {
  const text = '[{"name":"Private","nested":[{"id":42}]},[],{},5]';
  const [root] = editableJSONStructure(text);
  const templates = jsonNodeTemplates(root);
  assert.equal(templates.length, 3);
  assert.equal(templates[0].label, 'Item [0] (object)');
  assert.deepEqual(JSON.parse(templates[0].value), { name: null, nested: [{ id: null }] });
  assert.equal(templates[1].value, '[]');
  assert.equal(templates[2].value, '{}');
  assert.deepEqual(jsonNodeTemplates(editableJSONStructure('{}')[0]), []);
});
test('template keys remain literal, including __proto__ and escaped property names', () => {
  const [root] = editableJSONStructure('{"source":{"__proto__":{"id":1},"a\\\"b":2}}');
  const value = JSON.parse(jsonNodeTemplates(root)[0].value);
  assert.equal(Object.hasOwn(value, '__proto__'), true);
  assert.deepEqual(value.__proto__, { id: null });
  assert.equal(value['a"b'], null);
});
test('compact JSON includes nested, escaped and empty property names', () => {
  const [root] = editableJSONStructure('{"":1,"a\\\"b":[true,{}]}');
  assert.equal(root.children[0].key, '');
  assert.equal(root.children[1].key, 'a"b');
  assert.equal(root.children[1].children.length, 2);
});
test('edit renames properties and preserves unrelated source', () => {
  const text = '{\n  "x": 1,\n  "other": 2\n}';
  const result = apply(text, editableJSONStructure(text)[0].children[0], 'edit', 'new', '[false]');
  assert.equal(result, '{\n  "new": [false],\n  "other": 2\n}');
});
test('delete first, middle, last and only children of objects and arrays', () => {
  for (const text of ['{"a":1,"b":2,"c":3}', '[1,2,3]', '{"a":1}', '[1]']) {
    const [root] = editableJSONStructure(text);
    root.children.forEach((node, index) => {
      const result = JSON.parse(apply(text, node, 'delete'));
      assert.equal(Object.keys(result).length, root.children.length - 1);
      if (Array.isArray(result)) assert.deepEqual(result, JSON.parse(text).filter((_, i) => i !== index));
    });
  }
});
test('add to populated and empty objects and arrays', () => {
  for (const text of ['{}', '[]', '{"a":1}', '[1]', '{\n  "a": 1\n}']) {
    const [root] = editableJSONStructure(text);
    const result = JSON.parse(apply(text, root, 'add', 'new', '{"nested":true}'));
    assert.deepEqual(Array.isArray(result) ? result.at(-1) : result.new, { nested: true });
  }
});
test('reject invalid values, duplicate keys and root deletion', () => {
  const text = '{"a":1,"b":2}';
  const [root] = editableJSONStructure(text);
  assert.throws(() => apply(text, root, 'add', 'a', 'null'), /already exists/);
  assert.throws(() => apply(text, root.children[0], 'edit', 'b', 'null'), /already exists/);
  assert.throws(() => apply(text, root, 'edit', '', 'oops'));
  assert.throws(() => apply(text, root, 'delete'), /root/);
  assert.throws(() => editableJSONStructure('{'));
});

test('formatted structure deletion undoes and redoes as one isolated edit', async () => {
  const { EditorState } = await import('@codemirror/state');
  const { history, isolateHistory, undo, redo } = await import('@codemirror/commands');
  const original = '{"first":1,"second":[2,3]}';
  const [root] = editableJSONStructure(original);
  const updated = JSON.stringify(JSON.parse(apply(original, root.children[1], 'delete')), null, 2);
  let state = EditorState.create({ doc: original, extensions: [history()] });
  const target = { get state() { return state; }, dispatch(transaction) { state = transaction.state; } };
  state = state.update({
    changes: { from: 0, to: state.doc.length, insert: updated },
    annotations: isolateHistory.of('full'),
    userEvent: 'input.structure',
  }).state;
  assert.equal(undo(target), true);
  assert.equal(state.doc.toString(), original);
  assert.equal(redo(target), true);
  assert.equal(state.doc.toString(), updated);
});


test('select the changed node after formatting, renaming and adding array items', () => {
  const text = '{"nested":{"old":1,"items":[0]},"other":true}';
  const [root] = editableJSONStructure(text);
  const nested = root.children[0];
  const cases = [
    [nested.children[0], 'edit', 'renamed', '"text"', 'renamed'],
    [nested, 'add', 'new', '{}', 'new'],
    [nested.children[1], 'add', '', '[true]', 1],
    [root, 'edit', '', '[]', undefined],
    [root, 'add', '0', 'false', '0'],
  ];
  for (const [node, action, key, value, expectedKey] of cases) {
    const formatted = JSON.stringify(JSON.parse(apply(text, node, action, key, value)), null, 2);
    const selected = changedJSONNode(formatted, node, action, key);
    assert.ok(selected);
    assert.equal(selected.key, expectedKey);
    assert.deepEqual(JSON.parse(formatted.slice(selected.from, selected.to)), JSON.parse(value));
    assert.equal(selected.line, formatted.slice(0, selected.entryFrom).split('\n').length);
  }
  assert.equal(changedJSONNode('{}', nested, 'delete'), null);
});
