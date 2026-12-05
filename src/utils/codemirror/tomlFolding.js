import { foldService } from '@codemirror/language';
import { parseTOML } from 'toml-eslint-parser';

// The gutter asks about each visible line. Parse once per immutable document.
const cache = new WeakMap();

function foldRanges(doc) {
  if (cache.has(doc)) return cache.get(doc);
  const ranges = new Map();
  function add(start, from, to) {
    const line = doc.lineAt(start);
    if (to <= line.to || from >= to) return;
    // Prefer the outer section when a value starts on its header line.
    if (!ranges.has(line.from)) ranges.set(line.from, { from, to });
  }
  function visit(node) {
    if (node.type === 'TOMLTable' && node.body.length) {
      add(node.range[0], doc.lineAt(node.range[0]).to, node.range[1]);
    } else if (node.type === 'TOMLArray' || node.type === 'TOMLInlineTable') {
      add(node.range[0], node.range[0] + 1, node.range[1] - 1);
    } else if (node.type === 'TOMLValue' && node.multiline) {
      add(node.range[0], node.range[0] + 3, node.range[1] - 3);
    }
    if (node.body) node.body.forEach(visit);
    if (node.elements) node.elements.forEach(visit);
    if (node.type === 'TOMLKeyValue') visit(node.value);
  }
  try {
    visit(parseTOML(doc.toString(), { tomlVersion: '1.0.0' }));
  } catch {
    // Incomplete input is normal while editing. Never hide guessed ranges.
    ranges.clear();
  }
  cache.set(doc, ranges);
  return ranges;
}

export const tomlFolding = foldService.of((state, lineStart) =>
  foldRanges(state.doc).get(lineStart) ?? null);
