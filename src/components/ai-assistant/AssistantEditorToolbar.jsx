import React, { useEffect, useRef, useState } from 'react';
import { Plus, Upload, Save, Search, Code2, MoreHorizontal, Settings } from 'lucide-react';
import ToolbarMenu from '../ToolbarMenu';

export default function AssistantEditorToolbar({ theme, documentId, hasDocument, canSave, onNew, onOpen, onSave, onSaveAs, onFind, onFormat, onCompare, onConvert, currentFormat, onSchema, canConvert, structureAvailable, structureVisible, onStructure, graphAvailable, graphVisible, onGraph, filesVisible, onFiles, onSplit, vimEnabled, onVim, onAISettings }) {
  const container = useRef(null), anchor = useRef(null);
  const [wide, setWide] = useState(false), [menu, setMenu] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(entries => setWide(entries[0].contentRect.width >= 600));
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => setMenu(false), [documentId]);
  const dark = theme === 'dark';
  const buttonClass = `flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs shrink-0 disabled:opacity-40 ${dark ? 'text-gray-200 hover:bg-gray-700' : 'text-gray-700 hover:bg-gray-200'}`;
  const item = (label, action, disabled = false, checked) => <button key={label} role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={checked} disabled={disabled} onClick={() => { setMenu(false); action(); }} className={`flex w-full items-center justify-between gap-2 text-left px-3 py-2 text-xs disabled:opacity-40 ${dark ? 'text-gray-200 hover:bg-gray-700' : 'text-gray-800 hover:bg-gray-100'}`}><span>{label}</span>{checked !== undefined && <span aria-hidden="true">{checked ? '✓' : ''}</span>}</button>;
  return <div ref={container} role="toolbar" aria-label="Assistant editor tools" className={`flex shrink-0 items-center gap-1 min-w-0 border-b px-2 py-1 ${dark ? 'border-gray-700 bg-gray-800' : 'border-gray-300 bg-gray-100'}`}>
    {[[Plus, 'New file', onNew, false], [Upload, 'Open file', onOpen, false], [Save, 'Save file', onSave, !canSave], [Search, 'Find and replace', onFind, !hasDocument], [Code2, 'Format document', onFormat, !hasDocument]].map(([Icon, label, action, disabled]) => <button key={label} type="button" title={label} aria-label={label} onClick={() => action()} disabled={disabled} className={buttonClass}><Icon className="w-4 h-4"/>{wide && <span>{label.split(' ')[0]}</span>}</button>)}
    <div className="flex-1 min-w-0"/>
    <div ref={anchor} className="shrink-0">
      <button type="button" title="More editor tools" aria-label="More editor tools" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(value => !value)} className={buttonClass}><MoreHorizontal className="w-4 h-4"/>{wide && <span>More</span>}</button>
      {menu && <ToolbarMenu anchorRef={anchor} onClose={() => setMenu(false)} theme={theme} label="Assistant editor tools" align="right" width={230}>
        {item('Save as…', onSaveAs, !hasDocument)}
        {item('Compare files', onCompare)}
        <div className={`my-1 border-t ${dark ? 'border-gray-700' : 'border-gray-200'}`}/>
        {item('Show file explorer', onFiles, false, filesVisible)}
        {structureAvailable && item('Show structure', onStructure, false, structureVisible)}
        {graphAvailable && item('Show graph', onGraph, false, graphVisible)}
        {item('Split editor', onSplit, !hasDocument)}
        {item('Vim mode', onVim, false, vimEnabled)}
        {canConvert && <>
          <div className={`my-1 border-t ${dark ? 'border-gray-700' : 'border-gray-200'}`}/>
          {['json','xml','yaml','toml'].map(format => item(`Convert to ${format.toUpperCase()}`, () => onConvert(format), format === currentFormat))}
          {item('Generate JSON Schema', onSchema, !['json','yaml','toml'].includes(currentFormat))}
        </>}
      </ToolbarMenu>}
    </div>
    <button type="button" title="AI Settings" aria-label="AI Settings" onClick={() => { setMenu(false); onAISettings(); }} className={buttonClass}><Settings className="w-4 h-4"/>{wide && <span>AI Settings</span>}</button>
  </div>;
}
