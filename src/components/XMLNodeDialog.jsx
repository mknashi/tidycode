import React, { useState } from 'react';
import { xmlChildTemplate } from '../utils/xmlStructureEditing';

export default function XMLNodeDialog({ target, onClose, onApply }) {
  const { node, action } = target;
  const [name, setName] = useState(action === 'edit' ? node.tag : '');
  const [attributes, setAttributes] = useState(action === 'edit' ? node.attributes : '');
  const [value, setValue] = useState(action === 'edit' ? node.inner : '');
  const [valueType, setValueType] = useState(action === 'edit' && /[<&]/.test(node.inner) ? 'xml' : 'text');
  const [placement, setPlacement] = useState(node.parent && !node.children.length ? 'sibling' : 'child');
  const [error, setError] = useState('');
  const template = action === 'add' ? xmlChildTemplate(node, name, placement) : null;
  const fieldClass = 'block w-full mt-1 p-2 bg-gray-800 border border-gray-600 rounded';
  return <div className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center" onClick={onClose}>
    <form role="dialog" aria-modal="true" aria-label={`${action} XML node`} className="bg-gray-900 text-gray-100 border border-gray-600 rounded-lg p-5 w-full max-w-lg space-y-4 max-h-[90vh] overflow-y-auto" onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') onClose(); }} onSubmit={event => {
      event.preventDefault();
      try { onApply({ name, attributes, value, valueType, placement }); } catch (failure) { setError(failure.message); }
    }}>
      <h2 className="text-lg font-semibold">{action === 'add' ? 'Add XML node' : action === 'delete' ? 'Delete XML node' : 'Edit XML node'}</h2>
      {action === 'delete' ? <p>Delete {node.label} and all its children?</p> : <>
        {action === 'add' && node.parent && <label className="block">Add as<select className={fieldClass} value={placement} onChange={event => setPlacement(event.target.value)}><option value="child">Child (inside this element)</option><option value="sibling">Sibling (after this element)</option></select></label>}
        <label className="block">Element name<input autoFocus className={fieldClass} value={name} onChange={event => setName(event.target.value)} placeholder="item" /></label>
        <label className="block">Attributes (optional)<textarea className={`${fieldClass} font-mono`} rows={2} value={attributes} onChange={event => setAttributes(event.target.value)} placeholder={'id="123"'} /></label>
        <label className="block">Content type<select className={fieldClass} value={valueType} onChange={event => {
          const next = event.target.value;
          if (next === 'xml') setValue(value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
          setValueType(next);
          setError('');
        }}><option value="text">Text (plain text)</option><option value="xml">XML (nested elements or markup)</option></select></label>
        <label className="block">Content<textarea className={`${fieldClass} font-mono`} rows={6} value={value} onChange={event => setValue(event.target.value)} /></label>
        {template && <div className="space-y-1">
          <button type="button" className="px-3 py-1 rounded border border-indigo-400 text-indigo-200 hover:bg-indigo-600/30" onClick={() => {
            setValue(template.value);
            setValueType('xml');
            const declared = new Set([...attributes.matchAll(/(?:^|\s)(xmlns(?::[^\s=]+)?)\s*=/g)].map(match => match[1]));
            setAttributes([attributes.trim(), ...template.namespaces.filter(attribute => !declared.has(attribute.name)).map(attribute => attribute.source)].filter(Boolean).join(' '));
            setError('');
          }}>Use nested structure from &lt;{template.tag}&gt;</button>
          <p className="text-xs text-gray-400">Creates empty nested elements from an existing element of the same name. Text and attribute values are not copied; namespace declarations are retained. Review the content before applying.</p>
        </div>}
        <p className="text-xs text-gray-400">{valueType === 'text' ? 'Enter plain text. XML special characters are escaped automatically.' : 'Enter inner XML, such as <item>text</item>. Namespace prefixes must be declared.'}</p>
      </>}
      {error && <p role="alert" className="text-red-300">{error}</p>}
      <div className="flex justify-end gap-3"><button type="button" onClick={onClose}>Cancel</button><button type="submit" className="px-3 py-1 bg-indigo-600 rounded">{action === 'delete' ? 'Delete' : 'Apply'}</button></div>
    </form>
  </div>;
}
