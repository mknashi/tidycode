import React, { useMemo, useState } from 'react';
import { tomlNodeInitialValue, tomlNodeTemplates } from '../utils/tomlStructureEditing';

export default function TOMLNodeDialog({ target, onClose, onApply }) {
  const { node, action, content } = target;
  const tableEdit = action === 'edit' && ['root', 'table', 'table-entry', 'implicit-table'].includes(node.kind) && !node.inlineOwner;
  const [initial] = useState(() => action === 'edit' ? tomlNodeInitialValue(content, node) : { value: '', valueType: node.kind === 'array-tables' ? 'table' : 'string' });
  const [key, setKey] = useState(action === 'edit' ? String(node.key ?? '') : '');
  const [value, setValue] = useState(initial.value);
  const [valueType, setValueType] = useState(initial.valueType);
  const [placement, setPlacement] = useState(node.container || !node.parent ? 'child' : 'sibling');
  const [dottedKey, setDottedKey] = useState(false);
  const [templateId, setTemplateId] = useState('');
  const [error, setError] = useState('');
  const parent = action === 'add' ? placement === 'sibling' ? node.parent : node : node.parent;
  const needsKey = parent?.container === 'object';
  const arrayTableEntry = action === 'add' && parent?.kind === 'array-tables';
  const canAddTables = action === 'add' && parent?.container === 'object' && !['inline-table', 'array'].includes(parent.kind) && !parent.inlineOwner;
  const templates = useMemo(() => action === 'add' && parent ? tomlNodeTemplates(content, parent) : [], [action, content, parent]);
  const fieldClass = 'block w-full mt-1 p-2 bg-gray-800 border border-gray-600 rounded';
  return <div className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center" onClick={onClose}>
    <form role="dialog" aria-modal="true" aria-label={`${action} TOML node`} className="bg-gray-900 text-gray-100 border border-gray-600 rounded-lg p-5 w-full max-w-lg space-y-4 max-h-[90vh] overflow-y-auto" onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') onClose(); }} onSubmit={event => {
      event.preventDefault();
      try { onApply({ key, value, valueType: arrayTableEntry ? 'table' : valueType, placement, dottedKey }); } catch (failure) { setError(failure.message); }
    }}>
      <h2 className="text-lg font-semibold">{action === 'add' ? 'Add TOML node' : action === 'delete' ? 'Delete TOML node' : 'Edit TOML node'}</h2>
      {action === 'delete' ? <p>Delete {node.label} and all its children?</p> : <>
        {action === 'add' && node.parent && <label className="block">Add as<select className={fieldClass} value={placement} onChange={event => {
          setPlacement(event.target.value); setTemplateId('');
          const next = event.target.value === 'sibling' ? node.parent : node;
          setValueType(next.kind === 'array-tables' ? 'table' : 'string'); setValue(''); setError('');
        }}>{node.container && <option value="child">Child (inside this table or array)</option>}<option value="sibling">Sibling (after this node)</option></select></label>}
        {needsKey && <>
          <label className="block">Property name<input autoFocus className={fieldClass} value={key} onChange={event => setKey(event.target.value)} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={dottedKey} onChange={event => setDottedKey(event.target.checked)} />Treat name as a dotted TOML key</label>
          <p className="text-xs text-gray-400">Names are quoted safely by default, so a dot stays part of the name. Enable dotted keys for paths such as server.port.</p>
        </>}
        {valueType === 'rename' ? <p className="text-sm text-gray-400">Rename this group here. Edit its individual entries to change their values or nested content.</p> : <>
          {!tableEdit && !arrayTableEntry && <label className="block">Value type<select className={fieldClass} value={valueType} onChange={event => {
            const next = event.target.value;
            if (next === 'toml' && ['string', 'literal', 'multiline', 'multiline-literal'].includes(valueType)) setValue(JSON.stringify(value));
            if (['table', 'array-tables'].includes(next)) setValue('');
            setValueType(next); setError('');
          }}><option value="string">String (plain text)</option><option value="literal">Literal string (single quotes)</option><option value="multiline">Multiline basic string (triple double quotes)</option><option value="multiline-literal">Multiline literal string (triple single quotes)</option><option value="toml">TOML value (array, inline table, number, boolean, date/time)</option>{canAddTables && <><option value="table">Table [name]</option><option value="array-tables">Array of tables [[name]]</option></>}</select></label>}
          <label className="block">{tableEdit || arrayTableEntry || ['table', 'array-tables'].includes(valueType) ? 'Table contents (TOML)' : 'Value'}<textarea autoFocus={!needsKey} className={`${fieldClass} font-mono`} rows={7} value={value} onChange={event => setValue(event.target.value)} /></label>
          {templates.length > 0 && <div className="space-y-2">
            <label className="block">Nested structure (optional)<select className={fieldClass} value={templateId} onChange={event => {
              setTemplateId(event.target.value);
              const template = templates.find(item => item.id === event.target.value);
              if (template) { setValue(template.value); setValueType(template.valueType); setError(''); }
            }}><option value="">Choose an existing table or array</option>{templates.map(template => <option key={template.id} value={template.id}>{template.label}</option>)}</select></label>
            <p className="text-xs text-gray-400">Templates keep nested structure using empty strings, 0, false, and neutral dates/times. Existing values and comments are not copied. TOML has no null value.</p>
          </div>}
          <p className="text-xs text-gray-400">{tableEdit || arrayTableEntry || ['table', 'array-tables'].includes(valueType) ? 'Enter key = value assignments and relative [nested] or [[nested]] sections. Matching headers and nested paths are added automatically.' : valueType === 'toml' ? 'Examples: [1, 2], { host = "localhost" }, 0xFF, 1_000, true, 1979-05-27, or 12:30:00. TOML has no null.' : 'Enter plain text. The selected string style is applied automatically.'}</p>
        </>}
      </>}
      {error && <p role="alert" className="text-red-300">{error}</p>}
      <div className="flex justify-end gap-3"><button type="button" onClick={onClose}>Cancel</button><button type="submit" className="px-3 py-1 bg-indigo-600 rounded">{action === 'delete' ? 'Delete' : 'Apply'}</button></div>
    </form>
  </div>;
}
