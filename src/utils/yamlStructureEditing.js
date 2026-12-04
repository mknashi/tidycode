import { parseAllDocuments, parseDocument, Document, Scalar, isMap, isSeq, isScalar, isAlias, visit } from 'yaml';

const isMergeKey = key => isScalar(key) && typeof key.value === 'symbol' && key.source === '<<';
const mappingKey = key => isScalar(key) ? typeof key.value === 'symbol' ? key.source : key.value : String(key);
const preserveMergeStrings = doc => {
  // Only parsed merge-key symbols use merge serialization. A quoted string
  // named "<<" must remain a string rather than turning into a merge reference.
  doc.schema.tags = doc.schema.tags.map(tag => tag.tag === 'tag:yaml.org,2002:merge'
    ? { ...tag, identify: value => typeof value === 'symbol' && value.description === '<<' }
    : tag);
};

export function parseYAMLDocuments(text) {
  const documents = parseAllDocuments(text, { keepSourceTokens: true, merge: true });
  if (!documents.length) documents.push(new Document(null));
  for (const doc of documents) {
    if (doc.errors.length) throw doc.errors[0];
    preserveMergeStrings(doc);
    // Serialization validates aliases without expanding them or following cycles.
    doc.toString({ lineWidth: 0 });
    visit(doc, { Map(_, map) {
      for (const pair of map.items) if (isMergeKey(pair.key)) {
        const target = item => isAlias(item) ? item.resolve(doc) : item;
        const merged = target(pair.value);
        if (!isMap(merged) && !(isSeq(merged) && merged.items.every(item => isMap(target(item))))) throw new Error('A YAML merge key (<<) must reference a mapping or a sequence of mappings.');
      }
    } });
  }
  return documents;
}
const stringifyDocuments = (documents, options = {}) => documents.map((doc, index) => {
  if (index) doc.directives.docStart = true;
  return doc.toString({ indent: 2, lineWidth: 0, ...options });
}).join('');

export function formatStructureYAML(text, options = {}) {
  const documents = parseYAMLDocuments(text);
  if (options.sortKeys) for (const doc of documents) visit(doc, {
    Map(_, map) { map.items.sort((a, b) => String(a.key).localeCompare(String(b.key))); },
  });
  return stringifyDocuments(documents, options);
}

function fragment(doc, value) {
  const copy = doc.clone();
  copy.commentBefore = copy.comment = null;
  copy.directives.docStart = copy.directives.docEnd = false;
  copy.directives.yaml.explicit = false;
  copy.contents = value?.clone() ?? new Scalar(null);
  return copy.toString({ lineWidth: 0, verifyAliasOrder: false }).trimEnd();
}

export function editableYAMLStructure(text) {
  const documents = parseYAMLDocuments(text);
  const line = offset => text.slice(0, offset).split('\n').length;
  function build(ast, parent, path, docIndex, key, pair = null) {
    const container = isMap(ast) ? 'object' : isSeq(ast) ? 'array' : null;
    const from = ast?.range?.[0] ?? pair?.key?.range?.[1] ?? parent?.from ?? 0;
    const entryFrom = pair?.key?.range?.[0] ?? from;
    const end = ast?.range?.[1] ?? from;
    const prefix = parent ? parent.container === 'array' ? `[${key}] ` : `${String(key)}: ` : `Document ${docIndex + 1}: `;
    const summary = container ? container === 'object' ? '{ }' : '[ ]' : isAlias(ast) ? `*${ast.source}` : JSON.stringify(ast?.value ?? null);
    const node = {
      id: `yaml-${docIndex}-${path.join('-') || 'root'}`, format: 'yaml', editable: true,
      key, path, docIndex, parent, container, ast, from, entryFrom, to: end,
      line: line(entryFrom), endLine: line(Math.max(entryFrom, end - 1)),
      label: `${prefix}${ast?.anchor ? `&${ast.anchor} ` : ''}${summary}`,
      closeLabel: container && ast.flow ? container === 'object' ? '}' : ']' : undefined,
      children: [],
    };
    if (isMap(ast)) ast.items.forEach((item, index) => {
      const keyValue = mappingKey(item.key);
      node.children.push(build(item.value, node, [...path, index], docIndex, keyValue, item));
    });
    if (isSeq(ast)) ast.items.forEach((item, index) => node.children.push(build(item, node, [...path, index], docIndex, index)));
    if (!parent) {
      node.documentRoot = true;
      const start = documents[docIndex].range?.[0] ?? 0;
      const marker = text.slice(start, from).match(/^---(?:\s|$)/m);
      if (marker) { node.entryFrom = start + marker.index; node.line = line(node.entryFrom); }
      node.hideInAligned = Boolean(container && !marker && node.children.length);
      if (node.hideInAligned) node.selectionLine = -1;
    }
    return node;
  }
  return documents.map((doc, index) => build(doc.contents, null, [], index));
}

export function yamlNodeInitialValue(text, node) {
  if (isScalar(node.ast) && typeof node.ast.value === 'string') return {
    value: node.ast.value,
    valueType: node.ast.type === 'BLOCK_LITERAL' ? 'literal' : node.ast.type === 'BLOCK_FOLDED' ? 'folded' : 'string',
  };
  return { value: fragment(parseYAMLDocuments(text)[node.docIndex], node.ast), valueType: 'yaml' };
}

