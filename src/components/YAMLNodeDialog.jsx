import React, { useState } from 'react';
import { yamlNodeInitialValue, yamlNodeTemplates } from '../utils/yamlStructureEditing';

export default function YAMLNodeDialog({ target, onClose, onApply }) {
  const { node, action, content } = target;
  const initial = action === 'edit' ? yamlNodeInitialValue(content, node) : { value: '', valueType: 'string' };
  const [key, setKey] = useState(action === 'edit' ? String(node.key ?? '') : '');
  const [value, setValue] = useState(initial.value);
  const [valueType, setValueType] = useState(initial.valueType);
  const [anchor, setAnchor] = useState(action === 'edit' ? node.ast?.anchor || '' : '');
  const [placement, setPlacement] = useState(node.container || !node.parent ? 'child' : 'sibling');
  const [templateId, setTemplateId] = useState('');
  const [error, setError] = useState('');
  const collection = action === 'add' ? placement === 'sibling' ? node.parent : node : node.parent;
  const templates = action === 'add' && collection ? yamlNodeTemplates(collection) : [];
  const needsKey = collection?.container === 'object';
  const fieldClass = 'block w-full mt-1 p-2 bg-gray-800 border border-gray-600 rounded';
  return <div className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center" onClick={onClose}>
    <form role="dialog" aria-modal="true" aria-label={`${action} YAML node`} className="bg-gray-900 text-gray-100 border border-gray-600 rounded-lg p-5 w-full max-w-lg space-y-4 max-h-[90vh] overflow-y-auto" onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') onClose(); }} onSubmit={event => {
      event.preventDefault();
      try { onApply({ key, value, valueType, anchor, placement }); } catch (failure) { setError(failure.message); }
    }}>
      <h2 className="text-lg font-semibold">{action === 'add' ? 'Add YAML node' : action === 'delete' ? 'Delete YAML node' : 'Edit YAML node'}</h2>
      {action === 'delete' ? <p>Delete {node.label} and all its children? Referenced anchors must be kept until their aliases are removed.</p> : <>
        {action === 'add' && node.parent && <label className="block">Add as<select className={fieldClass} value={placement} onChange={event => { setPlacement(event.target.value); setTemplateId(''); }}>
          {node.container && <option value="child">Child (inside this mapping or sequence)</option>}
          <option value="sibling">Sibling (after this node)</option>
        </select></label>}
        {needsKey && <label className="block">Property name<input autoFocus className={fieldClass} value={key} onChange={event => setKey(event.target.value)} /></label>}
        <label className="block">Value type<select className={fieldClass} value={valueType} onChange={event => {
          const next = event.target.value;
          if (next === 'yaml' && valueType !== 'yaml') setValue(JSON.stringify(value));
          setValueType(next);
          setError('');
        }}><option value="string">String (plain text)</option><option value="yaml">YAML (mapping, sequence, number, boolean, null, alias, or tag)</option><option value="literal">Literal multiline string (|)</option><option value="folded">Folded multiline string (&gt;)</option></select></label>
        <label className="block">Value<textarea autoFocus={!needsKey} className={`${fieldClass} font-mono`} rows={7} value={value} onChange={event => setValue(event.target.value)} /></label>
        {templates.length > 0 && <div className="space-y-2">
          <label className="block">Nested structure (optional)<select className={fieldClass} value={templateId} onChange={event => {
            setTemplateId(event.target.value);
            const template = templates.find(candidate => candidate.id === event.target.value);
            if (template) { setValue(template.value); setValueType('yaml'); setError(''); }
          }}><option value="">Choose an existing mapping or sequence</option>{templates.map(template => <option key={template.id} value={template.id}>{template.label}</option>)}</select></label>
          <p className="text-xs text-gray-400">Selecting a template fills its nested structure automatically. Leaf values become null; existing data is not copied.</p>
        </div>}
        <label className="block">Anchor name (optional)<input className={fieldClass} value={anchor} onChange={event => setAnchor(event.target.value)} placeholder="defaults (without &)" /></label>
        <p className="text-xs text-gray-400">{valueType === 'yaml' ? 'Enter YAML, for example enabled: true, [one, two], or *defaults. Existing comments, tags, and document markers are preserved.' : 'Enter plain text. Strings are quoted safely; multiline modes preserve line breaks using YAML block scalars.'}</p>
      </>}
      {error && <p role="alert" className="text-red-300">{error}</p>}
      <div className="flex justify-end gap-3"><button type="button" onClick={onClose}>Cancel</button><button type="submit" className="px-3 py-1 bg-indigo-600 rounded">{action === 'delete' ? 'Delete' : 'Apply'}</button></div>
    </form>
  </div>;
}
