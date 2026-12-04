import SecretVisibilityButton from "./SecretVisibilityButton";
import { chromeNanoProvider } from '../services/ai/providers/ChromeBuiltInProvider.js';
import { repairPreference } from '../services/ai/documentRepair.js';
import PrivateAIStatus from './PrivateAIStatus.jsx';
import React, { useState, useEffect, useSyncExternalStore } from 'react';
import { X, Sparkles, Cloud, Check, AlertCircle, Monitor, ExternalLink, CheckCircle, XCircle, Shield } from 'lucide-react';
import { AI_PROVIDERS, GROQ_MODELS, OPENAI_MODELS, CLAUDE_MODELS, GEMINI_MODELS, MISTRAL_MODELS, CEREBRAS_MODELS, SAMBANOVA_MODELS, DEFAULT_MODELS } from '../services/AIService';
import { LSP_SERVERS } from '../services/LSPService';
import { fetchProviderModels, mergeModelLists, MODEL_SETTING_KEYS } from '../services/ai/modelCatalog';
import { API_KEY_STORAGE } from '../utils/secureStorage';

// Default Ollama models (will be replaced if desktop version is available)
const DEFAULT_OLLAMA_MODELS = {
  'qwen2.5-coder:1.5b': {
    id: 'qwen2.5-coder:1.5b',
    name: 'Qwen2.5 Coder 1.5B (Recommended)',
    size: '1 GB',
    speed: 'Very Fast'
  },
  'qwen2.5-coder:3b': {
    id: 'qwen2.5-coder:3b',
    name: 'Qwen2.5 Coder 3B',
    size: '2 GB',
    speed: 'Fast'
  }
};

const BUILT_IN_MODELS = {
  groq: GROQ_MODELS,
  openai: OPENAI_MODELS,
  claude: CLAUDE_MODELS,
  gemini: GEMINI_MODELS,
  mistral: MISTRAL_MODELS,
  cerebras: CEREBRAS_MODELS,
  sambanova: SAMBANOVA_MODELS,
};

const DEFAULT_LSP_CONFIG = Object.keys(LSP_SERVERS).reduce((acc, lang) => {
  acc[lang] = { mode: 'bundled', customCommand: '' };
  return acc;
}, {});

