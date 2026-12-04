import { parseTOML } from 'toml-eslint-parser';

const keyName = key => key.type === 'TOMLBare' ? key.name : key.value;
const keyText = key => /^[A-Za-z0-9_-]+$/.test(key) ? key : JSON.stringify(key);
const pathText = path => path.filter(part => typeof part !== 'number').map(keyText).join('.');
const startsWith = (path, prefix) => prefix.length <= path.length && prefix.every((part, index) => part === path[index]);
const samePath = (a, b) => a.length === b.length && startsWith(a, b);
const lineStart = (text, offset) => text.lastIndexOf('\n', offset - 1) + 1;
const lineEnd = (text, offset) => { const end = text.indexOf('\n', offset); return end < 0 ? text.length : end + 1; };
const source = (text, ast) => text.slice(...ast.range);
const headerEnd = ast => {
  let program = ast;
  while (program.parent) program = program.parent;
  const close = program.tokens.find(token => token.range[0] >= ast.key.range[1] && token.value === ']');
  return close.range[1] + (ast.kind === 'array' ? 1 : 0);
};
const parse = text => parseTOML(text, { tomlVersion: '1.0.0' });
export const parseTOMLDocument = parse;

function patchText(text, patches) {
  const sorted = patches.filter(patch => text.slice(patch.from, patch.to) !== patch.insert).sort((a, b) => b.from - a.from || b.to - a.to);
  let limit = text.length + 1;
  for (const patch of sorted) {
    if (patch.to > limit) throw new Error('These TOML changes overlap. Edit the containing table instead.');
    text = text.slice(0, patch.from) + patch.insert + text.slice(patch.to);
    limit = patch.from;
  }
  return text;
}

export function formatStructureTOML(text) {
  const ast = parse(text);
  const patches = [];
  const add = (from, to, insert) => patches.push({ from, to, insert });
  function visit(node) {
    if (node.type === 'TOMLKeyValue') {
      add(node.key.range[1], node.value.range[0], ' = ');
      visit(node.key); visit(node.value);
    } else if (node.type === 'TOMLKey') {
      node.keys.slice(1).forEach((key, index) => add(node.keys[index].range[1], key.range[0], '.'));
    } else if (node.type === 'TOMLTable') {
      const brackets = node.kind === 'array' ? 2 : 1;
      const close = ast.tokens.find(token => token.range[0] >= node.key.range[1] && token.value === ']');
      const end = close ? close.range[1] + brackets - 1 : headerEnd(node);
      add(node.range[0] + brackets, node.key.range[0], '');
      add(node.key.range[1], end - brackets, '');
      visit(node.key); node.body.forEach(visit);
    } else if (node.type === 'TOMLArray' || node.type === 'TOMLInlineTable') {
      const items = node.elements || node.body;
      if (items.length) {
        const gaps = [[node.range[0] + 1, items[0].range[0], node.type === 'TOMLInlineTable' ? ' ' : ''],
          [items.at(-1).range[1], node.range[1] - 1, node.type === 'TOMLInlineTable' ? ' ' : '']];
        for (const [from, to, insert] of gaps) if (/^[ \t]*$/.test(text.slice(from, to))) add(from, to, insert);
        items.slice(1).forEach((item, index) => {
          const from = items[index].range[1], to = item.range[0];
          if (/^[ \t]*,[ \t]*$/.test(text.slice(from, to))) add(from, to, ', ');
        });
      }
      items.forEach(visit);
    } else if (node.body) node.body.forEach(visit);
  }
  visit(ast);
  const formatted = patchText(text, patches);
  parse(formatted);
  return formatted.endsWith('\n') || !formatted ? formatted : `${formatted}\n`;
}

