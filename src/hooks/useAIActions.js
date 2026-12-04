/**
 * useAIActions Hook
 *
 * Encapsulates all AI action state and logic for Phase 3 UI integration.
 * Bridges the existing aiSettings format to the new provider architecture.
 * Supports progressive streaming for actions with streaming variants.
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import {
  providerManager,
  actionManager,
  ActionContext,
  ACTION_IDS,
  explainAction,
  refactorAction,
  convertAction,
  inferSchemaAction,
  summarizeLogsAction,
  generateTestAction,
  explainActionStream,
  refactorActionStream,
  summarizeLogsActionStream,
  generateTestActionStream,
  isLocalProvider,
} from '../services/ai/index.js';

/** Session-level flag so privacy toast only fires once per page load */
let _actionsPrivacyToastShown = false;

/**
 * Register all action handlers with the action manager
 */
function registerActions() {
  actionManager.registerAction(ACTION_IDS.EXPLAIN, explainAction);
  actionManager.registerAction(ACTION_IDS.REFACTOR, refactorAction);
  actionManager.registerAction(ACTION_IDS.CONVERT, convertAction);
  actionManager.registerAction(ACTION_IDS.INFER_SCHEMA, inferSchemaAction);
  actionManager.registerAction(ACTION_IDS.SUMMARIZE_LOGS, summarizeLogsAction);
  actionManager.registerAction(ACTION_IDS.GENERATE_TESTS, generateTestAction);
}

/**
 * Streaming action variants keyed by action ID
 */
const STREAM_ACTIONS = {
  [ACTION_IDS.EXPLAIN]: explainActionStream,
  [ACTION_IDS.REFACTOR]: refactorActionStream,
  [ACTION_IDS.SUMMARIZE_LOGS]: summarizeLogsActionStream,
  [ACTION_IDS.GENERATE_TESTS]: generateTestActionStream,
};

/**
 * Map old aiSettings format to new provider config
 * @param {Object} aiSettings - Existing settings from Tidy Code
 * @returns {Object} Config for providerManager.initialize()
 */
function buildProviderConfig(aiSettings) {
  const providers = {};

  if (aiSettings.groqApiKey) {
    providers.groq = {
      apiKey: aiSettings.groqApiKey,
      defaultModel: aiSettings.groqModel,
    };
  }
  if (aiSettings.openaiApiKey) {
    providers.openai = {
      apiKey: aiSettings.openaiApiKey,
      defaultModel: aiSettings.openaiModel,
    };
  }
  if (aiSettings.claudeApiKey) {
    providers.claude = {
      apiKey: aiSettings.claudeApiKey,
      defaultModel: aiSettings.claudeModel,
    };
  }
  if (aiSettings.geminiApiKey) {
    providers.gemini = {
      apiKey: aiSettings.geminiApiKey,
      defaultModel: aiSettings.geminiModel,
    };
  }
  if (aiSettings.mistralApiKey) {
    providers.mistral = {
      apiKey: aiSettings.mistralApiKey,
      defaultModel: aiSettings.mistralModel,
    };
  }
  if (aiSettings.cerebrasApiKey) {
    providers.cerebras = {
      apiKey: aiSettings.cerebrasApiKey,
      defaultModel: aiSettings.cerebrasModel,
    };
  }
  if (aiSettings.sambanovaApiKey) {
    providers.sambanova = {
      apiKey: aiSettings.sambanovaApiKey,
      defaultModel: aiSettings.sambanovaModel,
    };
  }

  // Ollama doesn't require an API key — always register if selected
  if (aiSettings.provider === 'ollama') {
    providers.ollama = {
      defaultModel: aiSettings.ollamaModel,
    };
  }

  if (aiSettings.provider === 'chrome-nano') providers['chrome-nano'] = { defaultModel: 'gemini-nano' };

  // Map old provider name to new provider ID
  const providerMap = {
    'chrome-nano': 'chrome-nano',
    groq: 'groq',
    openai: 'openai',
    claude: 'claude',
    gemini: 'gemini',
    mistral: 'mistral',
    cerebras: 'cerebras',
    sambanova: 'sambanova',
    ollama: 'ollama',
  };

  return {
    providers,
    activeProvider: providerMap[aiSettings.provider] || null,
    activeModel: providers[providerMap[aiSettings.provider]]?.defaultModel,
  };
}

/**
 * Custom hook for AI actions integration
 * @param {Object} params
 * @param {Object} params.aiSettings - Current AI settings from Tidy Code state
 * @param {Array} params.tabs - All editor tabs
 * @param {number|string} params.activeTabId - Currently active tab ID
 * @param {Function} params.setTabs - Tab state setter
 * @param {Function} params.setActiveTabId - Active tab ID setter
 * @param {Object} params.nextIdRef - Ref for next tab ID
 * @param {Function} [params.showTransientMessage] - Toast notification function
 */