const AISettingsModal = ({ onOpenConnections, settings, onSave, onClose, theme, isDesktop, desktopAIService, onTriggerSetupWizard }) => {
  const nanoStatus = useSyncExternalStore(chromeNanoProvider.status.subscribe, chromeNanoProvider.status.getSnapshot);
  const nanoUnavailable = ['checking', 'unsupported'].includes(nanoStatus.state);
  const [localSettings, setLocalSettings] = useState({
    enableLSP: settings.enableLSP ?? false,
    lspConfig: { ...DEFAULT_LSP_CONFIG, ...(settings?.lspConfig || {}) },
    ...settings,
    provider: settings.provider === 'none' ? AI_PROVIDERS.TINYLLM : settings.provider,
    repairFallback: repairPreference(settings),
  });
  const [showGroqApiKey, setShowGroqApiKey] = useState(false);
  const [showOpenAIApiKey, setShowOpenAIApiKey] = useState(false);
  const [showClaudeApiKey, setShowClaudeApiKey] = useState(false);
  const [showGeminiApiKey, setShowGeminiApiKey] = useState(false);
  const [showMistralApiKey, setShowMistralApiKey] = useState(false);
  const [showCerebrasApiKey, setShowCerebrasApiKey] = useState(false);
  const [showSambanovaApiKey, setShowSambanovaApiKey] = useState(false);
  const [ollamaModels, setOllamaModels] = useState(DEFAULT_OLLAMA_MODELS);
  const [checkingModel, setCheckingModel] = useState(false);

  // API key validation states
  const [groqApiKeyStatus, setGroqApiKeyStatus] = useState(null); // null, 'valid', 'invalid'
  const [openaiApiKeyStatus, setOpenaiApiKeyStatus] = useState(null);
  const [claudeApiKeyStatus, setClaudeApiKeyStatus] = useState(null);
  const [validatingApiKey, setValidatingApiKey] = useState(false);

  // Models the selected provider currently serves for the entered key
  const [liveModels, setLiveModels] = useState({});
  const selectedProvider = localSettings.provider;
  const selectedApiKey = localSettings[`${selectedProvider}ApiKey`];

  useEffect(() => {
    if (!BUILT_IN_MODELS[selectedProvider] || !selectedApiKey) return;

    let cancelled = false;
    // Wait for the user to finish typing or pasting the key
    const timeoutId = setTimeout(async () => {
      const models = await fetchProviderModels(selectedProvider, selectedApiKey);
      if (!cancelled) {
        setLiveModels(prev => ({ ...prev, [selectedProvider]: models }));
      }
    }, 600);

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [selectedProvider, selectedApiKey]);

  // Built-in models first, then any others the provider lists for this key
  const renderModelOptions = (provider) => {
    const builtIn = Object.values(BUILT_IN_MODELS[provider]);
    const selected = localSettings[MODEL_SETTING_KEYS[provider]];
    return mergeModelLists(builtIn, liveModels[provider] || [], selected).map(model => (
      <option key={model.id} value={model.id}>
        {model.description ? `${model.name} - ${model.description}` : model.name}
      </option>
    ));
  };

  // Sync incoming settings so toggling between web/desktop keeps defaults
  useEffect(() => {
    setLocalSettings(prev => ({
      ...prev,
      ...settings,
      enableLSP: settings.enableLSP ?? prev.enableLSP ?? false,
      lspConfig: { ...DEFAULT_LSP_CONFIG, ...(settings?.lspConfig || {}) }
    }));
  }, [settings]);

  // Load Ollama models only if desktop
  useEffect(() => {
    if (isDesktop) {
      // Use dynamic import with full path to avoid build-time resolution
      import(/* @vite-ignore */ '../services/AIService.desktop.js').then(module => {
        setOllamaModels(module.OLLAMA_MODELS);
      }).catch(err => {
        console.warn('Failed to load Ollama models:', err);
      });
    }
  }, [isDesktop]);

  // Check if selected Ollama model is available
  const handleOllamaModelChange = async (newModelId) => {
    console.log('[AISettingsModal] Model changed to:', newModelId);
    setLocalSettings({ ...localSettings, ollamaModel: newModelId });

    // Check if model is available
    if (isDesktop && desktopAIService) {
      console.log('[AISettingsModal] Checking model availability...');
      setCheckingModel(true);
      try {
        const isAvailable = await desktopAIService.isModelAvailable(newModelId);
        console.log('[AISettingsModal] Model available:', isAvailable);

        if (!isAvailable && onTriggerSetupWizard) {
          // Model not available - trigger setup wizard
          console.log('[AISettingsModal] Triggering setup wizard for:', newModelId);
          onClose();
          onTriggerSetupWizard(newModelId);
        } else if (!isAvailable) {
          console.warn('[AISettingsModal] Model not available but no setup wizard callback');
        }
      } catch (error) {
        console.error('Failed to check model availability:', error);
      } finally {
        setCheckingModel(false);
      }
    } else {
      console.log('[AISettingsModal] Not desktop or no AI service');
    }
  };

  // API key validation - basic format checks
  const validateApiKeyFormat = (key, provider) => {
    if (!key || key.trim() === '') return null;

    switch (provider) {
      case 'groq':
        // Groq keys start with 'gsk_'
        return key.startsWith('gsk_') && key.length > 20 ? 'valid' : 'invalid';
      case 'openai':
        // OpenAI keys start with 'sk-'
        return key.startsWith('sk-') && key.length > 20 ? 'valid' : 'invalid';
      case 'claude':
        // Claude keys start with 'sk-ant-'
        return key.startsWith('sk-ant-') && key.length > 20 ? 'valid' : 'invalid';
      default:
        return null;
    }
  };

  // Handle API key changes with validation
  const handleGroqApiKeyChange = (value) => {
    setLocalSettings({ ...localSettings, groqApiKey: value });
    setGroqApiKeyStatus(validateApiKeyFormat(value, 'groq'));
  };

  const handleOpenAIApiKeyChange = (value) => {
    setLocalSettings({ ...localSettings, openaiApiKey: value });
    setOpenaiApiKeyStatus(validateApiKeyFormat(value, 'openai'));
  };

  const handleClaudeApiKeyChange = (value) => {
    setLocalSettings({ ...localSettings, claudeApiKey: value });
    setClaudeApiKeyStatus(validateApiKeyFormat(value, 'claude'));
  };

  // Open API key page in browser
  const openApiKeyPage = async (provider) => {
    const urls = {
      groq: 'https://console.groq.com/keys',
      openai: 'https://platform.openai.com/api-keys',
      claude: 'https://console.anthropic.com/settings/keys',
      gemini: 'https://aistudio.google.com/apikey',
      mistral: 'https://console.mistral.ai/api-keys/',
      cerebras: 'https://cloud.cerebras.ai/',
      sambanova: 'https://cloud.sambanova.ai/apis',
    };

    const url = urls[provider];
    if (!url) return;

    if (isDesktop || window?.__TAURI__) {
      const shellOpen = window?.__TAURI__?.shell?.open;
      if (typeof shellOpen === 'function') {
        try {
          console.info('[AISettingsModal] Opening via tauri.shell.open');
          await shellOpen(url);
          return;
        } catch (error) {
          console.warn('[AISettingsModal] Failed via tauri.shell.open', error);
        }
      }

      const tauriCoreInvoke = window?.__TAURI__?.core?.invoke;
      if (typeof tauriCoreInvoke === 'function') {
        try {
          console.info('[AISettingsModal] Opening via tauri.core.invoke plugin:shell|open');
          await tauriCoreInvoke('plugin:shell|open', { path: url });
          return;
        } catch (error) {
          console.warn('[AISettingsModal] Failed via tauri.core.invoke', error);
        }
      }

      const tauriInvokeV1 = window?.__TAURI__?.invoke;
      if (typeof tauriInvokeV1 === 'function') {
        try {
          console.info('[AISettingsModal] Opening via tauri.invoke plugin:shell|open');
          await tauriInvokeV1('plugin:shell|open', { path: url });
          return;
        } catch (error) {
          console.warn('[AISettingsModal] Failed via tauri.invoke v1', error);
        }
      }

      const tauriInvokeLegacy = window?.__TAURI_INVOKE__;
      if (typeof tauriInvokeLegacy === 'function') {
        try {
          console.info('[AISettingsModal] Opening via __TAURI_INVOKE__ plugin:shell|open');
          await tauriInvokeLegacy('plugin:shell|open', { path: url });
          return;
        } catch (error) {
          console.warn('[AISettingsModal] Failed via __TAURI_INVOKE__', error);
        }
      }

      // Additional fallback for older shell command name
      const tauriShellInvoke = window?.__TAURI__?.core?.invoke;
      if (typeof tauriShellInvoke === 'function') {
        try {
          console.info('[AISettingsModal] Opening via tauri.core.invoke shell:open');
          await tauriShellInvoke('shell:open', { path: url });
          return;
        } catch (error) {
          console.warn('[AISettingsModal] Failed via tauri.core.invoke shell:open', error);
        }
      }
    }

    console.info('[AISettingsModal] Falling back to window.open for API key link');
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (opened) return;

    // Try anchor click fallback (helps bypass some blockers)
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noreferrer noopener';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);

    // If still blocked, copy to clipboard and show alert
    // NEVER use window.location.href as it replaces the entire app!
    try {
      navigator.clipboard.writeText(url);
      alert(`Unable to open browser automatically.\n\nThe API key URL has been copied to your clipboard:\n\n${url}\n\nPlease paste it in your browser.`);
    } catch (err) {
      // If clipboard fails, just show the URL
      alert(`Unable to open browser automatically.\n\nPlease manually open this URL in your browser:\n\n${url}`);
      console.warn('[AISettingsModal] Failed to copy to clipboard; URL:', url);
    }
  };

  const updateLspConfig = (language, changes) => {
    const nextConfig = {
      ...(localSettings.lspConfig || {}),
      [language]: {
        mode: localSettings.lspConfig?.[language]?.mode || 'bundled',
        customCommand: localSettings.lspConfig?.[language]?.customCommand || '',
        ...changes
      }
    };
    setLocalSettings({ ...localSettings, lspConfig: nextConfig });
  };

  const renderLspConfigRow = (language) => {
    const config = localSettings.lspConfig?.[language] || { mode: 'bundled', customCommand: '' };
    const mode = config.mode || 'bundled';
    const server = LSP_SERVERS[language];

    return (
      <div key={language} className={`p-3 rounded-lg ${theme === 'dark' ? 'bg-gray-800/50 border border-gray-700' : 'bg-gray-50 border border-gray-200'}`}>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className={`text-sm font-semibold ${theme === 'dark' ? 'text-gray-100' : 'text-gray-900'}`}>
                {server?.name || language} ({language})
              </p>
              <p className={`text-xs ${theme === 'dark' ? 'text-gray-400' : 'text-gray-600'}`}>
                Server: {server?.serverName}
              </p>
            </div>
            <select
              value={mode}
              onChange={(e) => updateLspConfig(language, { mode: e.target.value })}
              className={`text-sm px-2 py-1 rounded border ${theme === 'dark' ? 'bg-gray-900 border-gray-700 text-gray-100' : 'bg-white border-gray-300 text-gray-900'}`}
            >
              <option value="bundled">Use bundled</option>
              <option value="system">Use system PATH</option>
              <option value="custom">Custom command/path</option>
            </select>
          </div>

          {mode === 'custom' && (
            <div className="flex flex-col gap-1">
              <label className={`text-xs ${theme === 'dark' ? 'text-gray-400' : 'text-gray-600'}`}>
                Custom command or absolute path
              </label>
              <input
                type="text"
                value={config.customCommand || ''}
                onChange={(e) => updateLspConfig(language, { customCommand: e.target.value })}
                placeholder={server?.bundledPath || server?.serverName}
                className={`w-full text-sm px-2 py-1 rounded border ${theme === 'dark' ? 'bg-gray-900 border-gray-700 text-gray-100' : 'bg-white border-gray-300 text-gray-900'}`}
              />
            </div>
          )}
        </div>
      </div>
    );
  };

  const handleSave = () => {
    onSave(localSettings);
    onClose();
  };

  // API key and model fields for the selected provider, shown directly under
  // its card so they're visible without scrolling past the provider list
  const renderSelectedProviderSettings = () => (
    <div className={`mt-2 ml-3 pl-4 py-3 border-l-2 ${
      theme === 'dark' ? 'border-purple-500/50' : 'border-purple-300'
    }`}>
      {/* Groq Settings */}
      {localSettings.provider === AI_PROVIDERS.GROQ && (
        <div className="space-y-4">
          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              Groq API Key
            </label>

            {/* Get API Key Button */}
            <button
              type="button"
              onClick={() => openApiKeyPage('groq')}
              className={`w-full mb-3 flex items-center justify-center gap-2 px-4 py-2.5 rounded border-2 border-dashed transition-colors ${
                theme === 'dark'
                  ? 'border-purple-500/50 bg-purple-900/20 hover:bg-purple-900/30 text-purple-300'
                  : 'border-purple-400/50 bg-purple-50 hover:bg-purple-100 text-purple-700'
              }`}
            >
              <ExternalLink className="w-4 h-4" />
              <span className="font-medium">Get API Key from Groq</span>
            </button>

            <div className="relative">
              <input
                type={showGroqApiKey ? 'text' : 'password'}
                value={localSettings.groqApiKey || ''}
                onChange={(e) => handleGroqApiKeyChange(e.target.value)}
                placeholder="Paste your Groq API key (gsk_...)"
                className={`w-full px-4 py-2 pr-20 rounded border ${
                  groqApiKeyStatus === 'valid'
                    ? theme === 'dark'
                      ? 'border-green-500 bg-gray-700 text-gray-200'
                      : 'border-green-500 bg-white text-gray-900'
                    : groqApiKeyStatus === 'invalid'
                      ? theme === 'dark'
                        ? 'border-red-500 bg-gray-700 text-gray-200'
                        : 'border-red-500 bg-white text-gray-900'
                      : theme === 'dark'
                        ? 'bg-gray-700 border-gray-600 text-gray-200'
                        : 'bg-white border-gray-300 text-gray-900'
                }`}
              />

              {/* Validation Icon */}
              {groqApiKeyStatus && (
                <div className="absolute right-16 top-1/2 -translate-y-1/2">
                  {groqApiKeyStatus === 'valid' ? (
                    <CheckCircle className="w-5 h-5 text-green-500" />
                  ) : (
                    <XCircle className="w-5 h-5 text-red-500" />
                  )}
                </div>
              )}

              <SecretVisibilityButton
                shown={showGroqApiKey}
                label="Groq API key"
                onToggle={() => setShowGroqApiKey(!showGroqApiKey)}
                className={`absolute right-2 top-1/2 -translate-y-1/2 text-xs px-2 py-1 rounded ${
                  theme === 'dark' ? 'text-gray-400 hover:bg-gray-600' : 'text-gray-600 hover:bg-gray-100'
                }`}
              />
            </div>

            {groqApiKeyStatus === 'valid' && (
              <p className="text-xs mt-2 text-green-500 flex items-center gap-1">
                <CheckCircle className="w-3 h-3" />
                API key format looks correct
              </p>
            )}
            {groqApiKeyStatus === 'invalid' && (
              <p className="text-xs mt-2 text-red-500 flex items-center gap-1">
                <XCircle className="w-3 h-3" />
                Invalid key format. Groq keys start with 'gsk_'
              </p>
            )}
          </div>

          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              Groq Model
            </label>
            <select
              value={localSettings.groqModel || DEFAULT_MODELS.groq}
              onChange={(e) => setLocalSettings({ ...localSettings, groqModel: e.target.value })}
              className={`w-full px-4 py-2 rounded border ${
                theme === 'dark'
                  ? 'bg-gray-700 border-gray-600 text-gray-200'
                  : 'bg-white border-gray-300 text-gray-900'
              }`}
            >
              {renderModelOptions('groq')}
            </select>
          </div>
        </div>
      )}

      {/* OpenAI Settings */}
      {localSettings.provider === AI_PROVIDERS.OPENAI && (
        <div className="space-y-4">
          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              OpenAI API Key
            </label>

            {/* Get API Key Button */}
            <button
              type="button"
              onClick={() => openApiKeyPage('openai')}
              className={`w-full mb-3 flex items-center justify-center gap-2 px-4 py-2.5 rounded border-2 border-dashed transition-colors ${
                theme === 'dark'
                  ? 'border-purple-500/50 bg-purple-900/20 hover:bg-purple-900/30 text-purple-300'
                  : 'border-purple-400/50 bg-purple-50 hover:bg-purple-100 text-purple-700'
              }`}
            >
              <ExternalLink className="w-4 h-4" />
              <span className="font-medium">Get API Key from OpenAI</span>
            </button>

            <div className="relative">
              <input
                type={showOpenAIApiKey ? 'text' : 'password'}
                value={localSettings.openaiApiKey || ''}
                onChange={(e) => handleOpenAIApiKeyChange(e.target.value)}
                placeholder="Paste your OpenAI API key (sk-...)"
                className={`w-full px-4 py-2 pr-20 rounded border ${
                  openaiApiKeyStatus === 'valid'
                    ? theme === 'dark'
                      ? 'border-green-500 bg-gray-700 text-gray-200'
                      : 'border-green-500 bg-white text-gray-900'
                    : openaiApiKeyStatus === 'invalid'
                      ? theme === 'dark'
                        ? 'border-red-500 bg-gray-700 text-gray-200'
                        : 'border-red-500 bg-white text-gray-900'
                      : theme === 'dark'
                        ? 'bg-gray-700 border-gray-600 text-gray-200'
                        : 'bg-white border-gray-300 text-gray-900'
                }`}
              />

              {/* Validation Icon */}
              {openaiApiKeyStatus && (
                <div className="absolute right-16 top-1/2 -translate-y-1/2">
                  {openaiApiKeyStatus === 'valid' ? (
                    <CheckCircle className="w-5 h-5 text-green-500" />
                  ) : (
                    <XCircle className="w-5 h-5 text-red-500" />
                  )}
                </div>
              )}

              <SecretVisibilityButton
                shown={showOpenAIApiKey}
                label="OpenAI API key"
                onToggle={() => setShowOpenAIApiKey(!showOpenAIApiKey)}
                className={`absolute right-2 top-1/2 -translate-y-1/2 text-xs px-2 py-1 rounded ${
                  theme === 'dark' ? 'text-gray-400 hover:bg-gray-600' : 'text-gray-600 hover:bg-gray-100'
                }`}
              />
            </div>

            {openaiApiKeyStatus === 'valid' && (
              <p className="text-xs mt-2 text-green-500 flex items-center gap-1">
                <CheckCircle className="w-3 h-3" />
                API key format looks correct
              </p>
            )}
            {openaiApiKeyStatus === 'invalid' && (
              <p className="text-xs mt-2 text-red-500 flex items-center gap-1">
                <XCircle className="w-3 h-3" />
                Invalid key format. OpenAI keys start with 'sk-'
              </p>
            )}
          </div>

          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              OpenAI Model
            </label>
            <select
              value={localSettings.openaiModel || DEFAULT_MODELS.openai}
              onChange={(e) => setLocalSettings({ ...localSettings, openaiModel: e.target.value })}
              className={`w-full px-4 py-2 rounded border ${
                theme === 'dark'
                  ? 'bg-gray-700 border-gray-600 text-gray-200'
                  : 'bg-white border-gray-300 text-gray-900'
              }`}
            >
              {renderModelOptions('openai')}
            </select>
          </div>
        </div>
      )}

      {/* Claude Settings */}
      {localSettings.provider === AI_PROVIDERS.CLAUDE && (
        <div className="space-y-4">
          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              Claude API Key
            </label>

            <button
              type="button"
              onClick={() => openApiKeyPage('claude')}
              className={`w-full mb-3 flex items-center justify-center gap-2 px-4 py-2.5 rounded border-2 border-dashed transition-colors ${
                theme === 'dark'
                  ? 'border-purple-500/50 bg-purple-900/20 hover:bg-purple-900/30 text-purple-300'
                  : 'border-purple-400/50 bg-purple-50 hover:bg-purple-100 text-purple-700'
              }`}
            >
              <ExternalLink className="w-4 h-4" />
              <span className="font-medium">Get API Key from Anthropic</span>
            </button>

            <div className="relative">
              <input
                type={showClaudeApiKey ? 'text' : 'password'}
                value={localSettings.claudeApiKey || ''}
                onChange={(e) => handleClaudeApiKeyChange(e.target.value)}
                placeholder="Paste your Claude API key (sk-ant-...)"
                className={`w-full px-4 py-2 pr-20 rounded border ${
                  claudeApiKeyStatus === 'valid'
                    ? theme === 'dark'
                      ? 'border-green-500 bg-gray-700 text-gray-200'
                      : 'border-green-500 bg-white text-gray-900'
                    : claudeApiKeyStatus === 'invalid'
                      ? theme === 'dark'
                        ? 'border-red-500 bg-gray-700 text-gray-200'
                        : 'border-red-500 bg-white text-gray-900'
                      : theme === 'dark'
                        ? 'bg-gray-700 border-gray-600 text-gray-200'
                        : 'bg-white border-gray-300 text-gray-900'
                }`}
              />

              {claudeApiKeyStatus && (
                <div className="absolute right-16 top-1/2 -translate-y-1/2">
                  {claudeApiKeyStatus === 'valid' ? (
                    <CheckCircle className="w-5 h-5 text-green-500" />
                  ) : (
                    <XCircle className="w-5 h-5 text-red-500" />
                  )}
                </div>
              )}

              <SecretVisibilityButton
                shown={showClaudeApiKey}
                label="Claude API key"
                onToggle={() => setShowClaudeApiKey(!showClaudeApiKey)}
                className={`absolute right-2 top-1/2 -translate-y-1/2 text-xs px-2 py-1 rounded ${
                  theme === 'dark' ? 'text-gray-400 hover:bg-gray-600' : 'text-gray-600 hover:bg-gray-100'
                }`}
              />
            </div>

            {claudeApiKeyStatus === 'valid' && (
              <p className="text-xs mt-2 text-green-500 flex items-center gap-1">
                <CheckCircle className="w-3 h-3" />
                API key format looks correct
              </p>
            )}
            {claudeApiKeyStatus === 'invalid' && (
              <p className="text-xs mt-2 text-red-500 flex items-center gap-1">
                <XCircle className="w-3 h-3" />
                Invalid key format. Claude keys start with 'sk-ant-'
              </p>
            )}
          </div>

          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              Claude Model
            </label>
            <select
              value={localSettings.claudeModel || DEFAULT_MODELS.claude}
              onChange={(e) => setLocalSettings({ ...localSettings, claudeModel: e.target.value })}
              className={`w-full px-4 py-2 rounded border ${
                theme === 'dark'
                  ? 'bg-gray-700 border-gray-600 text-gray-200'
                  : 'bg-white border-gray-300 text-gray-900'
              }`}
            >
              {renderModelOptions('claude')}
            </select>
          </div>
        </div>
      )}

      {/* Gemini Settings */}
      {localSettings.provider === AI_PROVIDERS.GEMINI && (
        <div className="space-y-4">
          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              Gemini API Key
            </label>
            <button
              type="button"
              onClick={() => openApiKeyPage('gemini')}
              className={`w-full mb-3 flex items-center justify-center gap-2 px-4 py-2.5 rounded border-2 border-dashed transition-colors ${
                theme === 'dark'
                  ? 'border-purple-500/50 bg-purple-900/20 hover:bg-purple-900/30 text-purple-300'
                  : 'border-purple-400/50 bg-purple-50 hover:bg-purple-100 text-purple-700'
              }`}
            >
              <ExternalLink className="w-4 h-4" />
              <span className="font-medium">Get API Key from Google AI Studio</span>
            </button>
            <div className="relative">
              <input
                type={showGeminiApiKey ? 'text' : 'password'}
                value={localSettings.geminiApiKey || ''}
                onChange={(e) => setLocalSettings({ ...localSettings, geminiApiKey: e.target.value.trim() })}
                placeholder="Paste your Gemini API key"
                className={`w-full px-4 py-2 pr-20 rounded border ${
                  theme === 'dark'
                    ? 'bg-gray-700 border-gray-600 text-gray-200'
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
              />
              <SecretVisibilityButton
                shown={showGeminiApiKey}
                label="Gemini API key"
                onToggle={() => setShowGeminiApiKey(!showGeminiApiKey)}
                className={`absolute right-2 top-1/2 -translate-y-1/2 text-xs px-2 py-1 rounded ${
                  theme === 'dark' ? 'text-gray-400 hover:bg-gray-600' : 'text-gray-600 hover:bg-gray-100'
                }`}
              />
            </div>
          </div>
          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              Gemini Model
            </label>
            <select
              value={localSettings.geminiModel || DEFAULT_MODELS.gemini}
              onChange={(e) => setLocalSettings({ ...localSettings, geminiModel: e.target.value })}
              className={`w-full px-4 py-2 rounded border ${
                theme === 'dark'
                  ? 'bg-gray-700 border-gray-600 text-gray-200'
                  : 'bg-white border-gray-300 text-gray-900'
              }`}
            >
              {renderModelOptions('gemini')}
            </select>
          </div>
        </div>
      )}

      {/* Mistral Settings */}
      {localSettings.provider === AI_PROVIDERS.MISTRAL && (
        <div className="space-y-4">
          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              Mistral API Key
            </label>
            <button
              type="button"
              onClick={() => openApiKeyPage('mistral')}
              className={`w-full mb-3 flex items-center justify-center gap-2 px-4 py-2.5 rounded border-2 border-dashed transition-colors ${
                theme === 'dark'
                  ? 'border-purple-500/50 bg-purple-900/20 hover:bg-purple-900/30 text-purple-300'
                  : 'border-purple-400/50 bg-purple-50 hover:bg-purple-100 text-purple-700'
              }`}
            >
              <ExternalLink className="w-4 h-4" />
              <span className="font-medium">Get API Key from Mistral</span>
            </button>
            <div className="relative">
              <input
                type={showMistralApiKey ? 'text' : 'password'}
                value={localSettings.mistralApiKey || ''}
                onChange={(e) => setLocalSettings({ ...localSettings, mistralApiKey: e.target.value.trim() })}
                placeholder="Paste your Mistral API key"
                className={`w-full px-4 py-2 pr-20 rounded border ${
                  theme === 'dark'
                    ? 'bg-gray-700 border-gray-600 text-gray-200'
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
              />
              <SecretVisibilityButton
                shown={showMistralApiKey}
                label="Mistral API key"
                onToggle={() => setShowMistralApiKey(!showMistralApiKey)}
                className={`absolute right-2 top-1/2 -translate-y-1/2 text-xs px-2 py-1 rounded ${
                  theme === 'dark' ? 'text-gray-400 hover:bg-gray-600' : 'text-gray-600 hover:bg-gray-100'
                }`}
              />
            </div>
          </div>
          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              Mistral Model
            </label>
            <select
              value={localSettings.mistralModel || DEFAULT_MODELS.mistral}
              onChange={(e) => setLocalSettings({ ...localSettings, mistralModel: e.target.value })}
              className={`w-full px-4 py-2 rounded border ${
                theme === 'dark'
                  ? 'bg-gray-700 border-gray-600 text-gray-200'
                  : 'bg-white border-gray-300 text-gray-900'
              }`}
            >
              {renderModelOptions('mistral')}
            </select>
          </div>
        </div>
      )}

      {/* Cerebras Settings */}
      {localSettings.provider === AI_PROVIDERS.CEREBRAS && (
        <div className="space-y-4">
          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              Cerebras API Key
            </label>
            <button
              type="button"
              onClick={() => openApiKeyPage('cerebras')}
              className={`w-full mb-3 flex items-center justify-center gap-2 px-4 py-2.5 rounded border-2 border-dashed transition-colors ${
                theme === 'dark'
                  ? 'border-purple-500/50 bg-purple-900/20 hover:bg-purple-900/30 text-purple-300'
                  : 'border-purple-400/50 bg-purple-50 hover:bg-purple-100 text-purple-700'
              }`}
            >
              <ExternalLink className="w-4 h-4" />
              <span className="font-medium">Get Free API Key from Cerebras</span>
            </button>
            <p className={`text-xs mb-3 ${
              theme === 'dark' ? 'text-green-400' : 'text-green-600'
            }`}>
              Free: 1M tokens/day, no credit card required
            </p>
            <div className="relative">
              <input
                type={showCerebrasApiKey ? 'text' : 'password'}
                value={localSettings.cerebrasApiKey || ''}
                onChange={(e) => setLocalSettings({ ...localSettings, cerebrasApiKey: e.target.value.trim() })}
                placeholder="Paste your Cerebras API key"
                className={`w-full px-4 py-2 pr-20 rounded border ${
                  theme === 'dark'
                    ? 'bg-gray-700 border-gray-600 text-gray-200'
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
              />
              <SecretVisibilityButton
                shown={showCerebrasApiKey}
                label="Cerebras API key"
                onToggle={() => setShowCerebrasApiKey(!showCerebrasApiKey)}
                className={`absolute right-2 top-1/2 -translate-y-1/2 text-xs px-2 py-1 rounded ${
                  theme === 'dark' ? 'text-gray-400 hover:bg-gray-600' : 'text-gray-600 hover:bg-gray-100'
                }`}
              />
            </div>
          </div>
          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              Cerebras Model
            </label>
            <select
              value={localSettings.cerebrasModel || DEFAULT_MODELS.cerebras}
              onChange={(e) => setLocalSettings({ ...localSettings, cerebrasModel: e.target.value })}
              className={`w-full px-4 py-2 rounded border ${
                theme === 'dark'
                  ? 'bg-gray-700 border-gray-600 text-gray-200'
                  : 'bg-white border-gray-300 text-gray-900'
              }`}
            >
              {renderModelOptions('cerebras')}
            </select>
          </div>
        </div>
      )}

      {/* SambaNova Settings */}
      {localSettings.provider === AI_PROVIDERS.SAMBANOVA && (
        <div className="space-y-4">
          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              SambaNova API Key
            </label>
            <button
              type="button"
              onClick={() => openApiKeyPage('sambanova')}
              className={`w-full mb-3 flex items-center justify-center gap-2 px-4 py-2.5 rounded border-2 border-dashed transition-colors ${
                theme === 'dark'
                  ? 'border-purple-500/50 bg-purple-900/20 hover:bg-purple-900/30 text-purple-300'
                  : 'border-purple-400/50 bg-purple-50 hover:bg-purple-100 text-purple-700'
              }`}
            >
              <ExternalLink className="w-4 h-4" />
              <span className="font-medium">Get Free API Key from SambaNova</span>
            </button>
            <p className={`text-xs mb-3 ${
              theme === 'dark' ? 'text-green-400' : 'text-green-600'
            }`}>
              Free tier available with access to Llama 405B
            </p>
            <div className="relative">
              <input
                type={showSambanovaApiKey ? 'text' : 'password'}
                value={localSettings.sambanovaApiKey || ''}
                onChange={(e) => setLocalSettings({ ...localSettings, sambanovaApiKey: e.target.value.trim() })}
                placeholder="Paste your SambaNova API key"
                className={`w-full px-4 py-2 pr-20 rounded border ${
                  theme === 'dark'
                    ? 'bg-gray-700 border-gray-600 text-gray-200'
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
              />
              <SecretVisibilityButton
                shown={showSambanovaApiKey}
                label="Sambanova API key"
                onToggle={() => setShowSambanovaApiKey(!showSambanovaApiKey)}
                className={`absolute right-2 top-1/2 -translate-y-1/2 text-xs px-2 py-1 rounded ${
                  theme === 'dark' ? 'text-gray-400 hover:bg-gray-600' : 'text-gray-600 hover:bg-gray-100'
                }`}
              />
            </div>
          </div>
          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              SambaNova Model
            </label>
            <select
              value={localSettings.sambanovaModel || DEFAULT_MODELS.sambanova}
              onChange={(e) => setLocalSettings({ ...localSettings, sambanovaModel: e.target.value })}
              className={`w-full px-4 py-2 rounded border ${
                theme === 'dark'
                  ? 'bg-gray-700 border-gray-600 text-gray-200'
                  : 'bg-white border-gray-300 text-gray-900'
              }`}
            >
              {renderModelOptions('sambanova')}
            </select>
          </div>
        </div>
      )}

      {/* Ollama Settings - Desktop only */}
      {isDesktop && localSettings.provider === AI_PROVIDERS.OLLAMA && (
        <div className="space-y-4">
          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              Ollama Model
            </label>
            <p className={`text-xs mb-3 ${
              theme === 'dark' ? 'text-green-400' : 'text-green-600'
            }`}>
              No API key required. Models run entirely on your device.
            </p>
            <select
              value={localSettings.ollamaModel || 'qwen2.5-coder:1.5b'}
              onChange={(e) => handleOllamaModelChange(e.target.value)}
              disabled={checkingModel}
              className={`w-full px-4 py-2 rounded border ${
                theme === 'dark'
                  ? 'bg-gray-700 border-gray-600 text-gray-200'
                  : 'bg-white border-gray-300 text-gray-900'
              }`}
            >
              {Object.entries(ollamaModels).map(([key, model]) => (
                <option key={key} value={model.id}>
                  {model.name}{model.size ? ` (${model.size})` : ''}{model.speed ? ` - ${model.speed}` : ''}
                </option>
              ))}
            </select>
            {checkingModel && (
              <p className={`text-xs mt-2 ${theme === 'dark' ? 'text-yellow-400' : 'text-yellow-600'}`}>
                Checking model availability...
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div
        className={`w-full max-w-2xl rounded-lg shadow-2xl ${
          theme === 'dark' ? 'bg-gray-800' : 'bg-white'
        }`}
      >
        {/* Header */}
        <div className={`flex items-center justify-between p-6 border-b ${
          theme === 'dark' ? 'border-gray-700' : 'border-gray-200'
        }`}>
          <div className="flex items-center gap-2">
            <Sparkles className={`w-6 h-6 ${
              theme === 'dark' ? 'text-purple-400' : 'text-purple-600'
            }`} />
            <h2 className={`text-xl font-bold ${
              theme === 'dark' ? 'text-gray-100' : 'text-gray-900'
            }`}>
              AI Settings
            </h2>
          </div>

          <button
            onClick={onClose}
            aria-label="Close AI Settings"
            className={`p-2 rounded transition-colors ${
              theme === 'dark'
                ? 'hover:bg-gray-700 text-gray-400 hover:text-gray-200'
                : 'hover:bg-gray-100 text-gray-600 hover:text-gray-900'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-6 max-h-[70vh] overflow-y-auto">
          {onOpenConnections && <div className="rounded border border-indigo-500/40 p-3 space-y-2"><h3 className="text-sm font-semibold">Bring your own LLM</h3><p className="text-xs opacity-75">Named local and hosted Chat Completions-compatible connections shared by Assistant, editor AI actions, notes, repair and test-data generation. The provider settings below apply when no custom connection is selected.</p><button onClick={onOpenConnections} className="rounded bg-indigo-600 text-white px-3 py-1.5 text-xs">Models & connections</button></div>}
          {/* Provider Selection */}
          <div>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              AI Provider
            </label>

            {/* Privacy-First Recommendation */}
            <div className={`p-3 rounded-lg mb-3 ${
              theme === 'dark' ? 'bg-green-900/20 border border-green-800' : 'bg-green-50 border border-green-200'
            }`}>
              <div className="flex items-start gap-2">
                <Shield className="w-4 h-4 mt-0.5 flex-shrink-0 text-green-500" />
                <div>
                  <p className={`text-sm font-semibold ${
                    theme === 'dark' ? 'text-green-300' : 'text-green-800'
                  }`}>
                    Privacy Tip
                  </p>
                  <p className={`text-xs mt-0.5 ${
                    theme === 'dark' ? 'text-green-400' : 'text-green-700'
                  }`}>
                    {isDesktop
                      ? 'For maximum privacy, use Ollama — your data never leaves your device. Cloud providers send your content to external APIs for processing.'
                      : 'Use Private AI in supported Chrome browsers for on-device explanations and summaries. Cloud providers send your content to external APIs for processing.'}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className={`p-4 rounded-lg border-2 transition-all ${
                theme === 'dark' ? 'border-purple-500 bg-purple-900/20' : 'border-purple-500 bg-purple-50'
              }`}>
                <label className="flex items-start gap-3">
                  <input type="checkbox" name="autoFixEnabled" checked disabled
                    aria-label="Auto Fix is always enabled"
                    className="mt-1 accent-purple-500" />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Sparkles className="w-5 h-5" />
                      <span className={`font-semibold ${theme === 'dark' ? 'text-gray-100' : 'text-gray-900'}`}>Auto Fix</span>
                      <span className="text-xs px-2 py-0.5 rounded bg-green-500/20 text-green-400">Free</span>
                      <span className="text-xs px-2 py-0.5 rounded bg-blue-500/20 text-blue-400">No API Key</span>
                      <span className="text-xs px-2 py-0.5 rounded bg-purple-500/20 text-purple-400 font-medium">Always first for JSON/XML Fix</span>
                    </div>
                    <p className={`text-sm mt-1 ${theme === 'dark' ? 'text-gray-400' : 'text-gray-600'}`}>Rule-based JSON &amp; XML fixing • Runs in your browser</p>
                    <p className={`text-xs mt-1 ${theme === 'dark' ? 'text-green-500' : 'text-green-600'}`}>Data: Stays in your browser. No external requests during rule-based fixing.</p>
                    <p className={`text-xs mt-1 ${theme === 'dark' ? 'text-blue-400' : 'text-blue-600'}`}>Always attempted first when fixing JSON/XML errors, regardless of the selected provider.</p>
                  </div>
                </label>
                <div className={`mt-3 pt-3 border-t ${theme === 'dark' ? 'border-gray-700' : 'border-gray-200'}`}>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input type="checkbox" name="useAIForRepair" checked={localSettings.repairFallback === 'offer'}
                      onChange={event => setLocalSettings({ ...localSettings, repairFallback: event.target.checked ? 'offer' : 'stop' })}
                      className="mt-1" />
                    <span className={`text-sm ${theme === 'dark' ? 'text-gray-200' : 'text-gray-800'}`}>Use AI if rule-based fixing fails</span>
                  </label>
                  <p className={`text-xs mt-1 ${theme === 'dark' ? 'text-gray-400' : 'text-gray-600'}`}>Uncheck to use local rules only. When Private AI is selected, small JSON documents can use experimental on-device repair after local rules fail. Cloud repair still requires clicking a named provider.</p>
                </div>
              </div>

              {!isDesktop && <div aria-disabled={nanoUnavailable} className={`p-4 rounded-lg border space-y-2 ${nanoUnavailable ? 'opacity-60 grayscale' : ''}`}>
                <label className={`flex items-center gap-2 ${nanoUnavailable ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                  <input type="radio" name="provider" value={AI_PROVIDERS.CHROME_NANO}
                    disabled={nanoUnavailable}
                    aria-describedby="private-ai-availability"
                    checked={localSettings.provider === AI_PROVIDERS.CHROME_NANO}
                    onChange={e => { if (!nanoUnavailable) setLocalSettings({ ...localSettings, provider: e.target.value }); }} />
                  <div className="flex items-center gap-2 flex-wrap">
                    <Shield className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                    <span className={`font-semibold ${theme === 'dark' ? 'text-gray-100' : 'text-gray-900'}`}>Private AI (on-device)</span>
                    <span className="text-xs px-2 py-0.5 rounded bg-green-500/20 text-green-400">Free</span>
                    <span className="text-xs px-2 py-0.5 rounded bg-blue-500/20 text-blue-400">No API Key</span>
                    <span className="text-xs px-2 py-0.5 rounded bg-purple-500/20 text-purple-400 font-medium">Local</span>
                  </div>
                </label>
                <div id="private-ai-availability"><PrivateAIStatus /></div>
              </div>}

              {/* Groq Mode */}
              <label className={`flex items-start gap-3 p-4 rounded-lg border-2 cursor-pointer transition-all ${
                localSettings.provider === AI_PROVIDERS.GROQ
                  ? theme === 'dark'
                    ? 'border-purple-500 bg-purple-900/20'
                    : 'border-purple-500 bg-purple-50'
                  : theme === 'dark'
                    ? 'border-gray-700 hover:border-gray-600'
                    : 'border-gray-200 hover:border-gray-300'
              }`}>
                <input
                  type="radio"
                  name="provider"
                  value={AI_PROVIDERS.GROQ}
                  checked={localSettings.provider === AI_PROVIDERS.GROQ}
                  onChange={(e) => setLocalSettings({ ...localSettings, provider: e.target.value })}
                  className="mt-1"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <Cloud className="w-5 h-5" />
                    <span className={`font-semibold ${
                      theme === 'dark' ? 'text-gray-100' : 'text-gray-900'
                    }`}>
                      Groq
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded bg-green-500/20 text-green-400">
                      Recommended
                    </span>
                  </div>
                  <p className={`text-sm mt-1 ${
                    theme === 'dark' ? 'text-gray-400' : 'text-gray-600'
                  }`}>
                    Fast cloud inference • Requires API key • Free tier available
                  </p>
                  <p className={`text-xs mt-1 ${theme === 'dark' ? 'text-gray-500' : 'text-gray-500'}`}>
                    Data: Groq does not use API data for training. 30-day log retention.
                  </p>
                </div>
              </label>
              {localSettings.provider === AI_PROVIDERS.GROQ && renderSelectedProviderSettings()}

              {/* OpenAI Mode */}
              <label className={`flex items-start gap-3 p-4 rounded-lg border-2 cursor-pointer transition-all ${
                localSettings.provider === AI_PROVIDERS.OPENAI
                  ? theme === 'dark'
                    ? 'border-purple-500 bg-purple-900/20'
                    : 'border-purple-500 bg-purple-50'
                  : theme === 'dark'
                    ? 'border-gray-700 hover:border-gray-600'
                    : 'border-gray-200 hover:border-gray-300'
              }`}>
                <input
                  type="radio"
                  name="provider"
                  value={AI_PROVIDERS.OPENAI}
                  checked={localSettings.provider === AI_PROVIDERS.OPENAI}
                  onChange={(e) => setLocalSettings({ ...localSettings, provider: e.target.value })}
                  className="mt-1"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-5 h-5" />
                    <span className={`font-semibold ${
                      theme === 'dark' ? 'text-gray-100' : 'text-gray-900'
                    }`}>
                      OpenAI
                    </span>
                  </div>
                  <p className={`text-sm mt-1 ${
                    theme === 'dark' ? 'text-gray-400' : 'text-gray-600'
                  }`}>
                    Most capable models • Requires API key • Pay per use
                  </p>
                  <p className={`text-xs mt-1 ${theme === 'dark' ? 'text-gray-500' : 'text-gray-500'}`}>
                    Data: OpenAI does not train on API data by default. 30-day log retention.
                  </p>
                </div>
              </label>
              {localSettings.provider === AI_PROVIDERS.OPENAI && renderSelectedProviderSettings()}

              {/* Claude Mode */}
              <label className={`flex items-start gap-3 p-4 rounded-lg border-2 cursor-pointer transition-all ${
                localSettings.provider === AI_PROVIDERS.CLAUDE
                  ? theme === 'dark'
                    ? 'border-purple-500 bg-purple-900/20'
                    : 'border-purple-500 bg-purple-50'
                  : theme === 'dark'
                    ? 'border-gray-700 hover:border-gray-600'
                    : 'border-gray-200 hover:border-gray-300'
              }`}>
                <input
                  type="radio"
                  name="provider"
                  value={AI_PROVIDERS.CLAUDE}
                  checked={localSettings.provider === AI_PROVIDERS.CLAUDE}
                  onChange={(e) => setLocalSettings({ ...localSettings, provider: e.target.value })}
                  className="mt-1"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <Cloud className="w-5 h-5" />
                    <span className={`font-semibold ${
                      theme === 'dark' ? 'text-gray-100' : 'text-gray-900'
                    }`}>
                      Claude
                    </span>
                  </div>
                  <p className={`text-sm mt-1 ${
                    theme === 'dark' ? 'text-gray-400' : 'text-gray-600'
                  }`}>
                    Advanced reasoning • Requires API key • Pay per use
                  </p>
                  <p className={`text-xs mt-1 ${theme === 'dark' ? 'text-gray-500' : 'text-gray-500'}`}>
                    Data: Anthropic does not train on API data. 30-day log retention.
                  </p>
                </div>
              </label>
              {localSettings.provider === AI_PROVIDERS.CLAUDE && renderSelectedProviderSettings()}

              {/* Gemini Mode */}
              <label className={`flex items-start gap-3 p-4 rounded-lg border-2 cursor-pointer transition-all ${
                localSettings.provider === AI_PROVIDERS.GEMINI
                  ? theme === 'dark'
                    ? 'border-purple-500 bg-purple-900/20'
                    : 'border-purple-500 bg-purple-50'
                  : theme === 'dark'
                    ? 'border-gray-700 hover:border-gray-600'
                    : 'border-gray-200 hover:border-gray-300'
              }`}>
                <input
                  type="radio"
                  name="provider"
                  value={AI_PROVIDERS.GEMINI}
                  checked={localSettings.provider === AI_PROVIDERS.GEMINI}
                  onChange={(e) => setLocalSettings({ ...localSettings, provider: e.target.value })}
                  className="mt-1"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-5 h-5" />
                    <span className={`font-semibold ${
                      theme === 'dark' ? 'text-gray-100' : 'text-gray-900'
                    }`}>
                      Google Gemini
                    </span>
                  </div>
                  <p className={`text-sm mt-1 ${
                    theme === 'dark' ? 'text-gray-400' : 'text-gray-600'
                  }`}>
                    1M+ token context • Requires API key • Free tier available
                  </p>
                  <p className={`text-xs mt-1 ${theme === 'dark' ? 'text-gray-500' : 'text-gray-500'}`}>
                    Data: Google may use free-tier data for improvement. Paid API data not used for training.
                  </p>
                </div>
              </label>
              {localSettings.provider === AI_PROVIDERS.GEMINI && renderSelectedProviderSettings()}

              {/* Mistral Mode */}
              <label className={`flex items-start gap-3 p-4 rounded-lg border-2 cursor-pointer transition-all ${
                localSettings.provider === AI_PROVIDERS.MISTRAL
                  ? theme === 'dark'
                    ? 'border-purple-500 bg-purple-900/20'
                    : 'border-purple-500 bg-purple-50'
                  : theme === 'dark'
                    ? 'border-gray-700 hover:border-gray-600'
                    : 'border-gray-200 hover:border-gray-300'
              }`}>
                <input
                  type="radio"
                  name="provider"
                  value={AI_PROVIDERS.MISTRAL}
                  checked={localSettings.provider === AI_PROVIDERS.MISTRAL}
                  onChange={(e) => setLocalSettings({ ...localSettings, provider: e.target.value })}
                  className="mt-1"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <Cloud className="w-5 h-5" />
                    <span className={`font-semibold ${
                      theme === 'dark' ? 'text-gray-100' : 'text-gray-900'
                    }`}>
                      Mistral
                    </span>
                  </div>
                  <p className={`text-sm mt-1 ${
                    theme === 'dark' ? 'text-gray-400' : 'text-gray-600'
                  }`}>
                    European AI • Code-optimized models • Requires API key
                  </p>
                  <p className={`text-xs mt-1 ${theme === 'dark' ? 'text-gray-500' : 'text-gray-500'}`}>
                    Data: Mistral does not train on API data. 30-day log retention.
                  </p>
                </div>
              </label>
              {localSettings.provider === AI_PROVIDERS.MISTRAL && renderSelectedProviderSettings()}

              {/* Cerebras Mode (Free) */}
              <label className={`flex items-start gap-3 p-4 rounded-lg border-2 cursor-pointer transition-all ${
                localSettings.provider === AI_PROVIDERS.CEREBRAS
                  ? theme === 'dark'
                    ? 'border-purple-500 bg-purple-900/20'
                    : 'border-purple-500 bg-purple-50'
                  : theme === 'dark'
                    ? 'border-gray-700 hover:border-gray-600'
                    : 'border-gray-200 hover:border-gray-300'
              }`}>
                <input
                  type="radio"
                  name="provider"
                  value={AI_PROVIDERS.CEREBRAS}
                  checked={localSettings.provider === AI_PROVIDERS.CEREBRAS}
                  onChange={(e) => setLocalSettings({ ...localSettings, provider: e.target.value })}
                  className="mt-1"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <Cloud className="w-5 h-5" />
                    <span className={`font-semibold ${
                      theme === 'dark' ? 'text-gray-100' : 'text-gray-900'
                    }`}>
                      Cerebras
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded bg-green-500/20 text-green-400">
                      Free
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded bg-blue-500/20 text-blue-400">
                      1M tokens/day
                    </span>
                  </div>
                  <p className={`text-sm mt-1 ${
                    theme === 'dark' ? 'text-gray-400' : 'text-gray-600'
                  }`}>
                    Blazing fast inference • No credit card needed • Free API key
                  </p>
                  <p className={`text-xs mt-1 ${theme === 'dark' ? 'text-gray-500' : 'text-gray-500'}`}>
                    Data: Cerebras does not use API data for training.
                  </p>
                </div>
              </label>
              {localSettings.provider === AI_PROVIDERS.CEREBRAS && renderSelectedProviderSettings()}

              {/* SambaNova Mode (Free) */}
              <label className={`flex items-start gap-3 p-4 rounded-lg border-2 cursor-pointer transition-all ${
                localSettings.provider === AI_PROVIDERS.SAMBANOVA
                  ? theme === 'dark'
                    ? 'border-purple-500 bg-purple-900/20'
                    : 'border-purple-500 bg-purple-50'
                  : theme === 'dark'
                    ? 'border-gray-700 hover:border-gray-600'
                    : 'border-gray-200 hover:border-gray-300'
              }`}>
                <input
                  type="radio"
                  name="provider"
                  value={AI_PROVIDERS.SAMBANOVA}
                  checked={localSettings.provider === AI_PROVIDERS.SAMBANOVA}
                  onChange={(e) => setLocalSettings({ ...localSettings, provider: e.target.value })}
                  className="mt-1"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <Cloud className="w-5 h-5" />
                    <span className={`font-semibold ${
                      theme === 'dark' ? 'text-gray-100' : 'text-gray-900'
                    }`}>
                      SambaNova
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded bg-green-500/20 text-green-400">
                      Free
                    </span>
                  </div>
                  <p className={`text-sm mt-1 ${
                    theme === 'dark' ? 'text-gray-400' : 'text-gray-600'
                  }`}>
                    Free Llama 405B access • Fast inference • Free API key
                  </p>
                  <p className={`text-xs mt-1 ${theme === 'dark' ? 'text-gray-500' : 'text-gray-500'}`}>
                    Data: SambaNova does not use API data for model training.
                  </p>
                </div>
              </label>
              {localSettings.provider === AI_PROVIDERS.SAMBANOVA && renderSelectedProviderSettings()}

              {/* Ollama Mode - Desktop only (fully local) */}
              {isDesktop && (
                <label className={`flex items-start gap-3 p-4 rounded-lg border-2 cursor-pointer transition-all ${
                  localSettings.provider === AI_PROVIDERS.OLLAMA
                    ? theme === 'dark'
                      ? 'border-green-500 bg-green-900/20'
                      : 'border-green-500 bg-green-50'
                    : theme === 'dark'
                      ? 'border-gray-700 hover:border-gray-600'
                      : 'border-gray-200 hover:border-gray-300'
                }`}>
                  <input
                    type="radio"
                    name="provider"
                    value={AI_PROVIDERS.OLLAMA}
                    checked={localSettings.provider === AI_PROVIDERS.OLLAMA}
                    onChange={(e) => setLocalSettings({ ...localSettings, provider: e.target.value })}
                    className="mt-1"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <Monitor className="w-5 h-5" />
                      <span className={`font-semibold ${
                        theme === 'dark' ? 'text-gray-100' : 'text-gray-900'
                      }`}>
                        Ollama
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded bg-green-500/20 text-green-400">
                        Local
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded bg-blue-500/20 text-blue-400">
                        Desktop
                      </span>
                    </div>
                    <p className={`text-sm mt-1 ${
                      theme === 'dark' ? 'text-gray-400' : 'text-gray-600'
                    }`}>
                      Fully local AI • No API key needed • Best for privacy
                    </p>
                    <p className={`text-xs mt-1 ${theme === 'dark' ? 'text-gray-500' : 'text-gray-500'}`}>
                      Data: Fully local. No data leaves your device.
                    </p>
                  </div>
                </label>
              )}
              {isDesktop && localSettings.provider === AI_PROVIDERS.OLLAMA && renderSelectedProviderSettings()}
            </div>
          </div>

          {/* AI Completions Toggle */}
          <div className={`border-t pt-6 ${
            theme === 'dark' ? 'border-gray-700' : 'border-gray-200'
          }`}>
            <label className="flex items-start gap-4 cursor-pointer">
              <input
                type="checkbox"
                checked={localSettings.enableAICompletions || false}
                onChange={(e) => setLocalSettings({ ...localSettings, enableAICompletions: e.target.checked })}
                className="mt-1 w-5 h-5 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
              />
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className={`font-semibold ${
                    theme === 'dark' ? 'text-gray-100' : 'text-gray-900'
                  }`}>
                    Enable AI-Powered Code Completions
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded bg-purple-500/20 text-purple-400">
                    Beta
                  </span>
                </div>
                <p className={`text-sm mt-1 ${
                  theme === 'dark' ? 'text-gray-400' : 'text-gray-600'
                }`}>
                  Get context-aware code suggestions when you press Ctrl+Space.
                  AI completions appear at the top of the suggestion list marked with a ✨ icon.
                </p>
                <p className={`text-xs mt-2 ${
                  theme === 'dark' ? 'text-gray-500' : 'text-gray-500'
                }`}>
                  Note: AI completions only trigger on manual completion (Ctrl+Space), not while typing.
                  This helps reduce API costs and latency.
                </p>
              </div>
            </label>
          </div>

          {/* Privacy Controls */}
          <div className={`border-t pt-6 ${
            theme === 'dark' ? 'border-gray-700' : 'border-gray-200'
          }`}>
            <label className={`block text-sm font-semibold mb-3 ${
              theme === 'dark' ? 'text-gray-200' : 'text-gray-800'
            }`}>
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4" />
                Privacy Controls
              </div>
            </label>

            <div className="space-y-4">
              <div>
                <span className={`block text-xs mb-2 ${
                  theme === 'dark' ? 'text-gray-400' : 'text-gray-600'
                }`}>
                  Remember API keys
                </span>
                <div className="space-y-2">
                  {[
                    {
                      value: API_KEY_STORAGE.DEVICE,
                      label: 'On this device',
                      hint: isDesktop
                        ? 'Stored in your system keychain.'
                        : 'Stored encrypted in this browser. Anyone with access to this browser profile could still use them.',
                    },
                    {
                      value: API_KEY_STORAGE.SESSION,
                      label: 'For this session only',
                      hint: isDesktop
                        ? 'Cleared when you quit the app.'
                        : 'Cleared when you close this tab.',
                    },
                  ].map(option => (
                    <label key={option.value} className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="apiKeyStorage"
                        value={option.value}
                        checked={(localSettings.apiKeyStorage || API_KEY_STORAGE.DEVICE) === option.value}
                        onChange={() => setLocalSettings({ ...localSettings, apiKeyStorage: option.value })}
                        className="mt-0.5"
                      />
                      <span className={`text-sm ${theme === 'dark' ? 'text-gray-200' : 'text-gray-800'}`}>
                        {option.label}
                        <span className={`block text-xs ${theme === 'dark' ? 'text-gray-500' : 'text-gray-500'}`}>
                          {option.hint}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className={`block text-xs mb-1 ${
                  theme === 'dark' ? 'text-gray-400' : 'text-gray-600'
                }`}>
                  Max context characters sent to AI (0 = unlimited)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  value={localSettings.maxContextChars || 0}
                  onChange={(e) => setLocalSettings({
                    ...localSettings,
                    maxContextChars: parseInt(e.target.value, 10) || 0,
                  })}
                  className={`w-full px-3 py-2 rounded border text-sm ${
                    theme === 'dark'
                      ? 'bg-gray-800 border-gray-700 text-gray-200'
                      : 'bg-white border-gray-300 text-gray-900'
                  }`}
                />
                <p className={`text-xs mt-1 ${
                  theme === 'dark' ? 'text-gray-500' : 'text-gray-500'
                }`}>
                  Limits the amount of file content sent in AI requests. Recommended: 10000-50000 for cost and privacy control.
                </p>
              </div>

              <p className={`text-xs ${
                theme === 'dark' ? 'text-gray-500' : 'text-gray-500'
              }`}>
                Tidy Code automatically scans for sensitive data (API keys, tokens, passwords) before sending content to cloud AI providers and will warn you if any are detected.
              </p>
            </div>
          </div>

          {/* LSP (Language Server Protocol) Settings - Desktop only */}
          {isDesktop && (
            <div className={`border-t pt-6 ${
              theme === 'dark' ? 'border-gray-700' : 'border-gray-200'
            }`}>
              <label className="flex items-start gap-4 cursor-pointer">
                <input
                  type="checkbox"
                  checked={localSettings.enableLSP || false}
                  onChange={(e) => setLocalSettings({ ...localSettings, enableLSP: e.target.checked })}
                  className="mt-1 w-5 h-5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className={`font-semibold ${
                      theme === 'dark' ? 'text-gray-100' : 'text-gray-900'
                    }`}>
                      Enable Language Server Protocol (LSP)
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded bg-blue-500/20 text-blue-400">
                      Desktop • Experimental
                    </span>
                  </div>
                  <p className={`text-sm mt-1 ${
                    theme === 'dark' ? 'text-gray-400' : 'text-gray-600'
                  }`}>
                    Get IDE-like features: advanced autocomplete, hover documentation, diagnostics, go-to-definition, and more.
                  </p>
                  <p className={`text-xs mt-2 ${
                    theme === 'dark' ? 'text-gray-500' : 'text-gray-500'
                  }`}>
                    Supported languages: JavaScript/TypeScript, Python, Rust, Java, C/C++, PHP
                  </p>
                  <p className={`text-xs mt-1 ${
                    theme === 'dark' ? 'text-gray-500' : 'text-gray-500'
                  }`}>
                    Choose bundled, system PATH, or a custom path per language below.
                  </p>
                </div>
              </label>

              {localSettings.enableLSP && (
                <div className="mt-4 space-y-3">
                  <div className={`text-sm ${theme === 'dark' ? 'text-gray-300' : 'text-gray-800'}`}>
                    Configure how each language server is resolved. Bundled uses the LSP binaries packaged with the app; system uses PATH; custom lets you point to a specific executable.
                  </div>
                  <div className="grid grid-cols-1 gap-3">
                    {Object.keys(LSP_SERVERS).map(lang => renderLspConfigRow(lang))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Privacy Notice */}
          <div className={`p-4 rounded-lg ${
            theme === 'dark' ? 'bg-blue-900/20 border border-blue-800' : 'bg-blue-50 border border-blue-200'
          }`}>
            <div className="flex items-start gap-2">
              <AlertCircle className={`w-5 h-5 mt-0.5 flex-shrink-0 ${
                theme === 'dark' ? 'text-blue-400' : 'text-blue-600'
              }`} />
              <div>
                <p className={`text-sm font-semibold ${
                  theme === 'dark' ? 'text-blue-300' : 'text-blue-900'
                }`}>
                  Privacy & Security
                </p>
                <p className={`text-xs mt-1 ${
                  theme === 'dark' ? 'text-blue-400' : 'text-blue-700'
                }`}>
                  <strong>Cloud AI:</strong> Your content will be sent to the provider's servers for processing.
                  <br />
                  <strong>API Keys:</strong> {isDesktop ? 'Stored in your system keychain' : 'Stored encrypted in this browser'}, and sent only to the provider you choose.
                  <br />
                  <strong>Completions:</strong> Code context (up to ~20 lines) is sent when you manually trigger AI completions.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className={`flex items-center justify-end gap-3 p-6 border-t ${
          theme === 'dark' ? 'border-gray-700' : 'border-gray-200'
        }`}>
          <button
            onClick={onClose}
            className={`px-4 py-2 rounded transition-colors ${
              theme === 'dark'
                ? 'bg-gray-700 hover:bg-gray-600 text-gray-200'
                : 'bg-gray-200 hover:bg-gray-300 text-gray-800'
            }`}
          >
            Cancel
          </button>

          <button
            onClick={handleSave}
            className={`flex items-center gap-2 px-4 py-2 rounded transition-colors ${
              theme === 'dark'
                ? 'bg-purple-600 hover:bg-purple-700 text-white'
                : 'bg-purple-500 hover:bg-purple-600 text-white'
            }`}
          >
            <Check className="w-4 h-4" />
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
};

export default AISettingsModal;