function model(text) {
  const ast = parse(text);
  const byPath = new Map();
  const refs = [];
  const blocks = [];
  const root = { id: 'toml-root', format: 'toml', editable: true, kind: 'root', key: undefined, path: [], parent: null, container: 'object', children: [], from: 0, entryFrom: 0, line: 1, endLine: text.split('\n').length, hideInAligned: true, selectionLine: -1, label: 'Document: { }' };
  byPath.set('[]', root);
  function ensure(path, location = 0) {
    let parent = root;
    path.forEach((key, index) => {
      const partial = path.slice(0, index + 1), id = JSON.stringify(partial);
      let node = byPath.get(id);
      if (!node) {
        node = { id: `toml-${id}`, format: 'toml', editable: true, kind: typeof path[index + 1] === 'number' ? 'array-tables' : 'implicit-table', key, path: partial, parent, container: typeof path[index + 1] === 'number' ? 'array' : 'object', children: [], from: location, entryFrom: location };
        parent.children.push(node); byPath.set(id, node);
      }
      parent = node;
    });
    return parent;
  }
  function keyRefs(key, scope) {
    const names = key.keys.map(keyName);
    key.keys.forEach((segment, index) => refs.push({ path: [...scope, ...names.slice(0, index + 1)], ast: segment }));
    return names;
  }
  function assignment(kv, scope, syntaxParent = null) {
    const names = keyRefs(kv.key, scope);
    const path = [...scope, ...names];
    const node = ensure(path, kv.range[0]);
    if (syntaxParent) names.slice(0, -1).forEach((_, index) => {
      const implicit = byPath.get(JSON.stringify([...scope, ...names.slice(0, index + 1)]));
      if (implicit.kind === 'implicit-table') implicit.inlineOwner = syntaxParent;
    });
    Object.assign(node, { statement: kv, keyAst: kv.key.keys.at(-1), syntaxParent, entryFrom: kv.range[0] });
    valueNode(kv.value, node);
    if (!syntaxParent) blocks.push({ kind: 'assignment', path, scope, ast: kv, from: lineStart(text, kv.range[0]), to: lineEnd(text, kv.range[1]) });
  }
  function valueNode(value, node) {
    Object.assign(node, { ast: value, from: value.range[0], to: value.range[1], kind: value.type === 'TOMLInlineTable' ? 'inline-table' : value.type === 'TOMLArray' ? 'array' : 'value', container: value.type === 'TOMLInlineTable' ? 'object' : value.type === 'TOMLArray' ? 'array' : null });
    if (value.type === 'TOMLInlineTable') value.body.forEach(kv => assignment(kv, node.path, value));
    if (value.type === 'TOMLArray') value.elements.forEach((item, index) => {
      const child = ensure([...node.path, index], item.range[0]);
      Object.assign(child, { syntaxParent: value, entryFrom: item.range[0] });
      valueNode(item, child);
    });
  }
  for (const entry of ast.body[0].body) {
    if (entry.type === 'TOMLKeyValue') assignment(entry, []);
    else {
      const node = ensure(entry.resolvedKey, entry.range[0]);
      Object.assign(node, { kind: entry.kind === 'array' ? 'table-entry' : 'table', ast: entry, from: entry.range[0], entryFrom: entry.range[0], container: 'object' });
      // resolvedKey includes array indices; source header keys do not.
      let segment = 0;
      entry.resolvedKey.forEach((part, index) => { if (typeof part !== 'number') refs.push({ path: entry.resolvedKey.slice(0, index + 1), ast: entry.key.keys[segment++] }); });
      blocks.push({ kind: 'table', path: entry.resolvedKey, ast: entry, from: lineStart(text, entry.range[0]), to: lineEnd(text, entry.range[1]) });
      entry.body.forEach(kv => assignment(kv, entry.resolvedKey));
    }
  }
  const line = offset => text.slice(0, offset).split('\n').length;
  function finish(node) {
    node.children.forEach(finish);
    node.line = line(node.entryFrom);
    node.endLine = node.to ? line(Math.max(node.entryFrom, node.to - 1)) : Math.max(node.line, ...node.children.map(child => child.endLine));
    if (node.kind === 'table' || node.kind === 'table-entry') node.endLine = Math.max(node.endLine, line(Math.max(node.from, node.ast.range[1] - 1)));
    if (node.kind === 'array-tables') {
      node.label = `[[${pathText(node.path)}]] (${node.children.length})`;
    } else if (node.kind === 'table-entry') node.label = `[${node.key}]`;
    else if (node.kind === 'table' || node.kind === 'implicit-table') node.label = `[${pathText(node.path)}]`;
    else if (node.kind !== 'root') node.label = `${typeof node.key === 'number' ? `[${node.key}]` : keyText(node.key)}${typeof node.key === 'number' ? ' ' : ' = '}${node.container ? node.container === 'object' ? '{ }' : '[ ]' : source(text, node.ast)}`;
    if (node.kind === 'inline-table' || node.kind === 'array') node.closeLabel = node.kind === 'inline-table' ? '}' : ']';
    if (node.kind !== 'root') {
      let preceding = lineStart(text, node.entryFrom);
      while (preceding > 0) {
        const start = lineStart(text, preceding - 1);
        const previous = text.slice(start, preceding).trim();
        if (!previous.startsWith('#')) break;
        preceding = start;
      }
      node.selectionLine = line(preceding);
    }
    node.children.sort((a, b) => a.entryFrom - b.entryFrom);
  }
  finish(root);
  return { ast, root, refs, blocks, byPath };
}