export function useAIActions({
  execution,
  aiSettings,
  tabs,
  activeTabId,
  setTabs,
  setActiveTabId,
  nextIdRef,
  showTransientMessage,
}) {
  useEffect(() => { registerActions(); }, []);
  const activeTab = tabs?.find(t => t.id === activeTabId) || null;
  // Provider initialization state
  const [providerInitialized, setProviderInitialized] = useState(false);

  // AI actions menu state
  const [actionsMenuPos, setActionsMenuPos] = useState(null);
  const [selectedText, setSelectedText] = useState('');
  const [selectionRange, setSelectionRange] = useState(null); // { from, to }

  // Action execution state
  const [actionResult, setActionResult] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [lastAction, setLastAction] = useState(null);
  const lastRequestRef = useRef(null);
  const cloudRetryBusyRef = useRef(false);

  // Streaming state
  const actionAbortRef = useRef(null);
  const streamingTextRef = useRef('');
  const streamThrottleRef = useRef(null);
  useEffect(() => () => { actionAbortRef.current?.abort(); clearTimeout(streamThrottleRef.current); }, []);

  // Results panel state
  const [showResultsPanel, setShowResultsPanel] = useState(false);
  const [resultsPanelHeight, setResultsPanelHeight] = useState(250);

  // Suggestion state (for refactor/convert)
  const [suggestion, setSuggestion] = useState(null);
  const [showDiff, setShowDiff] = useState(false);

  /**
   * Initialize provider manager from aiSettings
   */
  useEffect(() => {
    let cancelled = false;
    setProviderInitialized(false);
    const initProvider = async () => {

      if (!aiSettings || !aiSettings.provider) return;

      try {
        const config = buildProviderConfig(aiSettings);

        // Only initialize if we have an active provider with credentials
        if (config.activeProvider && Object.keys(config.providers).length > 0) {
          await providerManager.initialize(config);
          if (cancelled) return;
          providerManager.setPrivacyConfig({
            maxContextChars: aiSettings.maxContextChars || 0,
          });
          registerActions();
          if (!cancelled) setProviderInitialized(true);
        }
      } catch (error) {
        console.error('Failed to initialize AI provider:', error);
        if (!cancelled) setProviderInitialized(false);
      }
    };

    initProvider();
    return () => { cancelled = true; };
  }, [
    aiSettings?.provider,
    aiSettings?.groqModel,
    aiSettings?.openaiModel,
    aiSettings?.claudeModel,
    aiSettings?.geminiModel,
    aiSettings?.mistralModel,
    aiSettings?.cerebrasModel,
    aiSettings?.sambanovaModel,
    aiSettings?.groqApiKey,
    aiSettings?.openaiApiKey,
    aiSettings?.claudeApiKey,
    aiSettings?.geminiApiKey,
    aiSettings?.mistralApiKey,
    aiSettings?.cerebrasApiKey,
    aiSettings?.sambanovaApiKey,
    aiSettings?.ollamaModel,
  ]);

  /**
   * Execute an AI action with streaming when available
   */
  const executeAction = useCallback(
    async (actionId, options = {}, selectionOverride) => {
      if (!execution?.isCustom && !providerInitialized) {
        if (showTransientMessage) {
          showTransientMessage('AI provider not configured. Open AI Settings first.', 'error');
        }
        return null;
      }

      // One-time privacy notice for cloud providers
      if (!execution?.isCustom && !_actionsPrivacyToastShown && aiSettings?.provider && !isLocalProvider(aiSettings.provider)) {
        _actionsPrivacyToastShown = true;
        showTransientMessage?.(`Content will be sent to ${aiSettings.provider} for processing. Sensitive data (API keys, tokens, passwords) will be detected and blocked automatically.`, 'warn');
      }

      if (actionLoading || actionAbortRef.current) return null;
      const selection = selectionOverride !== undefined ? selectionOverride : selectedText;

      const { providerManager: previousDispatcher, ...requestOptions } = options;
      options = requestOptions;
      if (execution?.isCustom) {
        try { options = { ...requestOptions, providerManager: execution.capture() }; }
        catch (error) { setActionError(error.message); setShowResultsPanel(true); return null; }
      }

      setActionLoading(true);
      setActionError(null);
      setActionResult(null);
      setShowResultsPanel(true);
      setLastAction({ actionId, options: requestOptions });

      const context = new ActionContext({
        content: activeTab?.content || '',
        selection: selection || '',
        language: activeTab?.language || '',
        fileName: activeTab?.title || '',
      });

      lastRequestRef.current = { actionId, context, options, selection };

      // Try streaming variant first
      const streamFn = STREAM_ACTIONS[actionId];
      if (streamFn) {
        return executeWithStreaming(streamFn, actionId, context, options, selection);
      }

      // Nonstreaming actions use the same request-scoped cancellation.
      const controller = new AbortController(); actionAbortRef.current = controller;
      options = { ...options, signal: controller.signal };
      try {
        const result = await actionManager.execute(actionId, context, options);
        if (controller.signal.aborted) return null;
        result.metadata = { ...result.metadata, ...options.providerManager?.metadata };
        setActionResult(result);

        if (!result.success) {
          setActionError(result.error);
        }

        return result;
      } catch (err) {
        if (err.message?.startsWith('PRIVACY_WARNING:')) {
          try {
            const findings = JSON.parse(err.message.slice('PRIVACY_WARNING:'.length));
            const types = [...new Set(findings.map(f => f.type))].join(', ');
            setActionError(`Sensitive data detected (${types}). Review your content before sending to AI.`);
          } catch {
            setActionError('Sensitive data detected in your content. Review before sending.');
          }
        } else {
          setActionError(err.message);
        }
        return null;
      } finally {
        if (actionAbortRef.current === controller) actionAbortRef.current = null;
        setActionLoading(false);
      }
    },
    [actionLoading, providerInitialized, activeTab, selectedText, selectionRange, showTransientMessage, aiSettings, execution]
  );

  /**
   * Execute an action with progressive streaming
   */
  const executeWithStreaming = useCallback(
    async (streamFn, actionId, context, options, selection) => {
      streamingTextRef.current = '';
      let metadata = { ...options.providerManager?.metadata };
      const controller = new AbortController();
      actionAbortRef.current = controller;
      const streamOptions = { ...options, signal: controller.signal, onMetadata: value => { metadata = value; } };

      const onChunk = (text, isDone) => {
        if (isDone || controller.signal.aborted) return;
        streamingTextRef.current += text;

        // Throttle UI updates to ~60ms to avoid excessive re-renders
        if (!streamThrottleRef.current) {
          streamThrottleRef.current = setTimeout(() => {
            streamThrottleRef.current = null;
            setActionResult({
              actionId,
              text: streamingTextRef.current,
              success: true,
              streaming: true,
              metadata,
            });
          }, 60);
        }
      };

      try {
        const result = await streamFn(context, onChunk, streamOptions);
        if (controller.signal.aborted) return null;

        // Clear any pending throttle and set final result
        if (streamThrottleRef.current) {
          clearTimeout(streamThrottleRef.current);
          streamThrottleRef.current = null;
        }

        result.metadata = { ...result.metadata, ...metadata };
        setActionResult(result);

        if (!result.success) {
          setActionError(result.error);
        }

        // For refactor, populate suggestion for inline panel
        if (actionId === ACTION_IDS.REFACTOR && result.success) {
          setSuggestion({
            actionId,
            tabId: activeTab?.id,
            sourceContent: activeTab?.content,
            originalCode: selection || activeTab?.content || '',
            suggestedCode: result.text,
            language: context.language,
            metadata: result.metadata,
            selectionRange: options.selectionRange ?? selectionRange,
          });
        }

        return result;
      } catch (err) {
        if (streamThrottleRef.current) {
          clearTimeout(streamThrottleRef.current);
          streamThrottleRef.current = null;
        }
        if (err.message?.startsWith('PRIVACY_WARNING:')) {
          try {
            const findings = JSON.parse(err.message.slice('PRIVACY_WARNING:'.length));
            const types = [...new Set(findings.map(f => f.type))].join(', ');
            setActionError(`Sensitive data detected (${types}). Review your content before sending to AI.`);
          } catch {
            setActionError('Sensitive data detected in your content. Review before sending.');
          }
        } else {
          setActionError(err.message);
        }
        return null;
      } finally {
        if (streamThrottleRef.current) { clearTimeout(streamThrottleRef.current); streamThrottleRef.current = null; }
        setActionLoading(false);
        streamingTextRef.current = '';
        actionAbortRef.current = null;
      }
    },
    [activeTab, selectionRange]
  );

  const cloudRetryProviders = !execution?.isCustom && aiSettings?.provider === 'chrome-nano' && actionError && lastRequestRef.current
    ? providerManager.getAvailableProviders().filter(provider => provider.isReady && !isLocalProvider(provider.id) && provider.capabilities.includes(lastRequestRef.current.actionId))
    : [];

  const retryWithCloud = useCallback(async providerId => {
    const request = lastRequestRef.current;
    if (!request || actionLoading || cloudRetryBusyRef.current) return;
    cloudRetryBusyRef.current = true;
    const controller = new AbortController();
    actionAbortRef.current = controller;
    setActionLoading(true);
    setActionError(null);
    setActionResult(null);
    try {
      const dispatcher = providerManager.createCloudRetry(providerId, request.actionId);
      const handlers = {
        [ACTION_IDS.EXPLAIN]: explainAction,
        [ACTION_IDS.REFACTOR]: refactorAction,
        [ACTION_IDS.CONVERT]: convertAction,
        [ACTION_IDS.INFER_SCHEMA]: inferSchemaAction,
        [ACTION_IDS.SUMMARIZE_LOGS]: summarizeLogsAction,
        [ACTION_IDS.GENERATE_TESTS]: generateTestAction,
      };
      const handler = handlers[request.actionId];
      if (!handler) throw new Error('Cloud retry is unavailable for this action.');
      // Use the original request snapshot, even if the editor has since changed.
      const result = await handler(request.context, { ...request.options, providerManager: dispatcher, signal: controller.signal });
      result.metadata = { ...result.metadata, providerName: providerManager.getProvider(providerId)?.name, cloudRetry: true };
      if (!controller.signal.aborted) {
        setActionResult(result);
        if (!result.success) setActionError(result.error);
      }
    } catch (error) {
      if (!controller.signal.aborted) setActionError(error.message);
    } finally {
      cloudRetryBusyRef.current = false;
      actionAbortRef.current = null;
      setActionLoading(false);
    }
  }, [actionLoading]);

  /**
   * Regenerate the last action
   */
  const regenerate = useCallback(async () => {
    if (!lastAction) return;
    return executeAction(lastAction.actionId, lastAction.options);
  }, [lastAction, executeAction]);

  /**
   * Accept AI suggestion and apply to editor
   */
  const acceptSuggestion = useCallback(
    (content) => {
      if (!activeTab) return;
      if (suggestion && (suggestion.tabId !== activeTab.id || suggestion.sourceContent !== activeTab.content)) { showTransientMessage?.('The target file changed. Review or regenerate the suggestion before applying.', 'warn'); return; }

      // Strip markdown code fences if present (safety net)
      let cleanContent = content;
      if (cleanContent.includes('```')) {
        const match = cleanContent.match(/```(?:\w+)?\n?([\s\S]*?)```/);
        if (match) {
          cleanContent = match[1].trim();
        }
      }

      setTabs((prevTabs) =>
        prevTabs.map((t) => {
          if (t.id !== activeTab.id) return t;

          let newContent = cleanContent;

          // If we have a selection range, splice the new content into the
          // original file at the selection position instead of replacing everything
          const range = suggestion?.selectionRange;
          if (range && range.from != null && range.to != null && t.content) {
            newContent =
              t.content.slice(0, range.from) +
              cleanContent +
              t.content.slice(range.to);
          }

          return { ...t, content: newContent, isModified: true };
        })
      );

      setSuggestion(null);
      setShowResultsPanel(false);
      setActionResult(null);

      if (showTransientMessage) {
        showTransientMessage('AI suggestion applied', 'success');
      }
    },
    [activeTab, setTabs, showTransientMessage, suggestion]
  );

  /**
   * Open AI result in a new tab
   */
  const openInNewTab = useCallback(
    (content, title) => {
      if (!nextIdRef?.current) return;

      const newTabId = nextIdRef.current;
      nextIdRef.current += 1;

      const newTab = {
        id: newTabId,
        title: title || 'AI Result',
        content: content,
        isModified: true,
        filePath: null,
      };

      setTabs((currentTabs) => [...currentTabs, newTab]);
      setActiveTabId(newTabId);
    },
    [setTabs, setActiveTabId, nextIdRef]
  );

  /**
   * Close results panel and clear state
   */
  const closeResults = useCallback(() => {
    actionAbortRef.current?.abort();
    setShowResultsPanel(false);
    setActionResult(null);
    setActionError(null);
    setSuggestion(null);
    setShowDiff(false);
  }, []);

  /**
   * Open AI actions menu at a position
   */
  const openActionsMenu = useCallback((position, selection, range) => {
    setSelectedText(selection || '');
    setSelectionRange(range || null);
    setActionsMenuPos(position);
  }, []);

  /**
   * Close AI actions menu
   */
  const closeActionsMenu = useCallback(() => {
    setActionsMenuPos(null);
  }, []);

  return {
    // Provider state
    providerInitialized,

    // Actions menu
    actionsMenuPos,
    selectedText,
    openActionsMenu,
    closeActionsMenu,

    // Action execution
    executeAction,
    regenerate,
    retryWithCloud,
    cloudRetryProviders,
    actionResult,
    actionLoading,
    actionError,
    lastAction,

    // Results panel
    showResultsPanel,
    setShowResultsPanel,
    resultsPanelHeight,
    setResultsPanelHeight,

    // Suggestion
    suggestion,
    setSuggestion,
    showDiff,
    setShowDiff,

    // Actions
    acceptSuggestion,
    openInNewTab,
    closeResults,
    abortAction: () => { actionAbortRef.current?.abort(); setActionError('Generation cancelled. The provider may already have processed it.'); },
  };
}

export default useAIActions;
