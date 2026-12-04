import AssistantIcon from './AssistantIcon';
import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Code2, Columns } from 'lucide-react';

export default function AIAssistantWorkspace({ theme, chat, children, isStreaming, draftOpened, accountControl, active = true, visible = true }) {
  const container = useRef(null);
  const [width, setWidth] = useState(() => {
    try { const saved = Number(localStorage.getItem('tidycode-assistant-width')); return saved >= 25 && saved <= 65 ? saved : 40; } catch { return 40; }
  });
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 900px)').matches);
  const [pane, setPane] = useState('chat');
  const [maximized, setMaximized] = useState(null);
  const [dragging, setDragging] = useState(false);
  const previousDraft = useRef(draftOpened);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)');
    const update = () => setMobile(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (previousDraft.current !== draftOpened) { setPane('editor'); setMaximized(null); previousDraft.current = draftOpened; }
  }, [draftOpened]);
  useEffect(() => { try { localStorage.setItem('tidycode-assistant-width', String(width)); } catch { /* Layout persistence is optional. */ } }, [width]);
  useEffect(() => {
    if (!dragging) return;
    const move = event => {
      const bounds = container.current?.getBoundingClientRect();
      if (bounds?.width) setWidth(Math.max(25, Math.min(65, (event.clientX - bounds.left) / bounds.width * 100)));
    };
    const stop = () => setDragging(false);
    const oldCursor = document.body.style.cursor, oldSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop); window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); window.removeEventListener('blur', stop);
      document.body.style.cursor = oldCursor; document.body.style.userSelect = oldSelect;
    };
  }, [dragging]);
  const dark = theme === 'dark';
  const chatVisible = active && (mobile ? pane === 'chat' : maximized !== 'editor');
  const editorVisible = !active || (mobile ? pane === 'editor' : maximized !== 'chat');
  return <section aria-label={active ? "AI Assistant workspace" : undefined} style={{ display: visible ? 'flex' : 'none' }} className={`flex-1 min-h-0 min-w-0 flex flex-col ${dark ? 'bg-gray-950 text-gray-200' : 'bg-gray-50 text-gray-800'}`}>
    <header style={{ display: active ? 'flex' : 'none' }} className={`flex items-center justify-between px-3 py-2 border-b shrink-0 ${dark ? 'border-gray-800' : 'border-gray-200'}`}>
      <h1 className="text-sm font-semibold flex items-center gap-2"><AssistantIcon className="w-4 h-4 text-indigo-400"/>AI Assistant <span className={`rounded px-1 text-[10px] font-medium ${dark ? 'bg-indigo-500/15 text-indigo-400' : 'bg-indigo-100 text-indigo-700'}`}>Beta</span>{isStreaming && <span className="text-[10px] font-normal text-indigo-400" role="status">Generating…</span>}</h1>
      <div className="flex items-center gap-1 text-xs">
        {accountControl}
        <button aria-pressed={mobile ? pane === 'chat' : maximized === 'chat'} title={mobile ? 'Show conversation' : 'Maximize conversation'} className="rounded p-1.5 hover:bg-indigo-500/15" onClick={() => mobile ? setPane('chat') : setMaximized(maximized === 'chat' ? null : 'chat')}><MessageSquare className="w-4 h-4"/></button>
        {!mobile && <button title="Show both panes" className="rounded p-1.5 hover:bg-indigo-500/15" onClick={() => setMaximized(null)}><Columns className="w-4 h-4"/></button>}
        <button aria-pressed={mobile ? pane === 'editor' : maximized === 'editor'} title={mobile ? 'Show editor' : 'Maximize editor'} className="rounded p-1.5 hover:bg-indigo-500/15" onClick={() => mobile ? setPane('editor') : setMaximized(maximized === 'editor' ? null : 'editor')}><Code2 className="w-4 h-4"/></button>
      </div>
    </header>
    <div ref={container} className="flex flex-1 min-h-0 min-w-0">
      <div data-assistant-pane="chat" className="min-w-0 min-h-0 flex flex-col" style={{ display: chatVisible ? 'flex' : 'none', width: !active || mobile || maximized ? '100%' : `${width}%` }}>{chat}</div>
      {active && !mobile && !maximized && <div role="separator" aria-label="Resize conversation and editor" aria-orientation="vertical" aria-valuemin={25} aria-valuemax={65} aria-valuenow={Math.round(width)} tabIndex={0}
        onPointerDown={event => { event.preventDefault(); setDragging(true); }}
        onKeyDown={event => { if (['ArrowLeft','ArrowRight','Home'].includes(event.key)) { event.preventDefault(); setWidth(value => event.key === 'Home' ? 40 : Math.max(25, Math.min(65, value + (event.key === 'ArrowLeft' ? -2 : 2)))); } }}
        className={`w-1 shrink-0 cursor-col-resize touch-none hover:bg-indigo-500 focus:bg-indigo-500 focus:outline-none ${dark ? 'bg-gray-800' : 'bg-gray-300'}`}/>}
      <div data-assistant-pane="editor" className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden" style={{ display: editorVisible ? 'flex' : 'none' }}>{children}</div>
    </div>
  </section>;
}
