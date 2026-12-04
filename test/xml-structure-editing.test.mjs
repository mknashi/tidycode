import test from 'node:test';
import assert from 'node:assert/strict';
import { editableXMLStructure, applyXMLNodeEdit, formatStructureXML, xmlChildTemplate } from '../src/utils/xmlStructureEditing.js';

test('empty added and edited elements have explicit matching closing tags', () => {
  const text = '<catalog><book/></catalog>';
  const [root] = editableXMLStructure(text);
  const added = applyXMLNodeEdit(text, root, 'add', { name: 'book' });
  assert.ok(added.formatted.includes('<book></book>'));
  assert.equal(added.selected.selfClosing, false);
  const edited = applyXMLNodeEdit(text, root.children[0], 'edit', { name: 'Book' });
  assert.ok(edited.formatted.includes('<Book></Book>'));
});

test('nested templates preserve element shape and namespaces without copying data', () => {
  const text = '<catalog><book id="private" xmlns:p="urn:book"><author>Alice</author><details code="secret"><p:title>Private title</p:title></details><author>Bob</author></book></catalog>';
  const [root] = editableXMLStructure(text);
  const template = xmlChildTemplate(root, 'book');
  assert.deepEqual(template.namespaces, [{ name: 'xmlns:p', source: 'xmlns:p="urn:book"' }]);
  assert.equal(template.value, '<author></author><details><p:title></p:title></details><author></author>');
  assert.deepEqual(xmlChildTemplate(root.children[0], 'book', 'sibling'), template);
  assert.equal(xmlChildTemplate(root, 'Book'), null); // XML names are case-sensitive.
  assert.equal(xmlChildTemplate(root, 'unknown'), null);
  const added = applyXMLNodeEdit(text, root, 'add', { name: 'book', valueType: 'xml', value: template.value, attributes: template.namespaces.map(attribute => attribute.source).join(' ') });
  assert.equal(added.selected.children.length, 3);
  assert.equal(added.selected.children[1].children[0].inner, '');
  assert.doesNotMatch(added.formatted.slice(added.selected.from, added.selected.to), /Alice|Bob|Private|private|secret|code=/);
  assert.equal(added.selected.index, 1);
});

test('compact XML includes nested elements, namespaces, quoted brackets and repeated siblings', () => {
  const text = '<?xml version="1.0"?><p:root xmlns:p="urn:test"><item label="a>b"/><item><nested/></item></p:root>';
  const [root] = editableXMLStructure(text);
  assert.equal(root.tag, 'p:root');
  assert.equal(root.children.length, 2);
  assert.equal(root.children[0].attributes, 'label="a>b"');
  assert.equal(root.children[1].children[0].tag, 'nested');
});
test('edit names, attributes and text with automatic escaping, formatting and selection', () => {
  const text = '<root><old id="1">before</old><other/></root>';
  const result = applyXMLNodeEdit(text, editableXMLStructure(text)[0].children[0], 'edit', { name: 'new', attributes: 'id="2"', value: 'A & B < C' });
  assert.equal(result.formatted, '<root>\n  <new id="2">A &amp; B &lt; C</new>\n  <other/>\n</root>');
  assert.equal(result.selected.tag, 'new');
  assert.equal(result.selected.line, 2);
});
test('add a child to empty, self-closing, populated and mixed content elements', () => {
  for (const text of ['<root/>', '<root></root>', '<root><a/></root>', '<root>text<a/>tail</root>']) {
    const result = applyXMLNodeEdit(text, editableXMLStructure(text)[0], 'add', { name: 'item', value: '<nested/>', valueType: 'xml' });
    assert.equal(result.selected.tag, 'item');
    assert.equal(result.selected.children[0].tag, 'nested');
    assert.equal(result.selected.index, editableXMLStructure(text)[0].children.length);
    if (text.includes('tail')) assert.ok(result.formatted.includes('text<a/>tail<item>'));
  }
});
test('add a sibling after a repeated name, retaining the correct selection', () => {
  const text = '<root><item/><item/></root>';
  const result = applyXMLNodeEdit(text, editableXMLStructure(text)[0].children[0], 'add', { name: 'item', placement: 'sibling', attributes: 'id="new"' });
  assert.equal(result.selected.index, 1);
  assert.equal(result.selected.attributes, 'id="new"');
  assert.equal(result.selected.parent.children.length, 3);
});
test('delete first, middle, last and only child while preserving surrounding markup', () => {
  for (const text of ['<root><a/><b/><c/></root>', '<root><!--keep--><only/></root>']) {
    const [root] = editableXMLStructure(text);
    root.children.forEach(node => {
      const { formatted, selected } = applyXMLNodeEdit(text, node, 'delete');
      assert.equal(editableXMLStructure(formatted)[0].children.length, root.children.length - 1);
      assert.equal(selected, null);
      if (text.includes('<!--keep-->')) assert.ok(formatted.includes('<!--keep-->'));
    });
  }
});
test('preserve declarations, doctype, comments, CDATA, entities, mixed text and xml:space', () => {
  const text = '<?xml version="1.0"?><!DOCTYPE root><root><!--keep--><p>Hello <b>world</b> &amp; friends!</p><raw><![CDATA[x < y]]></raw><keep xml:space="preserve">  <a/> \n </keep></root>';
  const formatted = formatStructureXML(text);
  for (const fragment of ['<?xml version="1.0"?>', '<!DOCTYPE root>', '<!--keep-->', '<p>Hello <b>world</b> &amp; friends!</p>', '<raw><![CDATA[x < y]]></raw>', '<keep xml:space="preserve">  <a/> \n </keep>']) assert.ok(formatted.includes(fragment), fragment);
});
test('reject malformed XML, multiple roots, invalid edits and deleting or adding beside the root', () => {
  for (const text of ['<root>', '<a></b>', '<a/><b/>']) assert.throws(() => editableXMLStructure(text));
  const text = '<root/>';
  const [root] = editableXMLStructure(text);
  assert.throws(() => applyXMLNodeEdit(text, root, 'delete'), /root/);
  assert.throws(() => applyXMLNodeEdit(text, root, 'add', { name: 'item', placement: 'sibling' }), /root/);
  assert.throws(() => applyXMLNodeEdit(text, root, 'edit', { name: 'bad name' }), /name/);
  assert.throws(() => applyXMLNodeEdit(text, root, 'edit', { name: 'root', valueType: 'xml', value: '<broken>' }));
});