export function yamlNodeTemplates(node) {
  const skeleton = ast => {
    if (!isMap(ast) && !isSeq(ast)) return new Scalar(null);
    const copy = ast.clone();
    if (isMap(copy)) for (const pair of copy.items) pair.value = isMergeKey(pair.key) ? new Document({}).contents : skeleton(pair.value);
    else copy.items = copy.items.map(skeleton);
    return copy;
  };
  return node.children.filter(child => child.container).map(child => ({
    id: child.id,
    label: `${node.container === 'array' ? `Item [${child.key}]` : String(child.key)} (${child.container === 'object' ? 'mapping' : 'sequence'})`,
    value: (() => {
      const doc = new Document(null, { merge: true });
      preserveMergeStrings(doc);
      doc.contents = skeleton(child.ast);
      visit(doc, {
        Node(_, item) { for (const field of ['anchor', 'comment', 'commentBefore', 'spaceBefore']) delete item[field]; },
        Alias() { return new Scalar(null); },
      });
      return doc.toString({ indent: 2, lineWidth: 0 }).trimEnd();
    })(),
  }));
}

export function applyYAMLNodeEdit(text, node, action, details = {}) {
  const documents = parseYAMLDocuments(text);
  const doc = documents[node.docIndex];
  let current = doc.contents;
  let parent = null;
  const ancestors = [current];
  for (const index of node.path) {
    parent = current;
    current = isMap(current) ? current.items[index].value : current.items[index];
    ancestors.push(current);
  }
  let selectedPath = [...node.path];
  const { key = '', value = '', valueType = 'string', anchor = '', placement = 'child' } = details;
  if (action === 'delete') {
    if (!parent) throw new Error('The document root cannot be deleted. Edit its value instead.');
    parent.items.splice(node.path.at(-1), 1);
  } else {
    let replacement;
    if (valueType === 'yaml') {
      const parsed = parseDocument(value, { merge: true, version: doc.directives.yaml.version });
      if (parsed.errors.length) throw parsed.errors[0];
      replacement = parsed.contents ?? new Scalar(null);
    } else {
      replacement = new Scalar(value);
      replacement.type = valueType === 'literal' ? Scalar.BLOCK_LITERAL : valueType === 'folded' ? Scalar.BLOCK_FOLDED : Scalar.QUOTE_DOUBLE;
    }
    if (anchor && /[\s\[\]{},*&]/.test(anchor)) throw new Error('Enter a valid anchor name without spaces or YAML indicators.');
    if (anchor && isAlias(replacement)) throw new Error('An alias cannot define an anchor.');
    const renamedAliases = [];
    if (action === 'edit' && current?.anchor && anchor && anchor !== current.anchor) visit(doc, {
      Alias(_, alias) { if (alias.resolve(doc) === current) renamedAliases.push(alias); },
    });
    if (action === 'edit' && current) {
      for (const field of ['comment', 'commentBefore', 'spaceBefore']) if (replacement[field] == null) replacement[field] = current[field];
      if (current.anchor && !anchor && !isAlias(replacement)) replacement.anchor = current.anchor;
      if (valueType !== 'yaml' && current.tag) replacement.tag = current.tag;
    }
    if (anchor) replacement.anchor = anchor;
    if (valueType === 'literal' || valueType === 'folded') {
      // YAML block scalars cannot appear inside flow collections ({ } or [ ]).
      for (const ancestor of ancestors) if (isMap(ancestor) || isSeq(ancestor)) ancestor.flow = false;
    }
    if (action === 'edit') {
      if (!parent) doc.contents = replacement;
      else if (isMap(parent)) {
        const index = node.path.at(-1);
        const oldPair = parent.items[index];
        const sameKey = String(mappingKey(oldPair.key)) === key;
        if (!sameKey) {
          if (parent.items.some((pair, i) => i !== index && isScalar(pair.key) && String(pair.key.value) === key)) throw new Error('A property with this name already exists.');
          const newKey = doc.createNode(key);
          newKey.comment = oldPair.key?.comment;
          newKey.commentBefore = oldPair.key?.commentBefore;
          oldPair.key = newKey;
        }
        oldPair.value = replacement;
      } else parent.items[node.path.at(-1)] = replacement;
    } else {
      const sibling = placement === 'sibling';
      const collection = sibling ? parent : current;
      if (!isMap(collection) && !isSeq(collection)) throw new Error('Choose a mapping or sequence to add a child, or add a sibling.');
      const index = sibling ? node.path.at(-1) + 1 : collection.items.length;
      selectedPath = sibling ? [...node.path.slice(0, -1), index] : [...node.path, index];
      if (isMap(collection)) {
        if (collection.items.some(pair => isScalar(pair.key) && String(pair.key.value) === key)) throw new Error('A property with this name already exists.');
        collection.items.splice(index, 0, doc.createPair(key, replacement));
      } else collection.items.splice(index, 0, replacement);
    }
    if (replacement.anchor) {
      let count = 0;
      visit(doc, { Node(_, item) { if (item.anchor === replacement.anchor) count++; } });
      if (count > 1) throw new Error('This anchor name already exists. Choose a unique name.');
    }
    for (const alias of renamedAliases) alias.source = anchor;
  }
  // Refuse dangling aliases, including when an anchored element is removed.
  const formatted = stringifyDocuments(documents);
  const roots = editableYAMLStructure(formatted);
  let selected = null;
  if (action !== 'delete') {
    selected = roots[node.docIndex];
    for (const index of selectedPath) selected = selected.children[index];
  }
  return { formatted, selected };
}
