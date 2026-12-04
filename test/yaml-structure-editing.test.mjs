import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAllDocuments, isAlias, isScalar } from 'yaml';
import { editableYAMLStructure, applyYAMLNodeEdit, yamlNodeTemplates, yamlNodeInitialValue, formatStructureYAML } from '../src/utils/yamlStructureEditing.js';
const tree = editableYAMLStructure;
const edit = applyYAMLNodeEdit;
const value = text => parseAllDocuments(text, { merge: true }).map(doc => doc.toJS());

test('outline locates nested mappings, sequences, flow nodes, repeated keys and quoted keys', () => {
  const source = '# comment\nbooks:\n  - title: One\n  - title: Two\nflow: {"a:b": [1, 2]}\n';
  const [root] = tree(source);
  assert.equal(root.hideInAligned, true);
  assert.deepEqual(root.children[0].children.map(item => item.children[0].line), [3, 4]);
  assert.equal(root.children[1].children[0].key, 'a:b');
  assert.equal(root.children[1].closeLabel, '}');
  assert.equal(root.children[0].closeLabel, undefined);
});

test('rename and edit preserve comments, multiline strings, tags, flow syntax and anchors', () => {
  const source = '# header\nbase: &base {port: 80} # keep inline\ncopy: *base\nmessage: |\n  hello\n  world\ncustom: !custom text\n';
  const [root] = tree(source);
  const result = edit(source, root.children[0].children[0], 'edit', { key: 'port', value: '443', valueType: 'yaml' });
  for (const text of ['# header', '# keep inline', '&base', '*base', 'message: |', '!custom text', '{ port: 443 }']) assert.ok(result.formatted.includes(text), text);
  assert.equal(result.selected.key, 'port');
  assert.equal(result.selected.line, 2);
  assert.equal(value(result.formatted)[0].copy.port, 443);
  const renamed = edit(source, root.children[3], 'edit', { key: 'renamed', value: 'new text', valueType: 'string' });
  assert.match(renamed.formatted, /renamed: !custom/);
});

test('plain strings that resemble YAML values remain strings, including multiline text', () => {
  for (const input of ['true', 'null', '123', 'a: b', '*anchor', 'one\ntwo\n']) {
    const source = 'text: old\n';
    const result = edit(source, tree(source)[0].children[0], 'edit', { key: 'text', value: input, valueType: 'string' });
    assert.equal(value(result.formatted)[0].text, input);
  }
});

test('literal and folded multiline modes preserve the entered text and initial mode', () => {
  for (const [valueType, marker] of [['literal', '|'], ['folded', '>']]) {
    const source = '{}\n';
    const input = 'one\ntwo\n';
    const result = edit(source, tree(source)[0], 'add', { key: 'text', value: input, valueType });
    assert.ok(result.formatted.includes(marker));
    assert.equal(value(result.formatted)[0].text, input);
    assert.deepEqual(yamlNodeInitialValue(result.formatted, result.selected), { value: input, valueType });
  }
});

test('add children and siblings to mappings and sequences, including flow and empty containers', () => {
  for (const source of ['{}', '[]', 'a: 1\n', '- one\n', '{a: 1}', '[one]']) {
    const root = tree(source)[0];
    const result = edit(source, root, 'add', { key: 'new', value: 'nested: [1, 2]', valueType: 'yaml' });
    assert.equal(result.selected.container, 'object');
    assert.equal(result.selected.children[0].container, 'array');
    const data = value(result.formatted)[0];
    assert.deepEqual(Array.isArray(data) ? data.at(-1) : data.new, { nested: [1, 2] });
    if (root.children.length) {
      const sibling = edit(source, root.children[0], 'add', { key: 'sibling', value: 'null', valueType: 'yaml', placement: 'sibling' });
      assert.equal(sibling.selected.path.at(-1), 1);
    }
  }
});

test('delete first, middle, last and only entries without destroying comments elsewhere', () => {
  for (const source of ['# keep\na: 1\nb: 2\nc: 3\n', '- one\n- two\n- three\n', 'a: 1\n', '- one\n']) {
    const root = tree(source)[0];
    for (const node of root.children) {
      const result = edit(source, node, 'delete');
      assert.equal(tree(result.formatted)[0].children.length, root.children.length - 1);
      assert.equal(result.selected, null);
    }
  }
});

