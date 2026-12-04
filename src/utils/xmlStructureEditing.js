import { xmlLanguage } from '@codemirror/lang-xml';

const slice = (text, node) => text.slice(node.from, node.to);
const childrenOf = node => {
  const children = [];
  for (let child = node.firstChild; child; child = child.nextSibling) children.push(child);
  return children;
};

export function editableXMLStructure(text) {
  const tree = xmlLanguage.parser.parse(text);
  const cursor = tree.cursor();
  do { if (cursor.type.isError) throw new Error('Enter valid XML before editing its structure.'); } while (cursor.next());
  const roots = childrenOf(tree.topNode).filter(child => child.name === 'Element');
  if (roots.length !== 1 || childrenOf(tree.topNode).some(child => child.name === 'Text' && slice(text, child).trim())) throw new Error('XML must have exactly one root element.');
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const parseErrors = [
      ...doc.getElementsByTagNameNS('http://www.mozilla.org/newlayout/xml/parsererror.xml', 'parsererror'),
      ...doc.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'parsererror'),
    ];
    if (parseErrors.length) throw new Error('Invalid XML. Check element names, attributes, entities, and namespace declarations.');
  }
  const line = offset => text.slice(0, offset).split('\n').length;
  function build(syntax, parent = null, index = 0) {
    const open = syntax.firstChild;
    const name = open.getChild('TagName');
    const tag = slice(text, name);
    const selfClosing = open.name === 'SelfClosingTag';
    const close = selfClosing ? null : syntax.lastChild;
    if (!selfClosing && (close.name !== 'CloseTag' || slice(text, close.getChild('TagName')) !== tag)) throw new Error('Opening and closing XML tags must match.');
    const node = {
      id: `xml-${syntax.from}`, format: 'xml', editable: true, tag, key: tag, index, parent,
      from: syntax.from, entryFrom: syntax.from, to: syntax.to,
      openTo: open.to, closeFrom: close?.from, selfClosing,
      attributes: text.slice(name.to, open.lastChild.from).trim(),
      inner: selfClosing ? '' : text.slice(open.to, close.from),
      line: line(syntax.from), endLine: line(syntax.to),
      label: `<${tag}>`, closeLabel: selfClosing ? undefined : `</${tag}>`, children: [],
    };
    for (const child of childrenOf(syntax).filter(child => child.name === 'Element')) node.children.push(build(child, node, node.children.length));
    return node;
  }
  return [build(roots[0])];
}

// Indent element-only content, keeping mixed content and xml:space text intact.
// Source slices preserve declarations, attributes, comments, CDATA and entities.
export function formatStructureXML(text) {
  editableXMLStructure(text);
  const tree = xmlLanguage.parser.parse(text);
  function format(syntax, depth, preserve = false) {
    if (syntax.name !== 'Element') return slice(text, syntax);
    const parts = childrenOf(syntax);
    const open = parts[0];
    if (open.name === 'SelfClosingTag') return slice(text, syntax);
    const space = childrenOf(open).find(child => child.name === 'Attribute' && slice(text, child.getChild('AttributeName')) === 'xml:space');
    if (space) preserve = slice(text, space.getChild('AttributeValue')).slice(1, -1) !== 'default';
    const inner = parts.slice(1, -1);
    const hasText = inner.some(child => child.name === 'Cdata' || child.name === 'EntityReference' || child.name === 'CharacterReference' || child.name === 'Text' && slice(text, child).trim());
    if (preserve || hasText) return slice(text, syntax);
    const content = inner.filter(child => child.name !== 'Text' || slice(text, child).trim());
    if (!content.length) return slice(text, syntax);
    return slice(text, open) + '\n' + content.map(child => '  '.repeat(depth + 1) + format(child, depth + 1, preserve)).join('\n') + '\n' + '  '.repeat(depth) + slice(text, parts.at(-1));
  }
  return childrenOf(tree.topNode).filter(child => child.name !== 'Text' || slice(text, child).trim()).map(child => format(child, 0)).join('\n');
}

// Offer a shape from a same-named element, without copying its text or IDs.
export function xmlChildTemplate(node, name, placement = 'child') {
  const candidates = placement === 'sibling' ? node.parent?.children || [] : node.children;
  const source = candidates.find(candidate => candidate.tag === name && candidate.children.length);
  if (!source) return null;
  const namespaces = element => {
    const text = `<${element.tag}${element.attributes ? ` ${element.attributes}` : ''}/>`;
    const open = xmlLanguage.parser.parse(text).topNode.firstChild.firstChild;
    return childrenOf(open).filter(child => child.name === 'Attribute' && /^xmlns(?::|$)/.test(slice(text, child.getChild('AttributeName')))).map(child => ({ name: slice(text, child.getChild('AttributeName')), source: slice(text, child) }));
  };
  const skeleton = element => `<${element.tag}${namespaces(element).map(attribute => ` ${attribute.source}`).join('')}>${element.children.map(skeleton).join('')}</${element.tag}>`;
  return { value: source.children.map(skeleton).join(''), namespaces: namespaces(source), tag: source.tag };
}

export function applyXMLNodeEdit(text, node, action, details = {}) {
  editableXMLStructure(text);
  const path = [];
  for (let current = node; current.parent; current = current.parent) path.unshift(current.index);
  let from = node.from, to = node.to, insert = '';
  if (action === 'delete') {
    if (!node.parent) throw new Error('The root cannot be deleted. Edit it instead.');
  } else {
    const { name, attributes = '', value = '', valueType = 'text', placement = 'child' } = details;
    // XML parser and document validation below also handle Unicode names and namespaces.
    if (!name || /[\s<>/="']/.test(name)) throw new Error('Enter a valid XML element name.');
    const inner = valueType === 'text' ? value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;') : value;
    const element = `<${name}${attributes.trim() ? ` ${attributes.trim()}` : ''}>${inner}</${name}>`;
    // Ensure the input describes exactly one element, without changing document structure.
    const fragment = xmlLanguage.parser.parse(element);
    const elements = childrenOf(fragment.topNode).filter(child => child.name === 'Element');
    if (elements.length !== 1 || elements[0].from !== 0 || elements[0].to !== element.length) throw new Error('Enter one XML element with valid attributes and content.');
    insert = element;
    if (action === 'add') {
      if (placement === 'sibling') {
        if (!node.parent) throw new Error('The root cannot have a sibling.');
        from = to = node.to;
        path[path.length - 1]++;
      } else {
        path.push(node.children.length);
        if (node.selfClosing) insert = `<${node.tag}${node.attributes ? ` ${node.attributes}` : ''}>${element}</${node.tag}>`;
        else { from = to = node.closeFrom; }
      }
    }
  }
  const updated = text.slice(0, from) + insert + text.slice(to);
  const formatted = formatStructureXML(updated);
  let selected = null;
  if (action !== 'delete') {
    selected = editableXMLStructure(formatted)[0];
    for (const index of path) selected = selected.children[index];
  }
  return { formatted, selected };
}
