import test from 'node:test';
import assert from 'node:assert/strict';
import { parse as parseValue } from 'smol-toml';
import { TomlFormatter } from '../src/services/formatters/TomlFormatter.js';
import { editableTOMLStructure as tree, applyTOMLNodeEdit as edit, tomlNodeInitialValue, tomlNodeTemplates, formatStructureTOML } from '../src/utils/tomlStructureEditing.js';

const find = (root, path) => path.reduce((node, key) => node.children.find(child => child.key === key), root);

test('outline distinguishes tables, table arrays, inline tables, dotted keys and ordinary arrays', () => {
  const source = '"root.key" = { x = 1 }\nvalues = [1, [2]]\n[database]\ndotted.key = 3\n[[users]]\nname="one"\n[users.meta]\nid=1\n[[users]]\nname="two"\n';
  const root = tree(source)[0];
  assert.equal(root.hideInAligned, true);
  assert.equal(root.children[0].kind, 'inline-table');
  assert.equal(root.children[0].children[0].line, 1);
  assert.equal(find(root, ['values', 1, 0]).line, 2);
  assert.equal(find(root, ['database', 'dotted', 'key']).line, 4);
  assert.equal(find(root, ['users']).kind, 'array-tables');
  assert.equal(find(root, ['users', 0, 'meta', 'id']).line, 8);
  assert.equal(find(root, ['users', 1, 'name']).line, 10);
});

test('formatting preserves comments and exact TOML literals while normalizing punctuation', () => {
  const source = '# heading\n[ database ] # keep\nhex=0xDEAD_BEEF\nbig=9223372036854775807\nfloat=+inf\nlocal=1979-05-27T07:32:00\ndate=1979-05-27\ntime=07:32:00.123\ntext=\'C:\\path\'\ninline={x=1,y=[1,2]}\n';
  const result = formatStructureTOML(source);
  for (const text of ['# heading', '# keep', '0xDEAD_BEEF', '9223372036854775807', '+inf', '1979-05-27T07:32:00', '07:32:00.123', "'C:\\path'", '[database]', 'inline = { x = 1, y = [1, 2] }']) assert.ok(result.includes(text), text);
  assert.equal(formatStructureTOML(result), result);
});

