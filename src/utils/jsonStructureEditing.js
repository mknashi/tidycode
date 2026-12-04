import { jsonLanguage } from '@codemirror/lang-json';

export function editableJSONStructure(text) {
  JSON.parse(text);
  const tree = jsonLanguage.parser.parse(text);
  const line = offset => text.slice(0, offset).split('\n').length;
  function build(syntax, key, parent = null, property = null) {
    const container = syntax.name === 'Object' || syntax.name === 'Array';
    const node = {
      id: `json-${syntax.from}`, key, from: syntax.from, to: syntax.to,
      entryFrom: property?.from ?? syntax.from, entryTo: property?.to ?? syntax.to,
      keyFrom: property?.firstChild?.from, keyTo: property?.firstChild?.to,
      line: line(property?.from ?? syntax.from), endLine: line(syntax.to),
      container: container ? syntax.name.toLowerCase() : null,
      parent, children: [], editable: true,
      label: `${key === undefined ? '' : typeof key === 'number' ? `[${key}] ` : `${key}: `}${container ? syntax.name === 'Object' ? '{ }' : '[ ]' : text.slice(syntax.from, syntax.to)}`,
      closeLabel: container ? syntax.name === 'Object' ? '}' : ']' : undefined,
    };
    let index = 0;
    for (let child = syntax.firstChild; child; child = child.nextSibling) {
      if (child.name === 'Property') {
        const name = child.firstChild;
        const value = name.nextSibling.nextSibling;
        node.children.push(build(value, JSON.parse(text.slice(name.from, name.to)), node, child));
      } else if (node.container === 'array' && !['[', ']', ','].includes(child.name)) {
        node.children.push(build(child, index++, node));
      }
    }
    return node;
  }
  return [build(tree.topNode.firstChild)];
}

export function jsonNodeTemplates(parent) {
  const skeleton = node => node.container === 'object'
    ? Object.fromEntries(node.children.map(child => [child.key, skeleton(child)]))
    : node.container === 'array' ? node.children.map(skeleton) : null;
  return parent.children.filter(child => child.container).map(child => ({
    id: child.id,
    label: `${typeof child.key === 'number' ? `Item [${child.key}]` : JSON.stringify(child.key)} (${child.container})`,
    value: JSON.stringify(skeleton(child), null, 2),
  }));
}

export function jsonNodeChange(text, node, action, key, value) {
  JSON.parse(text);
  if (action === 'delete') {
    if (!node.parent) throw new Error('The root cannot be deleted. Edit its value instead.');
    const siblings = node.parent.children;
    const index = siblings.indexOf(node);
    return index < siblings.length - 1
      ? { from: node.entryFrom, to: siblings[index + 1].entryFrom, insert: '' }
      : { from: index ? siblings[index - 1].entryTo : node.entryFrom, to: node.entryTo, insert: '' };
  }
  JSON.parse(value);
  if ((action === 'add' ? node.container === 'object' : node.parent?.container === 'object')) {
    const siblings = action === 'add' ? node.children : node.parent.children;
    if (siblings.some(sibling => sibling !== (action === 'edit' ? node : null) && sibling.key === key)) throw new Error('A property with this name already exists.');
  }
  if (action === 'edit') {
    return { from: node.entryFrom, to: node.entryTo, insert: `${node.parent?.container === 'object' ? `${JSON.stringify(key)}: ` : ''}${value}` };
  }
  if (!node.container) throw new Error('Only objects and arrays can contain new nodes.');
  const indent = text.match(/\n([\t ]+)\S/)?.[1] || '  ';
  const base = text.slice(text.lastIndexOf('\n', node.from - 1) + 1, node.from).match(/^\s*/)[0];
  const entry = `${node.container === 'object' ? `${JSON.stringify(key)}: ` : ''}${value}`;
  const last = node.children.at(-1);
  return { from: last ? last.entryTo : node.from + 1, to: node.to - 1, insert: `${last ? ',' : ''}\n${base}${indent}${entry}\n${base}` };
}

// Follow property names / array indexes after formatting changes source offsets.
export function changedJSONNode(formatted, node, action, key) {
  if (action === 'delete') return null;
  const path = [];
  for (let current = node; current.parent; current = current.parent) path.unshift(current.key);
  if (action === 'add') path.push(node.container === 'array' ? node.children.length : key);
  else if (node.parent?.container === 'object') path[path.length - 1] = key;
  let selected = editableJSONStructure(formatted)[0];
  for (const segment of path) selected = selected?.children.find(child => child.key === segment);
  return selected;
}
