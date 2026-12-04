import React, { useState } from 'react';
import { jsonNodeTemplates } from '../utils/jsonStructureEditing';

export default function JSONNodeDialog({ target, onClose, onApply }) {
  const { node, action, content } = target;
  const [key, setKey] = useState(action === 'edit' ? String(node.key ?? '') : '');
  const initialValue = action === 'edit' ? content.slice(node.from, node.to) : '""';
  const initialIsString = initialValue.startsWith('"');
  const [valueType, setValueType] = useState(initialIsString ? 'string' : 'json');
  const [value, setValue] = useState(initialIsString ? JSON.parse(initialValue) : initialValue);
  const [error, setError] = useState('');
  const [templateId, setTemplateId] = useState('');
  const templates = action === 'add' ? jsonNodeTemplates(node) : [];
  const needsKey = action === 'add' ? node.container === 'object' : node.parent?.container === 'object';
  return <div className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center" onClick={onClose}>
    <form role="dialog" aria-modal="true" aria-label={`${action} JSON node`} className="bg-gray-900 text-gray-100 border border-gray-600 rounded-lg p-5 w-full max-w-lg space-y-4 max-h-[90vh] overflow-y-auto" onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') onClose(); }} onSubmit={event => { event.preventDefault(); try { onApply(key, valueType === 'string' ? JSON.stringify(value) : value); } catch (failure) { setError(failure.message); } }}>
      <h2 className="text-lg font-semibold">{action === 'add' ? 'Add JSON node' : action === 'delete' ? 'Delete JSON node' : 'Edit JSON node'}</h2>
      {action === 'delete' ? <p>Delete {node.label} and all its children?</p> : <>
        {needsKey && <label className="block">Property name<input autoFocus className="block w-full mt-1 p-2 bg-gray-800 border border-gray-600 rounded" value={key} onChange={event => setKey(event.target.value)} /></label>}
        <label className="block">Value type<select className="block w-full mt-1 p-2 bg-gray-800 border border-gray-600 rounded" value={valueType} onChange={event => {
          const nextType = event.target.value;
          if (nextType === 'json') setValue(JSON.stringify(value));
          else { try { const parsed = JSON.parse(value); setValue(typeof parsed === 'string' ? parsed : value); } catch { /* Keep text when switching from incomplete JSON. */ } }
          setValueType(nextType);
          setError('');
        }}><option value="string">String (plain text)</option><option value="json">JSON (number, boolean, null, object, array)</option></select></label>
        <label className="block">Value<textarea autoFocus={!needsKey} className="block w-full mt-1 p-2 bg-gray-800 border border-gray-600 rounded font-mono" rows={7} value={value} onChange={event => setValue(event.target.value)} /></label>
        {templates.length > 0 && <div className="space-y-2">
          <label className="block">Nested structure (optional)<select className="block w-full mt-1 p-2 bg-gray-800 border border-gray-600 rounded" value={templateId} onChange={event => {
            const selectedId = event.target.value;
            setTemplateId(selectedId);
            const template = templates.find(candidate => candidate.id === selectedId);
            if (!template) return;
            setValue(template.value);
            setValueType('json');
            setError('');
          }}>
            <option value="">Choose an existing object or array</option>
            {templates.map(template => <option key={template.id} value={template.id}>{template.label}</option>)}
          </select></label>
          <p className="text-xs text-gray-400">Keeps property names, objects, arrays, and item positions. Leaf values become null. Review the generated JSON before applying.</p>
        </div>}
        <p className="text-xs text-gray-400">{valueType === 'string' ? 'Enter plain text without surrounding quotes. Quotes and line breaks are escaped automatically.' : 'Enter valid JSON, such as 42, true, null, {}, or [].'}</p>
      </>}
      {error && <p role="alert" className="text-red-300">{error}</p>}
      <div className="flex justify-end gap-3"><button type="button" onClick={onClose}>Cancel</button><button type="submit" className="px-3 py-1 bg-indigo-600 rounded">{action === 'delete' ? 'Delete' : 'Apply'}</button></div>
    </form>
  </div>;
}
