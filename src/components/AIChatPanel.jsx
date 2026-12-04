import AssistantIcon from './ai-assistant/AssistantIcon';
import {skillCharacters} from '../services/skills/packages.js';
/**
 * AIChatPanel Component
 *
 * Resizable bottom panel for multi-turn AI chat conversations.
 * Supports streaming responses, code block rendering, and file context attachment.
 */

import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  Loader2,
  X,
  Trash2,
  Send,
  Square,
  FileCode,
  AlertCircle,
  User,
  Bot,
  Copy,
  Check,
  FileDown,
  Play,
  Plus,
  History,
  Image,
} from 'lucide-react';
import AIProviderSelector from './AIProviderSelector.jsx';

/**
 * Render message content with code block detection and per-block actions.
 * Splits on triple-backtick fences; code segments render as <pre> with
 * Copy/Apply/New Tab buttons; text segments render as <p>.
 */
function MessageContent({
  content,
  codeBg,
  textColor,
  showActions = false,
  activeFileName,
  onApplyBlock,
  onOpenInNewTab,
  btnClasses,
  isDark,
}) {
  const [copiedBlock, setCopiedBlock] = useState(null);
  const copyBlockTimerRef = useRef(null);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (copyBlockTimerRef.current) clearTimeout(copyBlockTimerRef.current);
    };
  }, []);

  if (!content) return null;

  const handleCopyBlock = async (code, blockIdx) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedBlock(blockIdx);
      if (copyBlockTimerRef.current) clearTimeout(copyBlockTimerRef.current);
      copyBlockTimerRef.current = setTimeout(() => {
        copyBlockTimerRef.current = null;
        setCopiedBlock(null);
      }, 2000);
    } catch (err) {
      console.error('Failed to copy code block:', err);
    }
  };

  // Split by triple-backtick fences (with optional language tag)
  const parts = content.split(/(```[\s\S]*?```)/g);
  let blockIdx = 0;

  return parts.map((part, i) => {
    if (part.startsWith('```') && part.endsWith('```')) {
      const currentBlockIdx = blockIdx++;
      // Strip fences and extract language tag
      const inner = part.slice(3, -3);
      const newlineIdx = inner.indexOf('\n');
      const lang = newlineIdx >= 0 ? inner.slice(0, newlineIdx).trim() : '';
      const code = newlineIdx >= 0 ? inner.slice(newlineIdx + 1) : inner;

      return (
        <div key={i} className="my-1">
          {lang && (
            <div className={`text-[10px] px-2 py-0.5 rounded-t ${codeBg} ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>
              {lang}
            </div>
          )}
          <pre
            className={`p-2 ${lang ? 'rounded-b' : 'rounded'} text-xs leading-5 font-mono whitespace-pre-wrap break-words ${codeBg}`}
          >
            {code}
          </pre>
          {showActions && code.trim() && (
            <div className="flex items-center gap-1 mt-0.5">
              {/* Copy code block */}
              <button
                onClick={() => handleCopyBlock(code, currentBlockIdx)}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] ${btnClasses}`}
                title="Copy code"
              >
                {copiedBlock === currentBlockIdx ? (
                  <>
                    <Check className="w-3 h-3 text-green-400" />
                    <span className="text-green-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>
              {/* Apply to active file */}
              {activeFileName && onApplyBlock && (
                <button
                  onClick={() => onApplyBlock(code)}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] ${btnClasses}`}
                  title={`Review changes to ${activeFileName}`}
                >
                  <Play className="w-3 h-3" />
                  <span>Review changes</span>
                </button>
              )}
              {/* Open in new tab */}
              {onOpenInNewTab && (
                <button
                  onClick={() => {
                    const ext = ({ javascript: 'js', typescript: 'ts', python: 'py', bash: 'sh', shell: 'sh', markdown: 'md' })[lang] || lang || 'txt';
                    onOpenInNewTab(code, `Assistant draft.${ext}`);
                  }}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] ${btnClasses}`}
                  title="Open in new tab"
                >
                  <FileDown className="w-3 h-3" />
                  <span>Open as draft</span>
                </button>
              )}
            </div>
          )}
        </div>
      );
    }

    if (!part.trim()) return null;

    return (
      <p key={i} className={`text-xs leading-5 whitespace-pre-wrap break-words ${textColor}`}>
        {part}
      </p>
    );
  });
}