export const editableTOMLStructure = text => [model(text).root];

function tableBlocks(m, path) {
  const tables = m.blocks.filter(block => block.kind === 'table' && startsWith(block.path, path));
  const assignments = m.blocks.filter(block => block.kind === 'assignment' && startsWith(block.path, path) && !tables.some(table => block.from >= table.from && block.to <= table.to));
  return [...tables, ...assignments].sort((a, b) => a.from - b.from);
}
function tableBody(text, m, node) {
  if (node.kind === 'root') return text;
  return tableBlocks(m, node.path).map(block => {
    if (block.kind === 'table') {
      const own = samePath(block.path, node.path);
      const afterHeader = text.slice(headerEnd(block.ast), block.to);
      if (own) return afterHeader.replace(/^[ \t]*\r?\n/, '');
      return `${block.ast.kind === 'array' ? '[[' : '['}${pathText(block.path.slice(node.path.length))}${block.ast.kind === 'array' ? ']]' : ']'}${afterHeader}`;
    }
    const relative = block.path.slice(node.path.length);
    return `${pathText(relative)}${text.slice(block.ast.key.range[1], block.to)}`;
  }).join('\n').trimEnd();
}

export function tomlNodeInitialValue(text, node) {
  const m = model(text);
  if (node.inlineOwner) return { value: '', valueType: 'rename' };
  if (['root', 'table', 'table-entry', 'implicit-table'].includes(node.kind)) return { value: tableBody(text, m, node), valueType: 'table' };
  if (node.kind === 'array-tables') return { value: '', valueType: 'rename' };
  if (node.ast?.kind === 'string') return { value: node.ast.value, valueType: node.ast.multiline ? node.ast.style === 'literal' ? 'multiline-literal' : 'multiline' : node.ast.style === 'literal' ? 'literal' : 'string' };
  return { value: source(text, node.ast), valueType: 'toml' };
}

function placeholder(ast) {
  if (ast.kind === 'string') return '""';
  if (ast.kind === 'boolean') return 'false';
  if (ast.kind === 'integer') return '0';
  if (ast.kind === 'float') return '0.0';
  return ({ 'offset-date-time': '1970-01-01T00:00:00Z', 'local-date-time': '1970-01-01T00:00:00', 'local-date': '1970-01-01', 'local-time': '00:00:00' })[ast.kind] || '""';
}
function templateText(text) {
  const ast = parse(text), patches = [];
  function visit(node) {
    if (node.type === 'TOMLValue') patches.push({ from: node.range[0], to: node.range[1], insert: placeholder(node) });
    else if (node.type === 'TOMLKeyValue') visit(node.value);
    else (node.body || node.elements || []).forEach(visit);
  }
  visit(ast);
  for (const comment of ast.comments) patches.push({ from: comment.range[0], to: comment.range[1], insert: '' });
  return formatStructureTOML(patchText(text, patches)).trim();
}
export function tomlNodeTemplates(text, parent) {
  const m = model(text);
  const inline = ['inline-table', 'array'].includes(parent.kind);
  function inlineShape(node) {
    if (node.container === 'object') return `{ ${node.children.map(child => `${keyText(String(child.key))} = ${inlineShape(child)}`).join(', ')} }`;
    if (node.container === 'array') return `[${node.children.map(inlineShape).join(', ')}]`;
    return placeholder(node.ast);
  }
  return parent.children.filter(node => node.container).map(node => {
    const label = `${typeof node.key === 'number' ? `Item [${node.key}]` : node.key} (${node.kind === 'array-tables' ? 'array of tables' : node.container === 'object' ? 'table' : 'array'})`;
    if (!inline && (['table', 'table-entry', 'implicit-table', 'array-tables'].includes(node.kind))) {
      const example = node.kind === 'array-tables' ? node.children[0] : node;
      return { id: node.id, label, valueType: node.kind === 'array-tables' ? 'array-tables' : 'table', value: templateText(tableBody(text, m, example)) };
    }
    return { id: node.id, label, valueType: parent.kind === 'array-tables' ? 'table' : 'toml', value: inlineShape(node) };
  });
}