test('edit values and rename quoted keys without changing unrelated source data', () => {
  const source = '# heading\n"old.key" = 1 # inline\nother = 0xFF\n';
  const result = edit(source, tree(source)[0].children[0], 'edit', { key: 'new.key', value: 'true', valueType: 'string' });
  assert.deepEqual(parseValue(result.formatted), { 'new.key': 'true', other: 255 });
  assert.match(result.formatted, /# heading/);
  assert.match(result.formatted, /# inline/);
  assert.match(result.formatted, /0xFF/);
  assert.equal(result.selected.key, 'new.key');
});

test('string modes preserve text, escapes, multiline content and literal backslash-n', () => {
  for (const valueType of ['string', 'literal', 'multiline', 'multiline-literal']) {
    const value = valueType === 'literal' ? 'C:\\new\\path' : 'line one\\n literal\nline two\n';
    const source = 'text = "old"\n';
    const result = edit(source, tree(source)[0].children[0], 'edit', { key: 'text', value, valueType });
    assert.equal(parseValue(result.formatted).text, value, valueType);
    assert.deepEqual(tomlNodeInitialValue(result.formatted, result.selected), { value, valueType });
  }
  const source = 'text="old"';
  assert.throws(() => edit(source, tree(source)[0].children[0], 'edit', { key: 'text', value: "can't", valueType: 'literal' }), /literal/);
});

test('add fields, inline tables, arrays, and dotted keys in the proper scope', () => {
  let source = 'title="root"\n[database]\nport=80\n[other]\nkeep=true\n';
  let root = tree(source)[0];
  const added = edit(source, find(root, ['database']), 'add', { key: 'host', value: 'localhost' });
  assert.equal(parseValue(added.formatted).database.host, 'localhost');
  assert.equal(parseValue(added.formatted).other.keep, true);
  assert.equal(added.selected.key, 'host');
  const dotted = edit(source, root, 'add', { key: 'new.nested', dottedKey: true, value: '[1, 2]', valueType: 'toml' });
  assert.deepEqual(parseValue(dotted.formatted).new.nested, [1, 2]);
  assert.deepEqual(dotted.selected.path, ['new', 'nested']);
  const quoted = edit(source, root, 'add', { key: 'new.nested', value: '{ enabled = true }', valueType: 'toml' });
  assert.deepEqual(parseValue(quoted.formatted)['new.nested'], { enabled: true });
  for (const input of ['items = []', 'items = [1, 2]', 'items = {}', 'items = {x=1}']) {
    const node = tree(input)[0].children[0];
    const result = edit(input, node, 'add', { key: 'new', value: '3', valueType: 'toml' });
    const data = parseValue(result.formatted).items;
    assert.equal(Array.isArray(data) ? data.at(-1) : data.new, 3);
  }
});

test('delete first, middle, last and single array/inline-table entries with trailing commas and comments', () => {
  for (const source of ['items=[1,2,3]', 'items=[1,]', 'items=[\n  1, # comment\n  2,\n]', 'items={a=1,b=2,c=3}', 'items={a=1}']) {
    const root = tree(source)[0].children[0];
    for (const node of root.children) {
      const result = edit(source, node, 'delete');
      assert.equal(tree(result.formatted)[0].children[0].children.length, root.children.length - 1);
    }
  }
});

test('edit, rename and delete tables including nested headers while preserving unrelated tables', () => {
  const source = '# heading\nroot=1\n[database] # header comment\nhost="old" # inline\n[other]\nkeep=true\n[database.pool]\nsize=2\n';
  const node = find(tree(source)[0], ['database']);
  const initial = tomlNodeInitialValue(source, node);
  assert.match(initial.value, /# header comment/);
  assert.match(initial.value, /\[pool\]/);
  const renamed = edit(source, node, 'edit', { key: 'db.new', value: initial.value, valueType: 'table' });
  assert.deepEqual(parseValue(renamed.formatted)['db.new'], { host: 'old', pool: { size: 2 } });
  assert.deepEqual(parseValue(renamed.formatted).other, { keep: true });
  assert.match(renamed.formatted, /# header comment/);
  assert.match(renamed.formatted, /# inline/);
  const deleted = edit(source, node, 'delete');
  assert.deepEqual(parseValue(deleted.formatted), { root: 1, other: { keep: true } });
});

test('create nested tables and arrays of tables with matching headers automatically', () => {
  const source = 'root=1\n';
  const root = tree(source)[0];
  const table = edit(source, root, 'add', { key: 'server', valueType: 'table', value: 'port=80\n[tls]\nenabled=true' });
  assert.deepEqual(parseValue(table.formatted).server, { port: 80, tls: { enabled: true } });
  assert.equal(table.selected.kind, 'table');
  const array = edit(source, root, 'add', { key: 'books', valueType: 'array-tables', value: 'title=""\n[details]\nedition=0' });
  assert.deepEqual(parseValue(array.formatted).books, [{ title: '', details: { edition: 0 } }]);
  assert.deepEqual(array.selected.path, ['books', 0]);
});

test('array-of-table entries edit, add and delete within the correct parent instance', () => {
  const source = '[[parents]]\nname="a"\n[[parents.children]]\nname="x"\n[parents.children.meta]\nid=1\n[[parents]]\nname="b"\n[[parents.children]]\nname="y"\n';
  const root = tree(source)[0];
  const firstGroup = find(root, ['parents', 0, 'children']);
  const appended = edit(source, firstGroup, 'add', { valueType: 'table', value: 'name="z"' });
  assert.deepEqual(parseValue(appended.formatted).parents[0].children.map(child => child.name), ['x', 'z']);
  assert.equal(parseValue(appended.formatted).parents[1].children[0].name, 'y');
  const entry = firstGroup.children[0];
  const initial = tomlNodeInitialValue(source, entry);
  const changed = edit(source, entry, 'edit', { valueType: 'table', value: initial.value.replace('"x"', '"edited"') });
  assert.equal(parseValue(changed.formatted).parents[0].children[0].name, 'edited');
  assert.equal(parseValue(changed.formatted).parents[0].children[0].meta.id, 1);
  const removed = edit(source, entry, 'delete');
  assert.equal(parseValue(removed.formatted).parents[0].children, undefined);
  assert.equal(parseValue(removed.formatted).parents[1].children[0].name, 'y');
});

test('rename array-table groups updates all matching headers and nested tables', () => {
  const source = '[[users]]\nname="one"\n[users.meta]\nid=1\n[[users]]\nname="two"\n';
  const result = edit(source, tree(source)[0].children[0], 'edit', { key: 'people', valueType: 'rename' });
  assert.deepEqual(parseValue(result.formatted).people, [{ name: 'one', meta: { id: 1 } }, { name: 'two' }]);
  assert.equal(result.selected.kind, 'array-tables');
});

test('implicit dotted tables can be changed without swallowing later root assignments', () => {
  const source = 'a.x=1\nother=2\na.y=3\n';
  const node = tree(source)[0].children[0];
  const result = edit(source, node, 'edit', { key: 'b', valueType: 'table', value: 'x=10\ny=20' });
  assert.deepEqual(parseValue(result.formatted), { other: 2, b: { x: 10, y: 20 } });
  const inline = 'item={a.x=1,a.y=2,b=3}';
  const implicit = find(tree(inline)[0], ['item', 'a']);
  const renamed = edit(inline, implicit, 'edit', { key: 'new', valueType: 'rename' });
  assert.deepEqual(parseValue(renamed.formatted).item, { new: { x: 1, y: 2 }, b: 3 });
  assert.deepEqual(parseValue(edit(inline, implicit, 'delete').formatted).item, { b: 3 });
  const added = edit(inline, implicit, 'add', { key: 'z', value: '4', valueType: 'toml' });
  assert.equal(parseValue(added.formatted).item.a.z, 4);
});

test('templates preserve types and nested shape without copying values or comments or using null', () => {
  const source = '[book]\n# secret\ntitle="Private"\nprice=42.5\nenabled=true\nwhen=2026-12-02\n[book.details]\nedition=3\n[[authors]]\nname="Alice"\n';
  const templates = tomlNodeTemplates(source, tree(source)[0]);
  const book = templates.find(template => template.label.startsWith('book'));
  assert.equal(book.valueType, 'table');
  assert.deepEqual(parseValue(book.value).details, { edition: 0 });
  assert.equal(parseValue(book.value).title, '');
  assert.equal(parseValue(book.value).enabled, false);
  assert.match(book.value, /1970-01-01/);
  assert.doesNotMatch(book.value, /Private|secret|42\.5|2026|null/);
  const authors = templates.find(template => template.label.startsWith('authors'));
  assert.equal(authors.valueType, 'array-tables');
  assert.equal(parseValue(authors.value).name, '');
  const result = edit(source, tree(source)[0], 'add', { key: 'newBook', value: book.value, valueType: book.valueType });
  assert.equal(parseValue(result.formatted).newBook.details.edition, 0);
});

test('invalid values, duplicate keys, null and conflicting table scopes are blocked', () => {
  const source = 'a=1\nb=2\n';
  const root = tree(source)[0];
  assert.throws(() => edit(source, root, 'delete'), /root/);
  assert.throws(() => edit(source, root, 'add', { key: 'a', value: '' }), /already exists/);
  assert.throws(() => edit(source, root.children[0], 'edit', { key: 'b', value: '3', valueType: 'toml' }));
  for (const input of ['null', '[broken', '1\nother=2']) assert.throws(() => edit(source, root, 'add', { key: 'new', value: input, valueType: 'toml' }));
  const edited = edit(source, root, 'edit', { value: '[new]\nx=1', valueType: 'table' });
  assert.deepEqual(parseValue(edited.formatted), { new: { x: 1 } });
  const invalid = new TomlFormatter().validate('[table]\nkey=');
  assert.equal(invalid.valid, false);
  assert.equal(invalid.errors[0].line, 2);
  assert.equal(invalid.errors[0].column, 5);
});