export default function AIChatPanel({
  theme = 'dark',
  messages = [],
  isStreaming = false,
  error = null,
  onSend,
  onAbort,
  onClear,
  onClose,
  onRetry,
  height = 300,
  onHeightChange,
  activeFileName = '',
  onApplyCode,
  onOpenInNewTab,
  currentProvider = '',
  currentModel = '',
  availableModels = [],
  onProviderChange,
  onModelChange,
  refreshKey = 0,
  providerName = '',
  // Session management
  sessions = [],
  activeSessionId = null,
  onNewSession,
  onLoadSession,
  onDeleteSession,
  onRenameSession,
  variant = 'compact',
  connectionControl,
  customConnectionSelected = false,
  attachments = [],
  onAttachFile,
  onOpenProjectContext,
  onOpenSkills,
  activeSkills = [],
  skillLibraryEntries = [],
  onDeactivateSkill,
  projectName,
  contextBudget = 100000,
  onRemoveAttachment,
  persisted = false,
  onPersistedChange,
  storageError,
  storageSaving,
  historyReady = true,
  onRetryStorage,
  onOpenSettings,
  runInfo,
  destinationLabel = '',
  conversationTitle = 'New conversation',
  draft = '',
  onDraftChange,
  images,
  onImagesChange,
}) {
  const isDark = theme === 'dark';
  const [localInput, setLocalInput] = useState('');
  const input = onDraftChange ? draft : localInput;
  const setInput = onDraftChange || setLocalInput;
  const workspace = variant === 'workspace';
  const [sessionSearch, setSessionSearch] = useState('');
  const [renameId, setRenameId] = useState(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [previewId, setPreviewId] = useState(null);

  const [copiedIndex, setCopiedIndex] = useState(null); // index of message with copy feedback
  const [copiedAll, setCopiedAll] = useState(false);
  const [showSessionHistory, setShowSessionHistory] = useState(false);
  const [localImages, setLocalImages] = useState([]);
  const pastedImages = images || localImages;
  const setPastedImages = onImagesChange || setLocalImages; // Array of { dataUrl, name }
  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const dragRef = useRef(null);
  const startYRef = useRef(0);
  const startHeightRef = useRef(0);
  const dragCleanupRef = useRef(null);
  const copyTimerRef = useRef(null);
  const copyAllTimerRef = useRef(null);
  const sessionHistoryRef = useRef(null);
  const fileInputRef = useRef(null);

  // Theme classes (matching AIResultsPanel)
  const bgColor = isDark ? 'bg-gray-900' : 'bg-white';
  const borderColor = isDark ? 'border-gray-700' : 'border-gray-200';
  const headerBg = isDark ? 'bg-gray-800' : 'bg-gray-100';
  const textColor = isDark ? 'text-gray-200' : 'text-gray-800';
  const mutedColor = isDark ? 'text-gray-400' : 'text-gray-500';
  const btnClasses = isDark
    ? 'text-gray-400 hover:text-gray-200 hover:bg-gray-700'
    : 'text-gray-500 hover:text-gray-800 hover:bg-gray-200';
  const codeBg = isDark ? 'bg-gray-950' : 'bg-gray-50';

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // Focus input when panel opens or streaming completes
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!isStreaming) {
      inputRef.current?.focus();
    }
  }, [isStreaming]);

  // Click outside to close session history
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (sessionHistoryRef.current && !sessionHistoryRef.current.contains(e.target)) {
        setShowSessionHistory(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (copyAllTimerRef.current) clearTimeout(copyAllTimerRef.current);
    };
  }, []);

  // Resize drag handling
  const handleDragStart = useCallback(
    (e) => {
      e.preventDefault();
      startYRef.current = e.clientY;
      startHeightRef.current = height;
      dragRef.current = true;

      const handleDragMove = (e) => {
        if (!dragRef.current) return;
        const delta = startYRef.current - e.clientY;
        const newHeight = Math.max(150, Math.min(600, startHeightRef.current + delta));
        onHeightChange?.(newHeight);
      };

      const handleDragEnd = () => {
        dragRef.current = false;
        dragCleanupRef.current = null;
        document.removeEventListener('mousemove', handleDragMove);
        document.removeEventListener('mouseup', handleDragEnd);
      };

      // Store cleanup so unmount can remove listeners
      dragCleanupRef.current = () => {
        document.removeEventListener('mousemove', handleDragMove);
        document.removeEventListener('mouseup', handleDragEnd);
      };

      document.addEventListener('mousemove', handleDragMove);
      document.addEventListener('mouseup', handleDragEnd);
    },
    [height, onHeightChange]
  );

  // Send message
  const handleSend = useCallback(async () => {
    if ((!input.trim() && pastedImages.length === 0) || isStreaming) return;
    const accepted = await onSend?.(input.trim(), false, pastedImages);
    if (accepted === false) return;
    setInput('');
    setPastedImages([]);
  }, [input, isStreaming, onSend, pastedImages]);

  // Handle keyboard in textarea
  const handleKeyDown = useCallback(
    (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend]
  );

  // Handle paste event for images
  const handlePaste = useCallback((e) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (const item of items) {
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (!file) continue;

        const reader = new FileReader();
        reader.onload = (ev) => {
          setPastedImages(prev => [...prev, {
            dataUrl: ev.target.result,
            name: file.name || `image-${Date.now()}.png`,
            type: file.type,
          }]);
        };
        reader.readAsDataURL(file);
      }
    }
  }, []);

  // Handle image file selection
  const handleImageSelect = useCallback((e) => {
    const files = e.target.files;
    if (!files) return;

    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      const reader = new FileReader();
      reader.onload = (ev) => {
        setPastedImages(prev => [...prev, {
          dataUrl: ev.target.result,
          name: file.name,
          type: file.type,
        }]);
      };
      reader.readAsDataURL(file);
    }
    // Reset input so same file can be re-selected
    e.target.value = '';
  }, []);

  // Remove a pasted image
  const removeImage = useCallback((index) => {
    setPastedImages(prev => prev.filter((_, i) => i !== index));
  }, []);

  // Copy a single message
  const handleCopyMessage = useCallback(async (content, index) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedIndex(index);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedIndex(null);
      }, 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  }, []);

  // Copy entire conversation
  const handleCopyAll = useCallback(async () => {
    const text = messages
      .map((msg) => `${msg.role === 'user' ? 'You' : 'AI'}: ${msg.content}`)
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAll(true);
      if (copyAllTimerRef.current) clearTimeout(copyAllTimerRef.current);
      copyAllTimerRef.current = setTimeout(() => {
        copyAllTimerRef.current = null;
        setCopiedAll(false);
      }, 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  }, [messages]);

  const userBubbleBg = isDark ? 'bg-blue-600/20' : 'bg-blue-50';
  const assistantBubbleBg = isDark ? 'bg-gray-800' : 'bg-gray-100';
  const inputBg = isDark ? 'bg-gray-800' : 'bg-gray-50';
  const inputBorder = isDark ? 'border-gray-600' : 'border-gray-300';

  return (
    <div
      className={`relative flex flex-col min-h-0 min-w-0 ${workspace ? 'h-full' : 'border-t'} ${borderColor} ${bgColor}`}
      style={workspace ? undefined : { height }}
    >
      {/* Resize Handle */}
      {!workspace && <div
        className={`h-1 cursor-ns-resize ${isDark ? 'hover:bg-blue-500/30' : 'hover:bg-blue-300/30'}`}
        onMouseDown={handleDragStart}
      />}

      {/* Header */}
      <div
        className={`flex flex-wrap items-center justify-between gap-1 px-3 py-1.5 border-b ${borderColor} ${headerBg}`}
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          {!workspace && <>
            <AssistantIcon className="w-3.5 h-3.5 text-purple-400" />
            <span className={`text-xs font-medium ${textColor}`}>AI Chat</span>
          </>}
          {connectionControl}
          {!customConnectionSelected && <AIProviderSelector
            theme={theme}
            currentProvider={currentProvider}
            currentModel={currentModel}
            onProviderChange={isStreaming ? undefined : onProviderChange}
            onModelChange={isStreaming ? undefined : onModelChange}
            disabled={isStreaming}
            refreshKey={refreshKey}
          />}
          {isStreaming && (
            <Loader2 className="w-3.5 h-3.5 text-blue-400 animate-spin" />
          )}
        </div>

        <div className="flex items-center gap-1">
          {/* New Chat */}
          <button
            onClick={onNewSession}
            disabled={isStreaming}
            className={`p-1 rounded ${btnClasses}`}
            title="New chat session"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          {/* Session History */}
          <div className={workspace ? '' : 'relative'} ref={sessionHistoryRef}>
            <button
              onClick={() => setShowSessionHistory(prev => !prev)}
              disabled={isStreaming}
              className={`p-1 rounded ${btnClasses}`}
              title="Chat history"
            >
              <History className="w-3.5 h-3.5" />
            </button>

            {showSessionHistory && (
              <div
                className={`${workspace ? 'absolute top-12 left-0 bottom-0 w-80 max-w-full' : 'absolute top-full right-0 mt-1 w-64 max-h-60'} overflow-y-auto rounded border z-50 py-1 ${
                  isDark ? 'bg-gray-800 border-gray-700 shadow-lg' : 'bg-white border-gray-300 shadow-lg'
                }`}
              >
                <div className="flex justify-between items-center px-3 py-2 text-xs"><strong>Conversations</strong><button title="Close conversation history" onClick={() => setShowSessionHistory(false)}><X className="w-4 h-4"/></button></div>
                <input aria-label="Search conversations" placeholder="Find a conversation…" value={sessionSearch} onChange={event => setSessionSearch(event.target.value)} className={`w-full px-3 py-2 text-xs ${inputBg} ${textColor}`} />
                {sessions.filter(session => session.title.toLowerCase().includes(sessionSearch.toLowerCase())).length === 0 ? (
                  <div className={`px-3 py-2 text-xs ${mutedColor}`}>No conversations</div>
                ) : (
                  sessions.filter(session => session.title.toLowerCase().includes(sessionSearch.toLowerCase())).map((session) => (
                    <div
                      key={session.id}
                      className={`flex items-center justify-between px-3 py-1.5 text-xs gap-2 ${
                        isDark ? 'hover:bg-gray-700' : 'hover:bg-gray-100'
                      } ${session.id === activeSessionId ? (isDark ? 'bg-gray-700' : 'bg-gray-100') : ''}`}
                    >
                      {renameId === session.id ? <form className="flex-1 min-w-0 flex" onSubmit={event => { event.preventDefault(); onRenameSession?.(session.id, renameTitle); setRenameId(null); }}>
                        <input autoFocus aria-label="Conversation name" value={renameTitle} onChange={event => setRenameTitle(event.target.value)} className={`w-24 text-xs ${inputBg} ${textColor}`} maxLength={100}/>
                        <button type="submit" title="Save conversation name"><Check className="w-3 h-3"/></button>
                      </form> : <button
                        onClick={() => {
                          onLoadSession?.(session.id);
                          setShowSessionHistory(false);
                        }}
                        className={`flex-1 text-left truncate ${textColor}`}
                        title={session.title}
                      >
                        {session.title}
                      </button>}
                      <button title={`Rename ${session.title}`} onClick={() => { setRenameId(session.id); setRenameTitle(session.title); }} className={`p-1 ${btnClasses}`}>✎</button>
                      <span className={`text-[10px] flex-shrink-0 ${mutedColor}`} title={session.persisted ? 'Saved on this device' : 'Session only'}>
                        {session.persisted ? 'Saved' : 'Session'}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteSession?.(session.id);
                        }}
                        className={`flex-shrink-0 p-0.5 rounded ${btnClasses}`}
                        title="Delete session"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Copy All */}
          <button
            onClick={handleCopyAll}
            disabled={messages.length === 0 || isStreaming}
            className={`p-1 rounded ${btnClasses}`}
            title="Copy entire conversation"
          >
            {copiedAll ? (
              <Check className="w-3.5 h-3.5 text-green-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>

          {/* Clear History */}
          <button
            onClick={onClear}
            disabled={messages.length === 0 || isStreaming}
            className={`p-1 rounded ${btnClasses}`}
            title="Clear conversation"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <button title="Export conversation" disabled={!messages.length || isStreaming} className={`p-1 rounded ${btnClasses}`} onClick={() => {
            const url = URL.createObjectURL(new Blob([messages.map(message => `${message.role === 'user' ? 'You' : 'Assistant'}: ${message.content}${message.skills?.length ? '\nInstruction skills: '+message.skills.map(skill=>skill.name+' v'+skill.revision+' · package '+skill.packageHash+' · snapshot '+skill.snapshotHash).join('; ') : ''}`).join('\n\n')], { type: 'text/plain' }));
            const link = document.createElement('a'); link.href = url; link.download = 'conversation.txt'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}><FileDown className="w-3.5 h-3.5"/></button>
          {onOpenSettings && <button title="AI Settings" className={`p-1 rounded text-xs ${btnClasses}`} onClick={onOpenSettings}>Settings</button>}
          {/* Close */}
          {!workspace && <button
            onClick={onClose}
            className={`p-1 rounded ${btnClasses}`}
            title="Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>}
        </div>
      </div>

      {workspace && <div className={`px-3 py-1 text-xs truncate ${textColor}`} title={conversationTitle}>{conversationTitle}</div>}
      <div className={`flex flex-wrap items-center gap-2 px-3 py-1.5 text-[11px] border-b ${borderColor} ${mutedColor}`}>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={persisted} disabled={isStreaming || !historyReady} onChange={event => onPersistedChange?.(event.target.checked)}/>Save conversation on this device</label>
        <span>{!historyReady ? 'Loading history…' : storageSaving && persisted ? 'Saving…' : persisted ? 'Includes messages and attached context' : 'Session only · cleared on reload'}</span>
      </div>
      {destinationLabel && <div className={`px-3 py-1 text-[10px] truncate ${mutedColor}`} title={destinationLabel}>To: {destinationLabel}</div>}
      {runInfo && <div role="status" className={`px-3 py-1 text-[11px] ${mutedColor}`}>Generating with {runInfo.provider} · {runInfo.model}</div>}
      {storageError && <div role="alert" className="px-3 py-2 text-xs text-amber-500">{storageError} <button onClick={onRetryStorage} className="underline">Retry storage</button></div>}
      {/* Message List */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-3">
        {/* Empty State */}
        {messages.length === 0 && !error && (
          <div className={`flex items-center justify-center h-full text-xs ${mutedColor}`}>
            <div className="text-center max-w-xs space-y-3 px-4"><Bot className="w-8 h-8 mx-auto text-indigo-400"/><h2 className={`text-lg font-semibold ${textColor}`}>What are you working on?</h2><p>Ask a question, review code, or create something new. Add files explicitly when you need context.</p>{onOpenSettings && <button onClick={onOpenSettings} className="text-indigo-400 underline">Configure AI connection</button>}</div>
          </div>
        )}

        {/* Messages */}
        {messages.map((msg, index) => {
          const isUser = msg.role === 'user';
          const isLastAssistant =
            !isUser && index === messages.length - 1 && isStreaming;

          return (
            <div
              key={msg.id || index}
              className={`flex gap-2 ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              {/* Assistant avatar */}
              {!isUser && (
                <div className={`flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center ${isDark ? 'bg-purple-500/20' : 'bg-purple-100'}`}>
                  <Bot className="w-3 h-3 text-purple-400" />
                </div>
              )}

              {/* Message bubble */}
              <div className="max-w-[80%]">
                <div
                  className={`rounded-lg px-3 py-2 ${
                    isUser ? userBubbleBg : assistantBubbleBg
                  }`}
                >
                  {isUser ? (
                    <>
                      {msg.attachments?.length > 0 && <details className="text-[10px] mb-2 opacity-80">
                        <summary className="cursor-pointer">Attached context · {msg.attachments.length} item{msg.attachments.length === 1 ? '' : 's'}</summary>
                        {msg.attachments.map((item, index) => <div key={item.id || index} className="mt-1"><strong>{item.title} · {item.kind || 'file'}</strong>{item.sha256 && <p className="break-all">{item.projectName}/{item.path} · lines {item.startLine}–{item.endLine} · SHA-256 {item.sha256}</p>}<pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all">{item.content}</pre></div>)}
                      </details>}
                      {msg.skills?.length > 0 && <details className="text-[10px] mb-2 opacity-80"><summary className="cursor-pointer">Instruction skills used · {msg.skills.length}</summary>{msg.skills.map(skill=><details key={skill.skillId} className="ml-2"><summary>{skill.name} · v{skill.revision}</summary><p className="break-all">Package SHA-256: {skill.packageHash}<br/>Snapshot SHA-256: {skill.snapshotHash}</p><pre className="max-h-32 overflow-auto whitespace-pre-wrap">{skill.instructions}</pre>{skill.resources.map(resource=><details key={resource.path}><summary>{resource.path}</summary><pre className="max-h-24 overflow-auto whitespace-pre-wrap">{resource.content}</pre></details>)}</details>)}</details>}
                      {/* Render attached images */}
                      {msg.images && msg.images.length > 0 && (
                        <div className="flex flex-wrap gap-1 mb-1">
                          {msg.images.map((img, imgIdx) => (
                            <img
                              key={imgIdx}
                              src={img.dataUrl}
                              alt={img.name || 'Attached image'}
                              className="max-h-24 w-auto rounded"
                            />
                          ))}
                        </div>
                      )}
                      {msg.content && (
                        <p className={`text-xs leading-5 whitespace-pre-wrap break-words ${textColor}`}>
                          {msg.content}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      {msg.execution && <div className={`text-[10px] mb-1 ${mutedColor}`} title={msg.execution.endpoint}>{msg.execution.connection} · {msg.execution.model}{msg.usage?.total_tokens !== undefined ? ` · ${msg.usage.total_tokens.toLocaleString()} tokens (provider reported)` : ''}</div>}
                      <MessageContent
                        content={msg.content}
                        codeBg={codeBg}
                        textColor={textColor}
                        showActions={!isLastAssistant}
                        activeFileName={activeFileName}
                        onApplyBlock={onApplyCode}
                        onOpenInNewTab={onOpenInNewTab}
                        btnClasses={btnClasses}
                        isDark={isDark}
                      />
                      {isLastAssistant && (
                        <span className="inline-block w-1.5 h-3.5 ml-0.5 align-middle bg-blue-400 animate-pulse rounded-sm" />
                      )}
                      {!msg.content && isLastAssistant && (
                        <span className="inline-block w-1.5 h-3.5 bg-blue-400 animate-pulse rounded-sm" />
                      )}
                    </>
                  )}
                </div>
                {/* Copy button below each message */}
                {msg.content && !isLastAssistant && (
                  <div className={`mt-0.5 ${isUser ? 'text-right' : 'text-left'}`}>
                    <button
                      onClick={() => handleCopyMessage(msg.content, index)}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] ${btnClasses}`}
                      title="Copy message"
                    >
                      {copiedIndex === index ? (
                        <>
                          <Check className="w-3 h-3 text-green-400" />
                          <span className="text-green-400">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* User avatar */}
              {isUser && (
                <div className={`flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center ${isDark ? 'bg-blue-500/20' : 'bg-blue-100'}`}>
                  <User className="w-3 h-3 text-blue-400" />
                </div>
              )}
            </div>
          );
        })}

        {/* Error Banner */}
        {error && (
          <div className="flex items-center gap-2 px-3 py-2 rounded bg-red-900/20 text-red-400 text-xs">
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
            <span>{error}</span>
            {onRetry && (
              <button
                onClick={onRetry}
                className="ml-auto text-red-300 hover:text-red-200 underline flex-shrink-0"
              >
                Retry
              </button>
            )}
          </div>
        )}
      </div>

      {/* Input Area */}
      <div className={`border-t ${borderColor} ${headerBg}`}>
        {/* Context Toggle Row */}
        <div className="flex flex-wrap items-center gap-2 px-3 py-1">
          <button onClick={() => onAttachFile?.(false)} disabled={isStreaming || !activeFileName} className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] ${btnClasses}`} title="Add a snapshot of the open file to context"><FileCode className="w-3 h-3"/>Add file</button>
          <button onClick={() => onAttachFile?.(true)} disabled={isStreaming || !activeFileName} className={`px-2 py-1 rounded text-[11px] ${btnClasses}`} title="Add selected editor text to context">Add selection</button>

          {onOpenProjectContext && <button onClick={onOpenProjectContext} disabled={isStreaming} className={`px-2 py-1 rounded text-[11px] ${btnClasses}`} title="Choose a folder and review files before attaching context">{projectName ? `Folder: ${projectName}` : 'Add folder'}</button>}
          {onOpenSkills && <button onClick={onOpenSkills} disabled={isStreaming} className={`px-2 py-1 rounded text-[11px] ${btnClasses}`} title="Review and activate instruction skills">Skills{activeSkills.length ? ` (${activeSkills.length})` : ''}</button>}
          {/* Attach Image */}
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={isStreaming}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] transition-colors ${
              pastedImages.length > 0
                ? 'bg-blue-400/10 text-blue-400'
                : `${mutedColor} ${isDark ? 'hover:text-gray-300' : 'hover:text-gray-600'}`
            }`}
            title="Attach image (or paste from clipboard)"
          >
            <Image className="w-3 h-3" />
            <span>{pastedImages.length > 0 ? `${pastedImages.length} image${pastedImages.length > 1 ? 's' : ''}` : 'Add image'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleImageSelect}
          />
        </div>

        {activeSkills.length > 0 && <div className="px-3 py-1 space-y-1" aria-label="Active instruction skills">{activeSkills.map(skill=><details key={skill.skillId} className={`rounded border ${borderColor} p-1 text-[11px]`}><summary className="cursor-pointer text-indigo-400">{skill.name} · v{skill.revision} · {skill.resources.length} resources{skillLibraryEntries.find(item=>item.id===skill.skillId)?.packageHash !== skill.packageHash ? ' · Review update' : ''}</summary><div className="break-all px-1 space-y-1"><p>Package SHA-256: {skill.packageHash}<br/>Snapshot SHA-256: {skill.snapshotHash}</p><pre className="max-h-32 overflow-auto whitespace-pre-wrap">{skill.instructions}</pre>{skill.resources.map(resource=><details key={resource.path}><summary>{resource.path}</summary><pre className="max-h-24 overflow-auto whitespace-pre-wrap">{resource.content}</pre></details>)}<button disabled={isStreaming} onClick={()=>onDeactivateSkill?.(skill.skillId)} className="text-red-400">Deactivate {skill.name}</button></div></details>)}<p className={`text-[10px] ${mutedColor}`}>{(skillCharacters(activeSkills)+attachments.reduce((sum,item)=>sum+item.content.length,0)).toLocaleString()} / {contextBudget.toLocaleString()} context characters. Pinned for this conversation only. No scripts or tools run. Review updates in Skills.</p></div>}
        {attachments.length > 0 && <div className="px-3 py-1 flex flex-wrap gap-1" aria-label="Attached context">
          {attachments.map(item => <div key={item.id} className={`rounded border ${borderColor} text-[11px] max-w-full`}>
            <div className="flex items-center"><button className="truncate px-2 py-1 text-indigo-400" title={`Preview ${item.title}`} onClick={() => setPreviewId(previewId === item.id ? null : item.id)}>{item.title} · {item.kind} · {item.content.length.toLocaleString()} chars</button><button title={`Remove context ${item.title}`} disabled={isStreaming} onClick={() => onRemoveAttachment?.(item.id)} className="p-1"><X className="w-3 h-3"/></button></div>
            {previewId === item.id && <div className="px-2 pb-2">{item.projectId && <p className="text-[10px] break-all">{item.projectName}/{item.path} · lines {item.startLine}–{item.endLine}<br/>SHA-256: {item.sha256}<br/>Captured: {item.capturedAt}</p>}<pre className="max-h-36 overflow-auto whitespace-pre-wrap break-all">{item.content}</pre></div>}
          </div>)}
          <p className={`w-full text-[10px] ${mutedColor}`}>{attachments.reduce((sum,item)=>sum+item.content.length,0).toLocaleString()} / {contextBudget.toLocaleString()} context characters. Frozen snapshots; no automatic refresh or truncation. Message/history also use the connection budget. Remove and re-add to review changes.</p>
        </div>}
        {/* Image Previews */}
        {pastedImages.length > 0 && (
          <div className="flex items-center gap-2 px-3 py-1 overflow-x-auto">
            {pastedImages.map((img, idx) => (
              <div key={idx} className="relative flex-shrink-0 group">
                <img
                  src={img.dataUrl}
                  alt={img.name}
                  className="h-12 w-auto rounded border"
                  style={{ borderColor: isDark ? '#4b5563' : '#d1d5db' }}
                />
                <button
                  onClick={() => removeImage(idx)}
                  className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center text-[10px] opacity-0 group-hover:opacity-100 transition-opacity"
                  title="Remove image"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Input Row */}
        <div className="flex items-end gap-2 px-3 pb-2">
          <textarea
            aria-label="Message AI Assistant"
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            disabled={isStreaming}
            placeholder={isStreaming ? 'Waiting for response...' : currentProvider === 'chrome-nano' ? 'Ask a short question or request a grammar correction…' : 'Ask something... (Enter to send, Shift+Enter for newline, paste images)'}
            rows={3}
            className={`flex-1 resize-none rounded px-3 py-1.5 text-xs ${textColor} ${inputBg} border ${inputBorder} focus:outline-none focus:ring-1 focus:ring-blue-500 ${isDark ? 'placeholder:text-gray-400' : 'placeholder:text-gray-500'}`}
            style={{ maxHeight: '180px', minHeight: '60px' }}
            onInput={(e) => {
              // Auto-resize textarea
              e.target.style.height = 'auto';
              e.target.style.height = Math.min(e.target.scrollHeight, 180) + 'px';
            }}
          />

          {/* Send / Stop Button */}
          {isStreaming ? (
            <button
              onClick={onAbort}
              className="flex-shrink-0 p-1.5 rounded bg-red-600 text-white hover:bg-red-500"
              title="Stop generating"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={!historyReady || (!input.trim() && pastedImages.length === 0)}
              className={`flex-shrink-0 p-1.5 rounded ${
                input.trim() || pastedImages.length > 0
                  ? 'bg-blue-600 text-white hover:bg-blue-500'
                  : `${isDark ? 'bg-gray-700 text-gray-500' : 'bg-gray-200 text-gray-400'}`
              }`}
              title="Send message"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

    </div>
  );
}