test('multiple documents, directives and end markers survive edits with correct selection', () => {
  const source = '%YAML 1.2\n---\na: 1\n...\n---\na: 2\n';
  const roots = tree(source);
  assert.equal(roots.length, 2);
  assert.equal(roots[1].line, 5);
  const result = edit(source, roots[1].children[0], 'edit', { key: 'renamed', value: '3', valueType: 'yaml' });
  assert.deepEqual(value(result.formatted), [{ a: 1 }, { renamed: 3 }]);
  assert.match(result.formatted, /%YAML 1.2/);
  assert.match(result.formatted, /\.\.\./);
  assert.equal(result.selected.docIndex, 1);
  assert.equal(result.selected.key, 'renamed');
});

test('anchors, aliases and merge keys can be edited without expanding references', () => {
  const source = 'base: &defaults\n  port: 80\nconfig:\n  <<: *defaults\n';
  const root = tree(source)[0];
  const result = edit(source, root, 'add', { key: 'copy', value: '*defaults', valueType: 'yaml' });
  assert.ok(isAlias(result.selected.ast));
  assert.equal(value(result.formatted)[0].config.port, 80);
  const added = edit(source, root, 'add', { key: 'newBase', value: '{}', valueType: 'yaml', anchor: 'new' });
  assert.match(added.formatted, /&new/);
  const changed = edit(source, root.children[0], 'edit', { key: 'base', value: '{port: 90}', valueType: 'yaml' });
  assert.match(changed.formatted, /&defaults/);
  assert.equal(value(changed.formatted)[0].config.port, 90);
  const renamed = edit(source, root.children[0], 'edit', { key: 'base', value: '{port: 100}', valueType: 'yaml', anchor: 'renamed' });
  assert.match(renamed.formatted, /&renamed/);
  assert.match(renamed.formatted, /\*renamed/);
  assert.equal(value(renamed.formatted)[0].config.port, 100);
  assert.throws(() => edit(source, root.children[0], 'delete'), /alias/i);
  assert.throws(() => edit(source, root, 'add', { key: 'bad', value: '*missing', valueType: 'yaml' }), /alias/i);
  assert.throws(() => edit(source, root, 'add', { key: 'bad', value: '{}', valueType: 'yaml', anchor: 'defaults' }), /already exists/);
});

test('cyclic aliases are finite outline leaves; templates contain no anchors or copied data', () => {
  const source = 'root: &root\n  name: Private\n  self: *root\n  items: [{id: 42}]\n';
  const root = tree(source)[0];
  assert.equal(root.children[0].children[1].children.length, 0);
  const templates = yamlNodeTemplates(root);
  assert.deepEqual(value(templates[0].value)[0], { name: null, self: null, items: [{ id: null }] });
  assert.doesNotMatch(templates[0].value, /Private|42|&root|\*root/);
});

test('templates preserve quoted and complex keys and replace merge references with empty mappings', () => {
  const source = 'base: &defaults {private: 42}\nconfig:\n  <<: *defaults\n  enabled: true\nliteral:\n  "<<": secret\n  ? [a, b]\n  : private\n';
  const root = tree(source)[0];
  const templates = yamlNodeTemplates(root);
  assert.equal(root.children[1].children[0].key, '<<');
  assert.deepEqual(value(templates[1].value)[0], { enabled: null });
  assert.match(templates[1].value, /<<: \{\}/);
  assert.match(templates[2].value, /"<<": null/);
  assert.doesNotMatch(templates[2].value, /secret|private/);
  assert.doesNotThrow(() => tree(templates[2].value));
  assert.throws(() => tree('config:\n  <<: 3\n'), /merge key/);
});

test('reject duplicate names, invalid YAML and document root deletion; allow root editing', () => {
  const source = 'a: 1\nb: 2\n';
  const root = tree(source)[0];
  assert.throws(() => edit(source, root, 'add', { key: 'a', value: 'x' }), /already exists/);
  assert.throws(() => edit(source, root.children[0], 'edit', { key: 'b', value: 'x' }), /already exists/);
  assert.throws(() => edit(source, root, 'delete'), /root/);
  assert.throws(() => edit(source, root, 'edit', { value: '[broken', valueType: 'yaml' }));
  assert.deepEqual(value(edit(source, root, 'edit', { value: '[]', valueType: 'yaml' }).formatted), [[]]);
  assert.deepEqual(value(edit('', tree('')[0], 'edit', { value: 'a: 1', valueType: 'yaml' }).formatted), [{ a: 1 }]);
});

test('formatter keeps YAML-specific syntax instead of round-tripping through plain objects', () => {
  const source = '# header\na: &base {x: 1}\nb: *base\n---\nmessage: >\n  text\n';
  const result = formatStructureYAML(source);
  for (const part of ['# header', '&base', '*base', '---', 'message: >']) assert.ok(result.includes(part));
  assert.equal(parseAllDocuments(result).length, 2);
});