function inputValue(value, type) {
  if (type === 'string') return JSON.stringify(value).replace(/\u007f/g, '\\u007f');
  if (type === 'literal') {
    if (/[\r\n']/.test(value)) throw new Error('A literal string cannot contain a single quote or line break. Choose a basic or multiline string.');
    return `'${value}'`;
  }
  if (type === 'multiline-literal') {
    if (value.includes("'''")) throw new Error('A multiline literal string cannot contain three consecutive single quotes.');
    return `'''\n${value}'''`;
  }
  if (type === 'multiline') return `"""\n${value.split('\n').map(line => JSON.stringify(line).slice(1, -1)).join('\n')}"""`;
  const ast = parse(`value = ${value}`);
  if (ast.body[0].body.length !== 1 || ast.body[0].body[0].type !== 'TOMLKeyValue') throw new Error('Enter one TOML value. Use the table mode for multiple properties.');
  return value.trim();
}
function inputKey(key, dotted) {
  if (!dotted) return [key];
  const body = parse(`${key} = 0`).body[0].body;
  if (body.length !== 1 || body[0].type !== 'TOMLKeyValue') throw new Error('Enter a valid dotted TOML key.');
  return body[0].key.keys.map(keyName);
}
function contextLimit(text, m, path) {
  let limit = text.length;
  path.forEach((part, index) => {
    if (typeof part !== 'number') return;
    const group = path.slice(0, index);
    for (const block of m.blocks) if (block.kind === 'table' && startsWith(block.path, group) && typeof block.path[index] === 'number' && block.path[index] > part) limit = Math.min(limit, block.from);
  });
  return limit;
}
function wrapTable(body, path, array = false) {
  const ast = parse(body), patches = [];
  for (const entry of ast.body[0].body) if (entry.type === 'TOMLTable') patches.push({ from: entry.key.range[0], to: entry.key.range[1], insert: `${pathText(path)}.${source(body, entry.key)}` });
  const inner = patchText(body, patches).trim();
  return `${array ? '[[' : '['}${pathText(path)}${array ? ']]' : ']'}\n${inner}${inner ? '\n' : ''}`;
}

export function applyTOMLNodeEdit(text, target, action, details = {}) {
  const m = model(text), node = m.byPath.get(JSON.stringify(target.path));
  if (!node) throw new Error('The TOML structure changed. Reopen the dialog.');
  const { key = String(node.key ?? ''), value = '', valueType = 'string', dottedKey = false, placement = 'child' } = details;
  const patches = [];
  let selectedPath = [...node.path];
  const add = (from, to, insert) => patches.push({ from, to, insert });
  function removeBlockNode(item) {
    const blocks = tableBlocks(m, item.path);
    for (const block of blocks) add(block.from, block.to, '');
    return blocks;
  }
  function nearestScope(item) {
    for (let scope = item; scope; scope = scope.parent) if (['root', 'table', 'table-entry'].includes(scope.kind)) return scope;
    return m.root;
  }
  function scopeEnd(scope) {
    if (scope.kind === 'root') return m.blocks.find(block => block.kind === 'table')?.from ?? text.length;
    const block = m.blocks.find(block => block.kind === 'table' && samePath(block.path, scope.path));
    return block.to;
  }
  function insertAt(offset, fragment, table = false) {
    const before = offset > 0 && text[offset - 1] !== '\n' ? '\n' : '';
    add(offset, offset, `${before}${table && offset > 0 ? '\n' : ''}${fragment}${fragment.endsWith('\n') ? '' : '\n'}`);
  }
  function inlineRemoval(item) {
    const syntax = item.syntaxParent;
    const items = syntax.elements || syntax.body;
    const ast = item.statement || item.ast;
    const index = items.indexOf(ast);
    if (index < 0) throw new Error('Edit the containing inline table to change this dotted node.');
    if (items.length === 1) {
      const comma = m.ast.tokens.find(token => token.value === ',' && token.range[0] >= ast.range[1] && token.range[1] < syntax.range[1]);
      add(ast.range[0], comma?.range[1] ?? ast.range[1], ''); return;
    }
    if (index < items.length - 1) {
      const comma = m.ast.tokens.find(token => token.value === ',' && token.range[0] >= ast.range[1] && token.range[1] <= items[index + 1].range[0]);
      add(ast.range[0], comma.range[1], '');
    } else {
      const comma = m.ast.tokens.find(token => token.value === ',' && token.range[0] >= items[index - 1].range[1] && token.range[1] <= ast.range[0]);
      add(comma.range[0], ast.range[1], '');
    }
  }
  if (action === 'delete') {
    if (!node.parent) throw new Error('The document root cannot be deleted. Edit its contents instead.');
    if (node.inlineOwner) {
      const owner = [...m.byPath.values()].find(item => item.ast === node.inlineOwner);
      const kept = node.inlineOwner.body.filter(kv => !startsWith([...owner.path, ...kv.key.keys.map(keyName)], node.path));
      add(node.inlineOwner.range[0], node.inlineOwner.range[1], `{ ${kept.map(kv => source(text, kv)).join(', ')} }`);
    } else if (node.syntaxParent) inlineRemoval(node);
    else removeBlockNode(node);
  } else if (action === 'edit' && valueType === 'rename') {
    const names = inputKey(key, dottedKey);
    for (const ref of m.refs.filter(ref => samePath(ref.path, node.path))) add(ref.ast.range[0], ref.ast.range[1], names.map(keyText).join('.'));
    selectedPath = [...node.path.slice(0, -1), ...names];
  } else if (action === 'edit' && !node.parent) {
    parse(value);
    add(0, text.length, value);
    selectedPath = [];
  } else if (action === 'edit' && ['table', 'table-entry', 'implicit-table'].includes(node.kind)) {
    const blocks = removeBlockNode(node);
    if (!blocks.length) throw new Error('Edit the containing inline table to change this dotted node.');
    const names = typeof node.key === 'number' ? [node.key] : inputKey(key, dottedKey);
    selectedPath = [...node.path.slice(0, -1), ...names];
    const code = wrapTable(value, selectedPath, node.kind === 'table-entry');
    // Explicit headers preserve their source position and array-table index.
    const offset = node.kind === 'implicit-table' ? contextLimit(text, m, selectedPath) : blocks[0].from;
    const replacement = patches.find(patch => patch.from === offset);
    if (replacement) replacement.insert = code;
    else insertAt(offset, code, true);
  } else if (action === 'edit') {
    const insert = inputValue(value, valueType);
    add(node.ast.range[0], node.ast.range[1], insert);
    if (typeof node.key !== 'number') {
      const names = inputKey(key, dottedKey);
      for (const ref of m.refs.filter(ref => samePath(ref.path, node.path))) add(ref.ast.range[0], ref.ast.range[1], names.map(keyText).join('.'));
      selectedPath = [...node.path.slice(0, -1), ...names];
    }
  } else {
    const sibling = placement === 'sibling';
    const parent = sibling ? node.parent : node;
    if (!parent?.container) throw new Error('Choose a table or array for a child, or add a sibling.');
    const names = parent.container === 'array' ? [sibling ? Number(node.key) + 1 : parent.children.length] : inputKey(key, dottedKey);
    selectedPath = [...parent.path, ...names];
    if (parent.children.some(child => child.key === names[0]) && parent.container === 'object') throw new Error('A key with this name already exists.');
    if (parent.kind === 'array-tables' || ['table', 'array-tables'].includes(valueType)) {
      if (['array', 'inline-table'].includes(parent.kind)) throw new Error('Use an inline table value inside an array or inline table.');
      const array = parent.kind === 'array-tables' || valueType === 'array-tables';
      const path = parent.kind === 'array-tables' ? parent.path : selectedPath;
      let offset = contextLimit(text, m, parent.path);
      if (sibling && parent.kind === 'array-tables') offset = Math.max(...tableBlocks(m, node.path).map(block => block.to));
      insertAt(offset, wrapTable(value, path, array), true);
      if (valueType === 'array-tables' && parent.kind !== 'array-tables') selectedPath.push(0);
    } else {
      const insert = inputValue(value, valueType);
      if (parent.kind === 'array' || parent.kind === 'inline-table' || parent.inlineOwner) {
        const syntax = parent.inlineOwner || parent.ast;
        const owner = parent.inlineOwner ? [...m.byPath.values()].find(item => item.ast === parent.inlineOwner) : parent;
        const items = syntax.elements || syntax.body;
        const entry = parent.kind !== 'array' ? `${[...parent.path.slice(owner.path.length), ...names].map(keyText).join('.')} = ${insert}` : insert;
        if (sibling) {
          const ast = node.statement || node.ast;
          add(ast.range[1], ast.range[1], `, ${entry}`);
        } else if (items.length) add(items.at(-1).range[1], items.at(-1).range[1], `, ${entry}`);
        else add(syntax.range[0] + 1, syntax.range[0] + 1, entry);
      } else {
        const scope = nearestScope(parent);
        const path = [...parent.path.slice(scope.path.length), ...names];
        const offset = sibling && node.statement && samePath(parent.path, scope.path) ? lineEnd(text, node.statement.range[1]) : scopeEnd(scope);
        insertAt(offset, `${pathText(path)} = ${insert}`);
      }
    }
  }
  const formatted = formatStructureTOML(patchText(text, patches));
  const updated = model(formatted);
  const selected = action === 'delete' ? null : updated.byPath.get(JSON.stringify(selectedPath));
  if (action !== 'delete' && !selected) throw new Error('The new TOML node could not be located. Check its key and table scope.');
  return { formatted, selected };
}
