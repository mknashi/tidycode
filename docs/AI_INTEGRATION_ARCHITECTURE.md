# AI Integration Architecture

UI status as of 2026-12-03: **AI Assistant is Beta**. Navigation, the workspace header, and the Home entry point carry this label. The shared editor also supports [structure editing for JSON, XML, YAML, and TOML](STRUCTURE_EDITING.md), including nested templates, automatic formatting, selection, and undo.

Current code-based assessment: see [section 9](#9-current-assessment-custom-llms-an-ai-chat-app-and-skills) for the 2026-11-24 AI Assistant-first delivery plan, followed by BYOLLM connections, folder context and instruction skills. Earlier provider lists and plans are historical.

## Claude Code & Codex Integration for Tidy Code Desktop

This document outlines the architecture for integrating Claude Code and Codex into Tidy Code's desktop application, providing a flexible system for AI-powered code assistance.

---

## Table of Contents

1. [Current Architecture](#current-architecture)
2. [Proposed Provider Architecture](#proposed-provider-architecture)
3. [AI Actions & Use Cases](#ai-actions--use-cases)
4. [UI Components](#ui-components)
5. [Editor Integration](#editor-integration)
6. [Backend Architecture](#backend-architecture)
7. [Implementation Phases](#implementation-phases)
8. [Configuration](#configuration)

---

## Current Architecture

### Existing AI Providers

Tidy Code currently supports the following AI providers:

| Provider | Type | Authentication | Features |
|----------|------|----------------|----------|
| Groq | Cloud | API Key | Fast inference |
| OpenAI | Cloud | API Key | GPT models |
| Claude | Cloud | API Key | Anthropic models |
| Ollama | Local | None | Local models |
| TinyLLM | Local | None | Lightweight models |

### Key Files

```
src/services/
├── AIService.js           # Web platform AI service
├── AIService.desktop.js   # Desktop platform AI service (Tauri)
├── secureStorage.js       # AES-256-GCM encrypted key storage
└── platform.js            # Platform detection & dynamic imports

src/components/
├── AISettingsModal.jsx    # Provider configuration UI
└── completionSource.js    # CodeMirror completion integration

src/utils/
└── aiCompletionService.js # Completion processing logic
```

### Platform Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    React Frontend                        │
├─────────────────────────────────────────────────────────┤
│                    platform.js                           │
│              (Platform Detection Layer)                  │
├─────────────────┬───────────────────────────────────────┤
│   Web Platform  │         Desktop Platform              │
│   AIService.js  │      AIService.desktop.js             │
│                 │              │                         │
│   fetch() API   │      Tauri Commands                   │
│                 │              │                         │
│                 │      ┌───────▼───────┐                │
│                 │      │  Rust Backend │                │
│                 │      │   (lib.rs)    │                │
│                 │      └───────────────┘                │
└─────────────────┴───────────────────────────────────────┘
```

---

## Proposed Provider Architecture

### Unified Provider Interface

```javascript
// src/services/ai/ProviderInterface.js

/**
 * Base interface for all AI providers
 * All providers must implement these methods
 */
export class AIProvider {
  constructor(config) {
    this.name = config.name;
    this.models = config.models || [];
    this.capabilities = config.capabilities || [];
  }

  /**
   * Generate code completion
   * @param {Object} params - Completion parameters
   * @param {string} params.prompt - The code context/prompt
   * @param {string} params.language - Programming language
   * @param {string} params.model - Model identifier
   * @param {Object} params.options - Additional options
   * @returns {Promise<CompletionResult>}
   */
  async complete(params) {
    throw new Error('complete() must be implemented');
  }

  /**
   * Generate code with streaming response
   * @param {Object} params - Same as complete()
   * @param {Function} onChunk - Callback for each chunk
   * @returns {Promise<void>}
   */
  async streamComplete(params, onChunk) {
    throw new Error('streamComplete() must be implemented');
  }

  /**
   * Chat-based code assistance
   * @param {Array} messages - Conversation history
   * @param {Object} options - Chat options
   * @returns {Promise<ChatResult>}
   */
  async chat(messages, options) {
    throw new Error('chat() must be implemented');
  }

  /**
   * Validate provider configuration
   * @returns {Promise<boolean>}
   */
  async validateConfig() {
    throw new Error('validateConfig() must be implemented');
  }

  /**
   * Get available models for this provider
   * @returns {Promise<Array<ModelInfo>>}
   */
  async getModels() {
    return this.models;
  }
}

/**
 * Completion result structure
 */
export class CompletionResult {
  constructor(data) {
    this.text = data.text;           // Generated code
    this.confidence = data.confidence; // 0-1 confidence score
    this.metadata = data.metadata;    // Provider-specific metadata
  }
}
```

### Claude Code Provider

```javascript
// src/services/ai/providers/ClaudeCodeProvider.js

import { AIProvider, CompletionResult } from '../ProviderInterface';

export class ClaudeCodeProvider extends AIProvider {
  constructor(config) {
    super({
      name: 'Claude Code',
      models: [
        { id: 'claude-3-opus', name: 'Claude 3 Opus', context: 200000 },
        { id: 'claude-3-sonnet', name: 'Claude 3 Sonnet', context: 200000 },
        { id: 'claude-3-haiku', name: 'Claude 3 Haiku', context: 200000 },
        { id: 'claude-3-5-sonnet', name: 'Claude 3.5 Sonnet', context: 200000 },
      ],
      capabilities: [
        'completion',      // Inline code completion
        'chat',            // General Q&A assistance
        'refactor',        // Refactor selection
        'explain',         // Explain code/text
        'review',          // Code review
        'convert',         // Convert between formats (JSON/YAML/XML)
        'infer-schema',    // Generate schema from data
        'summarize-logs',  // Log analysis & summarization
        'generate-tests'   // Test skeleton generation
      ]
    });
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl || 'https://api.anthropic.com/v1';
  }

  async complete({ prompt, language, model, options = {} }) {
    const systemPrompt = this.buildSystemPrompt(language, options);

    const response = await this.makeRequest('/messages', {
      model: model || 'claude-3-5-sonnet-20241022',
      max_tokens: options.maxTokens || 2048,
      system: systemPrompt,
      messages: [{ role: 'user', content: prompt }]
    });

    return new CompletionResult({
      text: response.content[0].text,
      confidence: this.calculateConfidence(response),
      metadata: {
        model: response.model,
        usage: response.usage,
        stopReason: response.stop_reason
      }
    });
  }

  async streamComplete({ prompt, language, model, options = {} }, onChunk) {
    const systemPrompt = this.buildSystemPrompt(language, options);

    // Use Tauri streaming command for desktop
    if (window.__TAURI__) {
      return this.streamViaTauri({ prompt, language, model, systemPrompt, options }, onChunk);
    }

    // Web fallback with fetch streaming
    return this.streamViaFetch({ prompt, language, model, systemPrompt, options }, onChunk);
  }

  buildSystemPrompt(language, options) {
    return `You are Claude Code, an expert programming assistant.
Language: ${language}
Task: ${options.task || 'code completion'}
Context: Provide concise, production-ready code.
Format: Return only the code without explanations unless asked.`;
  }

  async makeRequest(endpoint, body) {
    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      throw new Error(`Claude API error: ${response.status}`);
    }

    return response.json();
  }
}
```

### Codex Provider

```javascript
// src/services/ai/providers/CodexProvider.js

import { AIProvider, CompletionResult } from '../ProviderInterface';

export class CodexProvider extends AIProvider {
  constructor(config) {
    super({
      name: 'Codex',
      models: [
        { id: 'gpt-4-turbo', name: 'GPT-4 Turbo', context: 128000 },
        { id: 'gpt-4o', name: 'GPT-4o', context: 128000 },
        { id: 'gpt-4o-mini', name: 'GPT-4o Mini', context: 128000 },
      ],
      capabilities: [
        'completion',      // Inline code completion
        'chat',            // General Q&A assistance
        'refactor',        // Refactor selection
        'explain',         // Explain code/text
        'convert',         // Convert between formats
        'infer-schema',    // Generate schema from data
        'summarize-logs',  // Log analysis & summarization
        'generate-tests'   // Test skeleton generation
      ]
    });
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl || 'https://api.openai.com/v1';
  }

  async complete({ prompt, language, model, options = {} }) {
    const response = await this.makeRequest('/chat/completions', {
      model: model || 'gpt-4o',
      max_tokens: options.maxTokens || 2048,
      messages: [
        { role: 'system', content: this.buildSystemPrompt(language, options) },
        { role: 'user', content: prompt }
      ],
      temperature: options.temperature || 0.2
    });

    return new CompletionResult({
      text: response.choices[0].message.content,
      confidence: this.calculateConfidence(response),
      metadata: {
        model: response.model,
        usage: response.usage,
        finishReason: response.choices[0].finish_reason
      }
    });
  }

  async streamComplete({ prompt, language, model, options = {} }, onChunk) {
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        model: model || 'gpt-4o',
        max_tokens: options.maxTokens || 2048,
        stream: true,
        messages: [
          { role: 'system', content: this.buildSystemPrompt(language, options) },
          { role: 'user', content: prompt }
        ]
      })
    });

    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const chunk = decoder.decode(value);
      const lines = chunk.split('\n').filter(line => line.startsWith('data: '));

      for (const line of lines) {
        const data = line.slice(6);
        if (data === '[DONE]') return;

        try {
          const parsed = JSON.parse(data);
          const content = parsed.choices[0]?.delta?.content;
          if (content) onChunk(content);
        } catch (e) {
          // Skip invalid JSON
        }
      }
    }
  }

  buildSystemPrompt(language, options) {
    return `You are Codex, an expert code completion assistant.
Language: ${language}
Provide concise, efficient code completions.
Follow best practices and modern patterns.`;
  }
}
```

### Provider Manager

```javascript
// src/services/ai/ProviderManager.js

import { ClaudeCodeProvider } from './providers/ClaudeCodeProvider';
import { CodexProvider } from './providers/CodexProvider';
import { OllamaProvider } from './providers/OllamaProvider';
import { secureStorage } from '../secureStorage';

export class ProviderManager {
  constructor() {
    this.providers = new Map();
    this.activeProvider = null;
    this.activeModel = null;
  }

  async initialize() {
    // Load saved configuration
    const config = await this.loadConfig();

    // Register available providers
    if (config.claudeCode?.apiKey) {
      this.registerProvider('claude-code', new ClaudeCodeProvider({
        apiKey: config.claudeCode.apiKey
      }));
    }

    if (config.codex?.apiKey) {
      this.registerProvider('codex', new CodexProvider({
        apiKey: config.codex.apiKey
      }));
    }

    // Always register Ollama (no API key needed)
    this.registerProvider('ollama', new OllamaProvider({
      baseUrl: config.ollama?.baseUrl || 'http://localhost:11434'
    }));

    // Set active provider
    if (config.activeProvider && this.providers.has(config.activeProvider)) {
      this.setActiveProvider(config.activeProvider, config.activeModel);
    }
  }

  registerProvider(id, provider) {
    this.providers.set(id, provider);
  }

  setActiveProvider(providerId, modelId) {
    const provider = this.providers.get(providerId);
    if (!provider) {
      throw new Error(`Provider ${providerId} not found`);
    }
    this.activeProvider = provider;
    this.activeModel = modelId || provider.models[0]?.id;
  }

  async complete(params) {
    if (!this.activeProvider) {
      throw new Error('No active AI provider configured');
    }
    return this.activeProvider.complete({
      ...params,
      model: params.model || this.activeModel
    });
  }

  async streamComplete(params, onChunk) {
    if (!this.activeProvider) {
      throw new Error('No active AI provider configured');
    }
    return this.activeProvider.streamComplete({
      ...params,
      model: params.model || this.activeModel
    }, onChunk);
  }

  getAvailableProviders() {
    return Array.from(this.providers.entries()).map(([id, provider]) => ({
      id,
      name: provider.name,
      models: provider.models,
      capabilities: provider.capabilities
    }));
  }
}

// Singleton instance
export const providerManager = new ProviderManager();
```

---

## AI Actions & Use Cases

Tidy Code provides targeted AI actions designed to enhance productivity for common text and code editing tasks. These actions are accessible via context menu, keyboard shortcuts, or the command palette.

### Supported Actions

| Action | Description | Input | Output |
|--------|-------------|-------|--------|
| **Explain This** | Explain selected code or text | Selection | Explanation panel |
| **Refactor Selection** | Improve/restructure selected code | Selection | Diff view with suggestions |
| **Convert to YAML** | Convert JSON/XML to YAML format | Selection or full document | Converted content |
| **Infer Schema** | Generate JSON Schema or TypeScript types from data | JSON/XML content | Schema definition |
| **Summarize Logs** | Analyze and summarize log files | Log content | Summary with insights |
| **Generate Test Skeleton** | Create test boilerplate for functions/classes | Code selection | Test file content |

---

### Action: Explain This

Provides clear explanations of selected code or text, useful for understanding unfamiliar code or complex logic.

```javascript
// src/services/ai/actions/explainAction.js

export async function explainAction(selection, context) {
  const prompt = buildExplainPrompt(selection, context);

  return providerManager.complete({
    prompt,
    language: context.language,
    options: {
      task: 'explain',
      maxTokens: 1024,
      temperature: 0.3
    }
  });
}

function buildExplainPrompt(selection, context) {
  return `Explain the following ${context.language || 'code'} in clear, concise terms.
Focus on:
- What it does (purpose)
- How it works (mechanism)
- Any notable patterns or techniques used

Code to explain:
\`\`\`${context.language || ''}
${selection}
\`\`\``;
}
```

**UI Integration:**
- Right-click context menu: "AI > Explain This"
- Keyboard shortcut: `Cmd+Shift+E` (macOS) / `Ctrl+Shift+E` (Windows/Linux)
- Output appears in a collapsible panel below the editor

---

### Action: Refactor Selection

Suggests improvements to selected code while preserving functionality.

```javascript
// src/services/ai/actions/refactorAction.js

export async function refactorAction(selection, context, options = {}) {
  const refactorType = options.type || 'general'; // general, performance, readability, modern
  const prompt = buildRefactorPrompt(selection, context, refactorType);

  return providerManager.complete({
    prompt,
    language: context.language,
    options: {
      task: 'refactor',
      maxTokens: 2048,
      temperature: 0.2
    }
  });
}

function buildRefactorPrompt(selection, context, refactorType) {
  const typeInstructions = {
    general: 'Improve code quality, readability, and maintainability.',
    performance: 'Optimize for better performance while maintaining readability.',
    readability: 'Make the code more readable and self-documenting.',
    modern: 'Update to use modern language features and patterns.'
  };

  return `Refactor the following ${context.language} code.
Goal: ${typeInstructions[refactorType]}

Requirements:
- Preserve the original functionality exactly
- Return only the refactored code without explanations
- Use consistent formatting

Original code:
\`\`\`${context.language}
${selection}
\`\`\``;
}
```

**UI Integration:**
- Right-click context menu: "AI > Refactor Selection"
- Sub-menu options: General, Performance, Readability, Modernize
- Output shows in diff view for easy comparison

---

### Action: Convert to YAML

Converts JSON or XML content to YAML format, leveraging Tidy Code's existing format detection.

```javascript
// src/services/ai/actions/convertAction.js

export async function convertToYamlAction(content, context) {
  const sourceFormat = detectFormat(content); // 'json' | 'xml' | 'unknown'

  if (sourceFormat === 'unknown') {
    throw new Error('Unable to detect source format. Content must be valid JSON or XML.');
  }

  const prompt = buildConvertPrompt(content, sourceFormat, 'yaml');

  return providerManager.complete({
    prompt,
    language: 'yaml',
    options: {
      task: 'convert',
      maxTokens: 4096,
      temperature: 0.1 // Low temperature for accurate conversion
    }
  });
}

function buildConvertPrompt(content, sourceFormat, targetFormat) {
  return `Convert the following ${sourceFormat.toUpperCase()} to ${targetFormat.toUpperCase()}.

Requirements:
- Preserve all data exactly
- Use proper ${targetFormat.toUpperCase()} syntax and conventions
- Maintain hierarchical structure
- Return only the converted content, no explanations

Source ${sourceFormat.toUpperCase()}:
\`\`\`${sourceFormat}
${content}
\`\`\``;
}

function detectFormat(content) {
  const trimmed = content.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch (e) {
      return 'unknown';
    }
  }
  if (trimmed.startsWith('<')) {
    return 'xml';
  }
  return 'unknown';
}
```

**Supported Conversions:**
| From | To |
|------|-----|
| JSON | YAML |
| XML | YAML |
| JSON | XML |
| YAML | JSON |

**UI Integration:**
- Right-click context menu: "AI > Convert to..." submenu
- Toolbar button in format actions area
- Opens result in new tab or replaces selection

---

### Action: Infer Schema

Generates JSON Schema or TypeScript type definitions from sample data.

```javascript
// src/services/ai/actions/inferSchemaAction.js

export async function inferSchemaAction(content, context, options = {}) {
  const outputFormat = options.format || 'json-schema'; // 'json-schema' | 'typescript' | 'zod'
  const prompt = buildSchemaPrompt(content, outputFormat);

  return providerManager.complete({
    prompt,
    language: outputFormat === 'typescript' ? 'typescript' : 'json',
    options: {
      task: 'infer-schema',
      maxTokens: 4096,
      temperature: 0.2
    }
  });
}

function buildSchemaPrompt(content, outputFormat) {
  const formatInstructions = {
    'json-schema': `Generate a JSON Schema (draft-07) that validates this data.
Include:
- Appropriate types for all fields
- Required fields array
- Description for complex fields
- Pattern validation for strings where applicable (emails, URLs, dates)`,

    'typescript': `Generate TypeScript type definitions for this data.
Include:
- Interface definitions with proper typing
- Optional fields marked with ?
- JSDoc comments for complex fields
- Export statements`,

    'zod': `Generate Zod schema definitions for this data.
Include:
- Proper Zod validators for each field
- Optional/nullable handling
- Custom error messages where helpful
- Export statement`
  };

  return `Analyze the following data and ${formatInstructions[outputFormat]}

Sample data:
\`\`\`json
${content}
\`\`\`

Return only the schema/types, no explanations.`;
}
```

**Output Format Options:**
- JSON Schema (draft-07)
- TypeScript interfaces
- Zod schemas

**UI Integration:**
- Right-click context menu: "AI > Infer Schema..."
- Dialog to select output format
- Result opens in new tab with appropriate language mode
- Integrates with Structure View panel

---

### Action: Summarize Logs

Analyzes log files to extract key insights, errors, and patterns.

```javascript
// src/services/ai/actions/summarizeLogsAction.js

export async function summarizeLogsAction(content, context, options = {}) {
  const analysisType = options.type || 'general'; // 'general' | 'errors' | 'performance' | 'security'
  const prompt = buildLogSummaryPrompt(content, analysisType);

  return providerManager.complete({
    prompt,
    language: 'markdown',
    options: {
      task: 'summarize-logs',
      maxTokens: 2048,
      temperature: 0.3
    }
  });
}

function buildLogSummaryPrompt(content, analysisType) {
  const analysisInstructions = {
    general: `Provide a comprehensive summary including:
- Time range covered
- Key events and their frequency
- Errors or warnings (with counts)
- Notable patterns or anomalies
- Recommendations if applicable`,

    errors: `Focus on error analysis:
- List all unique errors with occurrence counts
- Identify error patterns and potential root causes
- Highlight critical vs non-critical issues
- Suggest investigation priorities`,

    performance: `Analyze performance indicators:
- Response times and latencies
- Throughput patterns
- Resource utilization hints
- Bottleneck indicators
- Performance degradation patterns`,

    security: `Security-focused analysis:
- Authentication/authorization events
- Suspicious patterns or anomalies
- Failed access attempts
- IP addresses or users of interest
- Potential security concerns`
  };

  return `Analyze the following log content and ${analysisInstructions[analysisType]}

Format your response in clear markdown with sections and bullet points.

Log content:
\`\`\`
${content}
\`\`\``;
}
```

**Analysis Types:**
| Type | Focus |
|------|-------|
| General | Overall summary with key events |
| Errors | Error patterns and root causes |
| Performance | Latency, throughput, bottlenecks |
| Security | Auth events, suspicious activity |

**UI Integration:**
- Right-click context menu: "AI > Summarize Logs..."
- Analysis type selector in dialog
- Results panel with collapsible sections
- Option to copy summary to clipboard

---

### Action: Generate Test Skeleton

Creates test boilerplate for selected functions or classes.

```javascript
// src/services/ai/actions/generateTestAction.js

export async function generateTestAction(content, context, options = {}) {
  const framework = options.framework || detectTestFramework(context);
  const prompt = buildTestPrompt(content, context.language, framework);

  return providerManager.complete({
    prompt,
    language: context.language,
    options: {
      task: 'generate-tests',
      maxTokens: 4096,
      temperature: 0.3
    }
  });
}

function buildTestPrompt(content, language, framework) {
  const frameworkExamples = {
    jest: 'Use Jest syntax with describe/it/expect',
    mocha: 'Use Mocha with Chai assertions',
    vitest: 'Use Vitest syntax (similar to Jest)',
    pytest: 'Use pytest with fixtures and assertions',
    unittest: 'Use Python unittest.TestCase',
    go: 'Use Go testing package with t.Run subtests'
  };

  return `Generate a test skeleton for the following ${language} code.

Framework: ${frameworkExamples[framework] || framework}

Requirements:
- Create test cases for all public functions/methods
- Include happy path and edge case tests
- Add descriptive test names
- Include setup/teardown if needed
- Use appropriate mocking patterns
- Add TODO comments for assertions that need implementation

Code to test:
\`\`\`${language}
${content}
\`\`\`

Return only the test code, properly formatted.`;
}

function detectTestFramework(context) {
  // Auto-detect based on project files or language
  const { language, projectFiles } = context;

  if (projectFiles?.includes('jest.config.js')) return 'jest';
  if (projectFiles?.includes('vitest.config.js')) return 'vitest';
  if (projectFiles?.includes('pytest.ini')) return 'pytest';

  // Language defaults
  const defaults = {
    javascript: 'jest',
    typescript: 'jest',
    python: 'pytest',
    go: 'go',
    rust: 'rust'
  };

  return defaults[language] || 'jest';
}
```

**Supported Frameworks:**
| Language | Frameworks |
|----------|------------|
| JavaScript/TypeScript | Jest, Vitest, Mocha |
| Python | pytest, unittest |
| Go | testing package |
| Rust | built-in tests |

**UI Integration:**
- Right-click context menu: "AI > Generate Tests"
- Framework auto-detection with manual override
- Opens test file in new tab
- Suggests appropriate file name (e.g., `*.test.js`, `*_test.py`)

---

### Action Manager

Centralized action dispatcher for all AI operations.

```javascript
// src/services/ai/ActionManager.js

import { explainAction } from './actions/explainAction';
import { refactorAction } from './actions/refactorAction';
import { convertToYamlAction } from './actions/convertAction';
import { inferSchemaAction } from './actions/inferSchemaAction';
import { summarizeLogsAction } from './actions/summarizeLogsAction';
import { generateTestAction } from './actions/generateTestAction';

export class ActionManager {
  constructor(providerManager) {
    this.providerManager = providerManager;
    this.actions = new Map([
      ['explain', explainAction],
      ['refactor', refactorAction],
      ['convert', convertToYamlAction],
      ['infer-schema', inferSchemaAction],
      ['summarize-logs', summarizeLogsAction],
      ['generate-tests', generateTestAction]
    ]);
  }

  async execute(actionId, content, context, options = {}) {
    const action = this.actions.get(actionId);
    if (!action) {
      throw new Error(`Unknown action: ${actionId}`);
    }

    // Check if provider supports this action
    const capabilities = this.providerManager.activeProvider?.capabilities || [];
    if (!capabilities.includes(actionId)) {
      throw new Error(`Current provider does not support: ${actionId}`);
    }

    return action(content, context, options);
  }

  getAvailableActions() {
    const capabilities = this.providerManager.activeProvider?.capabilities || [];
    return Array.from(this.actions.keys()).filter(id => capabilities.includes(id));
  }
}

export const actionManager = new ActionManager(providerManager);
```

---

## UI Components

### Code Suggestion Panel

The `CodeSuggestionPanel` component provides an interface for viewing and editing AI-generated code suggestions.

```jsx
// src/components/CodeSuggestionPanel.jsx

import React, { useState, useCallback } from 'react';
import { Check, X, Edit2, Copy, RefreshCw } from 'lucide-react';
import CodeMirror from '@uiw/react-codemirror';

export function CodeSuggestionPanel({
  suggestion,
  language,
  onAccept,
  onReject,
  onEdit,
  onRegenerate,
  isLoading
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [editedCode, setEditedCode] = useState(suggestion);

  const handleAccept = useCallback(() => {
    onAccept(isEditing ? editedCode : suggestion);
    setIsEditing(false);
  }, [suggestion, editedCode, isEditing, onAccept]);

  const handleEdit = useCallback(() => {
    setIsEditing(true);
    setEditedCode(suggestion);
  }, [suggestion]);

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(suggestion);
  }, [suggestion]);

  return (
    <div className="suggestion-panel">
      <div className="suggestion-header">
        <span className="suggestion-title">AI Suggestion</span>
        <div className="suggestion-actions">
          <button onClick={handleCopy} title="Copy">
            <Copy size={16} />
          </button>
          <button onClick={handleEdit} title="Edit">
            <Edit2 size={16} />
          </button>
          <button onClick={onRegenerate} title="Regenerate" disabled={isLoading}>
            <RefreshCw size={16} className={isLoading ? 'spinning' : ''} />
          </button>
        </div>
      </div>

      <div className="suggestion-content">
        {isEditing ? (
          <CodeMirror
            value={editedCode}
            onChange={setEditedCode}
            extensions={[getLanguageExtension(language)]}
            theme="dark"
          />
        ) : (
          <CodeMirror
            value={suggestion}
            readOnly
            extensions={[getLanguageExtension(language)]}
            theme="dark"
          />
        )}
      </div>

      <div className="suggestion-footer">
        <button className="btn-reject" onClick={onReject}>
          <X size={16} /> Reject
        </button>
        <button className="btn-accept" onClick={handleAccept}>
          <Check size={16} /> Accept
        </button>
      </div>
    </div>
  );
}
```

### Provider Selection UI

```jsx
// src/components/AIProviderSelector.jsx

import React from 'react';
import { providerManager } from '../services/ai/ProviderManager';

export function AIProviderSelector({ onSelect }) {
  const [providers, setProviders] = useState([]);
  const [selectedProvider, setSelectedProvider] = useState(null);
  const [selectedModel, setSelectedModel] = useState(null);

  useEffect(() => {
    setProviders(providerManager.getAvailableProviders());
  }, []);

  const handleProviderChange = (providerId) => {
    const provider = providers.find(p => p.id === providerId);
    setSelectedProvider(provider);
    setSelectedModel(provider?.models[0]?.id);
  };

  const handleModelChange = (modelId) => {
    setSelectedModel(modelId);
    providerManager.setActiveProvider(selectedProvider.id, modelId);
    onSelect?.({ provider: selectedProvider.id, model: modelId });
  };

  return (
    <div className="ai-provider-selector">
      <div className="selector-group">
        <label>AI Provider</label>
        <select
          value={selectedProvider?.id || ''}
          onChange={(e) => handleProviderChange(e.target.value)}
        >
          <option value="">Select Provider</option>
          {providers.map(p => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>

      {selectedProvider && (
        <div className="selector-group">
          <label>Model</label>
          <select
            value={selectedModel || ''}
            onChange={(e) => handleModelChange(e.target.value)}
          >
            {selectedProvider.models.map(m => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.context.toLocaleString()} tokens)
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
```

### Diff View for Suggestions

```jsx
// src/components/SuggestionDiffView.jsx

import React from 'react';
import { diffLines } from 'diff';

export function SuggestionDiffView({ original, suggested }) {
  const diff = diffLines(original, suggested);

  return (
    <div className="diff-view">
      {diff.map((part, index) => (
        <div
          key={index}
          className={`diff-line ${
            part.added ? 'diff-added' :
            part.removed ? 'diff-removed' :
            'diff-unchanged'
          }`}
        >
          <span className="diff-indicator">
            {part.added ? '+' : part.removed ? '-' : ' '}
          </span>
          <pre>{part.value}</pre>
        </div>
      ))}
    </div>
  );
}
```

### AI Actions Context Menu

```jsx
// src/components/AIActionsMenu.jsx

import React, { useState } from 'react';
import {
  Sparkles,
  MessageSquare,
  RefreshCw,
  FileJson,
  Database,
  FileText,
  TestTube,
  ChevronRight
} from 'lucide-react';
import { actionManager } from '../services/ai/ActionManager';

const AI_ACTIONS = [
  {
    id: 'explain',
    label: 'Explain This',
    icon: MessageSquare,
    shortcut: 'Cmd+Shift+E',
    requiresSelection: true
  },
  {
    id: 'refactor',
    label: 'Refactor Selection',
    icon: RefreshCw,
    shortcut: 'Cmd+Shift+R',
    requiresSelection: true,
    submenu: [
      { id: 'general', label: 'General' },
      { id: 'performance', label: 'Optimize Performance' },
      { id: 'readability', label: 'Improve Readability' },
      { id: 'modern', label: 'Modernize' }
    ]
  },
  {
    id: 'convert',
    label: 'Convert to...',
    icon: FileJson,
    submenu: [
      { id: 'yaml', label: 'YAML' },
      { id: 'json', label: 'JSON' },
      { id: 'xml', label: 'XML' }
    ]
  },
  {
    id: 'infer-schema',
    label: 'Infer Schema',
    icon: Database,
    submenu: [
      { id: 'json-schema', label: 'JSON Schema' },
      { id: 'typescript', label: 'TypeScript Types' },
      { id: 'zod', label: 'Zod Schema' }
    ]
  },
  {
    id: 'summarize-logs',
    label: 'Summarize Logs',
    icon: FileText,
    submenu: [
      { id: 'general', label: 'General Summary' },
      { id: 'errors', label: 'Error Analysis' },
      { id: 'performance', label: 'Performance Analysis' },
      { id: 'security', label: 'Security Analysis' }
    ]
  },
  {
    id: 'generate-tests',
    label: 'Generate Tests',
    icon: TestTube,
    shortcut: 'Cmd+Shift+T',
    requiresSelection: true
  }
];

export function AIActionsMenu({ selection, context, onResult, onClose }) {
  const [loading, setLoading] = useState(null);
  const availableActions = actionManager.getAvailableActions();

  const handleAction = async (actionId, options = {}) => {
    setLoading(actionId);
    try {
      const result = await actionManager.execute(actionId, selection, context, options);
      onResult({ actionId, result, options });
    } catch (error) {
      console.error(`Action ${actionId} failed:`, error);
    } finally {
      setLoading(null);
      onClose?.();
    }
  };

  return (
    <div className="ai-actions-menu">
      <div className="menu-header">
        <Sparkles size={16} />
        <span>AI Actions</span>
      </div>
      <div className="menu-items">
        {AI_ACTIONS.filter(action => availableActions.includes(action.id)).map(action => (
          <AIActionMenuItem
            key={action.id}
            action={action}
            disabled={action.requiresSelection && !selection}
            loading={loading === action.id}
            onSelect={handleAction}
          />
        ))}
      </div>
    </div>
  );
}

function AIActionMenuItem({ action, disabled, loading, onSelect }) {
  const [showSubmenu, setShowSubmenu] = useState(false);
  const Icon = action.icon;

  if (action.submenu) {
    return (
      <div
        className="menu-item has-submenu"
        onMouseEnter={() => setShowSubmenu(true)}
        onMouseLeave={() => setShowSubmenu(false)}
      >
        <Icon size={16} />
        <span>{action.label}</span>
        <ChevronRight size={14} className="submenu-arrow" />
        {showSubmenu && (
          <div className="submenu">
            {action.submenu.map(sub => (
              <button
                key={sub.id}
                className="submenu-item"
                onClick={() => onSelect(action.id, { type: sub.id, format: sub.id })}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <button
      className={`menu-item ${disabled ? 'disabled' : ''}`}
      disabled={disabled || loading}
      onClick={() => onSelect(action.id)}
    >
      {loading ? <RefreshCw size={16} className="spinning" /> : <Icon size={16} />}
      <span>{action.label}</span>
      {action.shortcut && <kbd>{action.shortcut}</kbd>}
    </button>
  );
}
```

### AI Results Panel

```jsx
// src/components/AIResultsPanel.jsx

import React, { useState } from 'react';
import { X, Copy, Check, FileDown, RefreshCw } from 'lucide-react';
import CodeMirror from '@uiw/react-codemirror';
import { SuggestionDiffView } from './SuggestionDiffView';

export function AIResultsPanel({
  actionId,
  result,
  original,
  language,
  onApply,
  onRegenerate,
  onClose,
  isLoading
}) {
  const [copied, setCopied] = useState(false);
  const [viewMode, setViewMode] = useState('result'); // 'result' | 'diff'

  const handleCopy = async () => {
    await navigator.clipboard.writeText(result.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleOpenInNewTab = () => {
    // Dispatch event to open in new tab
    window.dispatchEvent(new CustomEvent('tidycode:open-new-tab', {
      detail: { content: result.text, language }
    }));
  };

  const showDiffView = ['refactor', 'convert'].includes(actionId);

  return (
    <div className="ai-results-panel">
      <div className="panel-header">
        <h3>{getActionTitle(actionId)}</h3>
        <div className="panel-actions">
          {showDiffView && (
            <div className="view-toggle">
              <button
                className={viewMode === 'result' ? 'active' : ''}
                onClick={() => setViewMode('result')}
              >
                Result
              </button>
              <button
                className={viewMode === 'diff' ? 'active' : ''}
                onClick={() => setViewMode('diff')}
              >
                Diff
              </button>
            </div>
          )}
          <button onClick={handleCopy} title="Copy to clipboard">
            {copied ? <Check size={16} /> : <Copy size={16} />}
          </button>
          <button onClick={handleOpenInNewTab} title="Open in new tab">
            <FileDown size={16} />
          </button>
          <button onClick={onRegenerate} disabled={isLoading} title="Regenerate">
            <RefreshCw size={16} className={isLoading ? 'spinning' : ''} />
          </button>
          <button onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="panel-content">
        {viewMode === 'diff' && showDiffView ? (
          <SuggestionDiffView original={original} suggested={result.text} />
        ) : (
          <CodeMirror
            value={result.text}
            readOnly
            extensions={[getLanguageExtension(language)]}
            theme="dark"
          />
        )}
      </div>

      {['refactor', 'convert', 'generate-tests', 'infer-schema'].includes(actionId) && (
        <div className="panel-footer">
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={() => onApply(result.text)}>
            {actionId === 'generate-tests' ? 'Open in New Tab' : 'Apply Changes'}
          </button>
        </div>
      )}
    </div>
  );
}

function getActionTitle(actionId) {
  const titles = {
    'explain': 'Explanation',
    'refactor': 'Refactored Code',
    'convert': 'Converted Content',
    'infer-schema': 'Generated Schema',
    'summarize-logs': 'Log Summary',
    'generate-tests': 'Generated Tests'
  };
  return titles[actionId] || 'AI Result';
}
```

---

## Editor Integration

### Keybindings

| Action | macOS | Windows/Linux |
|--------|-------|---------------|
| Trigger completion | `Cmd+Space` | `Ctrl+Space` |
| Accept suggestion | `Tab` | `Tab` |
| Reject suggestion | `Escape` | `Escape` |
| Next suggestion | `Alt+]` | `Alt+]` |
| Previous suggestion | `Alt+[` | `Alt+[` |
| Open suggestion panel | `Cmd+Shift+Space` | `Ctrl+Shift+Space` |
| **AI Actions** | | |
| Explain This | `Cmd+Shift+E` | `Ctrl+Shift+E` |
| Refactor Selection | `Cmd+Shift+R` | `Ctrl+Shift+R` |
| Generate Tests | `Cmd+Shift+T` | `Ctrl+Shift+T` |
| Open AI Actions Menu | `Cmd+Shift+A` | `Ctrl+Shift+A` |

### CodeMirror Integration

```javascript
// src/services/ai/editorIntegration.js

import { keymap } from '@codemirror/view';
import { Prec } from '@codemirror/state';
import { providerManager } from './ProviderManager';

export function createAICompletionExtension(options = {}) {
  return [
    // Ghost text state field
    ghostTextStateField,

    // Ghost text decoration
    ghostTextDecoration,

    // Keybindings
    Prec.highest(keymap.of([
      {
        key: 'Mod-Space',
        run: (view) => {
          triggerCompletion(view);
          return true;
        }
      },
      {
        key: 'Tab',
        run: (view) => {
          if (hasGhostText(view)) {
            acceptGhostText(view);
            return true;
          }
          return false;
        }
      },
      {
        key: 'Escape',
        run: (view) => {
          if (hasGhostText(view)) {
            clearGhostText(view);
            return true;
          }
          return false;
        }
      }
    ]))
  ];
}

async function triggerCompletion(view) {
  const state = view.state;
  const pos = state.selection.main.head;
  const doc = state.doc.toString();

  // Get context around cursor
  const beforeCursor = doc.slice(Math.max(0, pos - 2000), pos);
  const afterCursor = doc.slice(pos, Math.min(doc.length, pos + 500));

  // Detect language from file extension or content
  const language = detectLanguage(view);

  try {
    const result = await providerManager.complete({
      prompt: buildCompletionPrompt(beforeCursor, afterCursor),
      language,
      options: { task: 'inline-completion' }
    });

    if (result.text) {
      showGhostText(view, pos, result.text);
    }
  } catch (error) {
    console.error('AI completion error:', error);
  }
}
```

---

## Backend Architecture

### Tauri Commands (Rust)

```rust
// src-tauri/src/ai.rs

use serde::{Deserialize, Serialize};
use tauri::Window;

#[derive(Debug, Serialize, Deserialize)]
pub struct CompletionRequest {
    pub provider: String,
    pub model: String,
    pub prompt: String,
    pub language: String,
    pub max_tokens: Option<u32>,
    pub temperature: Option<f32>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct CompletionResponse {
    pub text: String,
    pub model: String,
    pub usage: TokenUsage,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct TokenUsage {
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
    pub total_tokens: u32,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct StreamChunk {
    pub text: String,
    pub done: bool,
}

#[tauri::command]
pub async fn ai_complete(request: CompletionRequest) -> Result<CompletionResponse, String> {
    match request.provider.as_str() {
        "claude-code" => claude_complete(request).await,
        "codex" => openai_complete(request).await,
        "ollama" => ollama_complete(request).await,
        _ => Err(format!("Unknown provider: {}", request.provider)),
    }
}

#[tauri::command]
pub async fn ai_stream_complete(
    window: Window,
    request: CompletionRequest,
) -> Result<(), String> {
    let event_name = format!("ai-stream-{}", uuid::Uuid::new_v4());

    // Spawn streaming task
    tauri::async_runtime::spawn(async move {
        match request.provider.as_str() {
            "claude-code" => {
                stream_claude(&window, &event_name, request).await
            }
            "codex" => {
                stream_openai(&window, &event_name, request).await
            }
            _ => Ok(())
        }
    });

    Ok(())
}

async fn stream_claude(
    window: &Window,
    event_name: &str,
    request: CompletionRequest,
) -> Result<(), String> {
    // Implementation for streaming Claude responses
    // Emits chunks via window.emit(event_name, chunk)
    Ok(())
}
```

### Streaming Flow

```
┌─────────────────────────────────────────────────────────────┐
│                     React Frontend                          │
│  ┌─────────────────────────────────────────────────────┐   │
│  │              CodeSuggestionPanel                     │   │
│  │                     │                                │   │
│  │            onChunk callback                          │   │
│  │                     ▲                                │   │
│  └─────────────────────┼────────────────────────────────┘   │
│                        │                                     │
│            Tauri Event Listener                              │
│            window.listen('ai-stream-xxx')                   │
├────────────────────────┼────────────────────────────────────┤
│                        │                                     │
│            Tauri IPC Layer                                   │
│                        │                                     │
├────────────────────────┼────────────────────────────────────┤
│                        ▼                                     │
│  ┌─────────────────────────────────────────────────────┐   │
│  │              Rust Backend (lib.rs)                   │   │
│  │                     │                                │   │
│  │         window.emit('ai-stream-xxx', chunk)         │   │
│  │                     ▲                                │   │
│  │         ┌───────────┴───────────┐                   │   │
│  │         │   Streaming HTTP      │                   │   │
│  │         │   (reqwest + SSE)     │                   │   │
│  │         └───────────────────────┘                   │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                              │
└──────────────────────────────────────────────────────────────┘
                              │
                              ▼
                    ┌─────────────────┐
                    │   AI Provider   │
                    │   (Claude/GPT)  │
                    └─────────────────┘
```

---

## Implementation Phases

### Phase 1: Foundation
- [ ] Create provider interface and base classes
- [ ] Implement ClaudeCodeProvider
- [ ] Implement CodexProvider
- [ ] Create ProviderManager singleton
- [ ] Update secure storage for multiple API keys

### Phase 2: AI Actions Core
- [ ] Implement ActionManager class
- [ ] Create explainAction implementation
- [ ] Create refactorAction implementation
- [ ] Create convertAction implementation (JSON/XML/YAML)
- [ ] Create inferSchemaAction implementation
- [ ] Create summarizeLogsAction implementation
- [ ] Create generateTestAction implementation
- [ ] Add action-specific prompt templates

### Phase 3: UI Components
- [ ] Build CodeSuggestionPanel component
- [ ] Create AIProviderSelector component
- [ ] Implement SuggestionDiffView
- [ ] Build AIActionsMenu (context menu)
- [ ] Create AIResultsPanel component
- [ ] Add provider settings to AISettingsModal
- [ ] Create suggestion history panel

### Phase 4: Editor Integration
- [ ] Implement ghost text for inline suggestions
- [ ] Add keybinding system for AI actions
- [ ] Create completion trigger logic
- [ ] Build context extraction utilities
- [ ] Integrate context menu with CodeMirror
- [ ] Implement multi-cursor suggestion support

### Phase 5: Backend (Rust/Tauri)
- [ ] Add ai.rs module with Tauri commands
- [ ] Implement streaming for Claude API
- [ ] Implement streaming for OpenAI API
- [ ] Add request caching layer
- [ ] Implement rate limiting

### Phase 6: Polish & Testing
- [ ] Add loading states and animations
- [ ] Implement error handling and retry logic
- [ ] Add usage tracking and analytics
- [ ] Write unit and integration tests
- [ ] Performance optimization
- [ ] Accessibility improvements for AI panels

---

## Configuration

### Environment Variables

```bash
# .env (development)
VITE_CLAUDE_API_KEY=sk-ant-...
VITE_OPENAI_API_KEY=sk-...
VITE_OLLAMA_BASE_URL=http://localhost:11434
```

### User Settings Schema

```json
{
  "ai": {
    "activeProvider": "claude-code",
    "activeModel": "claude-3-5-sonnet-20241022",
    "providers": {
      "claude-code": {
        "enabled": true,
        "defaultModel": "claude-3-5-sonnet-20241022"
      },
      "codex": {
        "enabled": true,
        "defaultModel": "gpt-4o"
      },
      "ollama": {
        "enabled": true,
        "baseUrl": "http://localhost:11434",
        "defaultModel": "codellama"
      }
    },
    "completion": {
      "triggerMode": "manual",
      "debounceMs": 300,
      "maxTokens": 2048,
      "temperature": 0.2
    },
    "ui": {
      "showGhostText": true,
      "showConfidence": true,
      "panelPosition": "right"
    }
  }
}
```

---

## Changelog

| Date | Version | Changes |
|------|---------|---------|
| 2025-01-07 | 0.1.0 | Initial architecture document |
| 2025-01-07 | 0.2.0 | Added AI Actions & Use Cases section with 6 targeted actions: Explain This, Refactor Selection, Convert to YAML, Infer Schema, Summarize Logs, Generate Test Skeleton. Added AIActionsMenu and AIResultsPanel UI components. Updated implementation phases. |

---

## Notes

- API keys are stored using AES-256-GCM encryption via `secureStorage.js`
- Desktop app uses Tauri commands for streaming to avoid CORS issues
- Web version falls back to direct fetch with proper headers
- Ghost text rendering uses CodeMirror decorations for performance
- Consider implementing request caching to reduce API costs

---

## 9. Current assessment: custom LLMs, an AI Assistant app, and skills

Assessment date: 2026-11-23; implementation priorities updated 2026-11-24 following the AI Assistant-first reprioritization. This supersedes the earlier BYOLLM-first delivery order; BYOLLM remains the selected model-access business approach. This section is a proposed implementation plan, not a claim that the three features have shipped. Earlier sections describe historical architecture/proposals; the repository findings below take precedence for this work. No new cloud service, model downloads or executable skill runtime is implied.

### 9.1 Recommendation and product boundary

Build **AI Assistant first**, using existing AI providers/connections, as selected on 2026-11-24. Then deliver BYOLLM connections, shared execution across AI entry points, selected project-folder context, instruction skills, retrieval improvements and separately scoped executable tools. Section 9.6 is the authoritative delivery order. Keep current providers, editor assistance and private/on-device AI working throughout. “Bring your own LLM” initially means connecting the user's existing hosted or local model endpoint; it does not mean training models or loading arbitrary model-weight files inside TidyCode.

AI Assistant should become a peer of Code and API Client in the left navigation, with the same app available on web and desktop. Keep an optional compact Code assistant view, backed by the same conversation state. Skills should first be reviewed reusable instructions/resources, rather than permissions to execute code.

### 9.2 Findings in the current code

| Existing component | Reuse | Gap to address |
| --- | --- | --- |
| `src/services/ai/ProviderInterface.js`, `ProviderManager.js` | Capability-based provider adapters, chat/streaming interfaces and custom registration | Registration is a code-level extension point; there is no general user-managed profile catalog. Active provider/model are mutable global manager state. Snapshot a provider configuration per execution/conversation. |
| `src/services/ai/providers/OpenAIProvider.js` | Configurable base URL and compatible chat/streaming adapter foundation | Existing model assumptions, feature flags and temperature-retry behavior are provider-specific. A custom endpoint must not inherit unverified capabilities or automatic retries. |
| `src/services/AIService.js`, `AIService.desktop.js`, completion/action services | Existing editor actions and desktop/local integration | AI operations use multiple dispatch paths. A custom profile selected for Chat would not automatically work for notes, repairs or API test-data generation. Introduce a shared execution service and migrate incrementally. |
| `src/hooks/useAIChat.js`, `AIChatPanel.jsx` | Conversation controls, streaming, cancellation, context attachment and code-block actions | Chat is currently a side panel coupled to the active editor/tab. Conversations auto-save to localStorage and storage failure is silent. File content is assembled inside the system prompt; compaction is a truncation-based summary. These need explicit storage/context policies. |
| `ProviderManager` privacy guards, `privacyGuard.js`, `inputBudget.js` | Existing scanning and bounded-context work | Custom endpoints need an explicit data-handling classification; a provider name or loopback URL does not establish where inference actually occurs. Apply consistent guards across every AI entry point. |
| `src/services/http/transport.js`, desktop Rust HTTP engine, OS vault infrastructure | Platform detection, validation/cancellation patterns, native network controls and credential-storage patterns | The API Client response transport buffers entire bodies. It is not a drop-in streaming LLM transport. Keep API and LLM credentials/configuration separately scoped. |
| `TidyCode.jsx` navigation and shared client pattern | App navigation, responsive workspace and root-owned state conventions | Chat has no dedicated app route/workspace. Avoid another large feature implemented directly inside this root component. |

No skill registry, package importer, activation policy or skill execution permission model was found in the current AI flow.

### 9.3 Bring your own LLM: proposed first release

Add **AI Settings → Models & connections** with multiple named profiles. Each profile contains an opaque ID, display name, protocol adapter, normalized base URL, model ID, credential reference, optional reviewed headers, context/output budgets, capabilities and data-handling label. Persist connection metadata separately from secrets. Support manual model IDs when model discovery is unavailable. Explicit Test Connection should use synthetic text only, with no conversation/file/API context; explain that the provider may charge for this request.

Start with a defined Chat Completions-compatible subset: text chat, bounded streaming, cancellation and optional model discovery. Provide local-server presets for LM Studio and Ollama while retaining the existing native Ollama adapter. LM Studio documents compatible model/chat endpoints and a configurable local base URL; Ollama explicitly describes partial compatibility. Treat endpoint/model capabilities as a matrix, not universal parity. See [LM Studio compatibility documentation](https://lmstudio.ai/docs/developer/openai-compat) and [Ollama compatibility documentation](https://docs.ollama.com/api/openai-compatibility).

Initial authentication: no auth or Bearer API key, with selected header-based authentication as a bounded extension. Normalize URL joining under the reviewed base path; reject embedded credentials and credential-bearing query strings. Endpoints such as Azure deployment APIs, Anthropic-compatible gateways and proprietary formats need dedicated adapters rather than an arbitrary request-template editor. Defer vision, tools, reasoning controls and structured-output promises until verified for that profile/model.

Desktop should send through a dedicated native LLM streaming bridge using shared HTTP builder/security primitives. Add request-scoped cancellation, bounded UTF-8/SSE decoding across chunk boundaries, backpressure/sequence handling, connection/stall/overall timeouts and sanitized errors. Scope TLS/proxy approval to each connection's origin. Do not repurpose API Client execution history, request persistence or variable resolver as the LLM transport. Browser profiles use fetch only where CORS permits; show an actionable limitation without automatic cloud-proxy fallback.

Keep custom-profile API keys in a UUID-addressed AI-specific keychain namespace on desktop; browser defaults remain session-only unless a separately reviewed encrypted-storage feature is chosen. Do not export credentials or inherit another profile's keys. Changing the endpoint requires credential/destination review. Keep keys in transport headers, never model prompts. Explicitly selected localhost HTTP is useful for local servers; remote HTTP requires a clear opt-in. A loopback server may itself forward requests remotely, so label endpoint locality separately from a claim of on-device inference and never disable privacy guards solely because a URL is localhost.

Every execution captures profile/model/configuration at start. Switching UI selection must not reroute an active stream. No automatic fallback to another model/provider or replay of a failed generation. Unsupported parameters should fail clearly or be disabled based on configured capabilities. Route editor actions, Chat and API AI features through this shared service in stages so their selected profiles behave consistently.

### 9.4 Promote AI Assistant into an app

Add an **AI Assistant** navigation item and a dedicated workspace route (proposed `?tool=assistant`). Use a two-pane workspace: conversation, AI results and composer on the **left**, and shared tabbed file editors on the **right**. Start around 40% conversation / 60% editor, with a draggable divider, remembered proportions and maximize controls. On narrow screens, offer switchable Assistant and Editor views. Conversation history opens in a drawer rather than permanently consuming a third pane. Keep the provider/model selector visible; add active-skill controls when skills ship and attachment/context chips for the initial release. Include New Chat, search/rename/delete, Stop, explicit Retry, export and session-only mode. Show which endpoint/model will receive the message and what context is attached. Keep provider setup one click away from an empty chat.

Extract a root-owned conversation controller/store from `useAIChat`. Both the full workspace and compact Code assistant consume it; opening another app must not duplicate a conversation or send a message. Define whether an active stream continues or is stopped when navigating away, and keep its status discoverable. Prefer continuing until explicit Stop, with app-level status and cancellation ownership. Preserve conversation state across app switches.

Move history to bounded IndexedDB with explicit persistence choice and visible storage failures. Existing localStorage history needs a validated, non-destructive migration: preserve IDs/content, verify the new copy, and only then retire the old copy. Include retention limits and clear/delete controls. Session-only conversations and temporary API response/editor documents must remain outside persistent history unless explicitly saved; attaching a response must not silently turn its secret contents into saved conversation data.

Replace implicit active-editor coupling with a context manifest: selected text, selected files, API request/response/schema excerpts and chosen skill resources, each added explicitly and previewable/removable before Send. Preserve the consented attachment/version for that turn. Keep source content separate from trusted application instructions instead of embedding arbitrary documents as high-priority instructions. Label truncated context and distinguish a generated summary from original evidence; character counts are estimates, not guaranteed token counts or prices.

Reuse Code's editor components, tab behavior and document state. Opening a file in either app must not create a second independently editable copy of that document. The empty editor pane offers Open file and New file; Open folder arrives with project-folder context. AI-generated files open as unsaved drafts. Existing-file edits open for review as a diff, target the intended revision and support Undo. Keep concise explanations/results in the conversation while large generated content opens in an editor tab. Opening a file or switching tabs never implicitly attaches it to the next message; use explicit Add to context and removable, reviewable context chips.

Code/API bridges should be explicit actions such as Ask about selection or Explain response, preparing a draft with reviewed/redacted attachments. They must never auto-send a request, read vault secrets, or attach hidden environment values. Generated code should first open as a temporary editor copy or a reviewed diff; applying changes must target the intended document revision and support Undo. Safe text/code rendering must not execute HTML or embedded links/scripts.

### 9.5 Skills: interoperable instructions first

Use the Agent Skills `SKILL.md` directory format as the import target: YAML metadata plus Markdown instructions, with optional supporting resources. The published format also permits scripts; that does not require this first Tidy Code release to execute them. Track supported versus imported-but-disabled features and disclose limits. Reference: [Agent Skills specification](https://agentskills.io/specification).

Add a Skills library with import/create/edit/preview/enable/disable/remove, provenance and content hash/version. Start with user-selected Markdown/skill folders and bounded local references. Git URL/marketplace installation, dependency installers and remote resource fetching should be later work. Validate required metadata and names; constrain YAML aliases/tags, file count/size, total package bytes and traversal depth. Reject absolute/outside-root references and symlink/path traversal. Archive import, if added, must independently enforce decompressed-size and entry-count limits.

Proposed initial bounds for validation: 256 KiB SKILL.md, 1 MiB per reference and 10 MiB/200 files per package, followed by a smaller per-send context budget. Tune with measured fixtures rather than model context-window assumptions. Show scripts/binaries as unsupported and do not load or execute them. Treat `allowed-tools` as descriptive metadata, never an authorization grant. Imported instructions cannot grant filesystem/network/keychain access or change provider destinations, TLS policy or secret handling.

Users explicitly select skills per conversation using a picker or slash command. Persist selected IDs/hashes when the conversation is saved; prompt before adopting a changed skill version. Assemble app policy, selected instructions, user request and separately labeled reference data deterministically, with preview and budget accounting. Load referenced resources only when selected/needed within the imported package, with no arbitrary machine-file access. Recommendations may suggest skills later, but automatic activation should be opt-in and visible.

Initial built-in instruction packs could cover API review, test-case design, JSON/schema review and code review. They provide workflows and expected output formats, not capabilities to send APIs or run shell commands. Skills can guide plain chat models without native function calling. A future tool runtime must separately enforce capabilities, user approval, sandboxing, cancellation, quotas and audit information outside the model; prompt wording alone cannot prevent malicious instructions. MCP integrations, autonomous API execution and arbitrary scripts require their own design/release gate.

### 9.6 Optimized implementation plan — authoritative priority order

**Release strategy: AI Assistant → BYOLLM → remaining capabilities.** First ship the chat-left/editor-right app using existing provider connections and editor components. Extract only the shared conversation/document state and context controls needed for that working flow. Do not make custom-provider transport, an AWS adapter, folder indexing, skills or sandboxing prerequisites for the workspace. Then add BYOLLM behind the same execution contract and migrate remaining AI entry points incrementally. Preserve existing providers and private AI throughout.

| Priority | Deliverable and implementation boundary | Acceptance criteria / release gate |
| --- | --- | --- |
| P0 — AI Assistant app | Build left-navigation AI Assistant with conversation/results/composer on the left and shared tabbed editors on the right. Use existing AI connections; show selected provider/model and snapshot them per generation. Extract one conversation controller shared with the compact Code assistant. Include resizable/maximizable panes, history drawer, New conversation, Stop/Retry, explicit context selection, Open as draft and reviewed file changes. Provide explicit session-only versus persisted history and a validated non-destructive migration to bounded IndexedDB. | Web and desktop share components. Navigation preserves one conversation, document revisions and a cancellable stream. Selecting another tab does not change attached context. Editing shared files stays consistent across Code and Assistant. Generated drafts do not overwrite files. Session-only content does not leak into persisted history. Narrow layouts, keyboard navigation, storage failures and migration are tested. No new BYOLLM connection is required to use the app with an existing supported provider. |
| P1 — BYOLLM contract and transport | Extend the first app's execution contract with named, immutable connection snapshots: profile ID/version, endpoint, adapter, model, capabilities, credential reference, context manifest and request ID. Build the compatible text-chat subset, browser fetch path and dedicated desktop streaming bridge. Establish mock streaming and local/hosted endpoint fixtures. Define authentication as an independent adapter so supported OAuth/device flows can be added later; initial implementation remains no-auth/Bearer API key. | Split UTF-8/SSE chunks, malformed streams, cancellation, timeout and endpoint/key separation pass. Configuration changes do not reroute active requests. No automatic provider fallback or generation replay. Existing AI Assistant/provider flows remain functional. |
| P2 — BYOLLM settings and first usable connections | Add AI Settings → Models & connections with named profiles, manual model IDs, optional discovery, synthetic Test Connection and capability controls. Integrate profile selection into AI Assistant. Use Ollama/local fixtures first, then a hosted compatible endpoint; Bedrock API-key compatibility is a candidate fixture for supported model/endpoint combinations, with native AWS/SSO integration separately scoped. Keep desktop secrets in the AI-specific OS vault namespace and browser keys session-only. | A user can connect, stream and Stop local/hosted generations in AI Assistant. Test Connection attaches no personal context. Missing model discovery does not block manual IDs. Browser CORS limits have actionable guidance and no hidden cloud relay. Endpoint changes cannot forward another connection's credential. |
| P3 — Shared execution across AI features | Route editor assistance, repairs, notes and API AI actions through the shared service incrementally. Apply the same profile snapshots, explicit context/privacy checks and per-send budgets. Show reported token usage separately from estimates; keep prompts/secrets out of operational logs. | Selected profiles behave consistently across migrated features. Remaining legacy paths are identified rather than implying they use the selected connection. No automatic attachment of active files, API credentials or resolved vault/environment secrets. |
| P4 — Project folders as context | Add explicit folder selection, file-tree preview, exclusions and manual file/excerpt attachments. Build on the context manifest; start with bounded enumeration and local text search, **without embeddings or a vector database**. Keep folder access separate from permission to send content. | Only selected files/excerpts enter the request. Exclusions, source paths, revisions/hashes, truncation and destination are visible before Send. Outside-root paths, symlinks, hidden credential files, binaries and oversized imports are handled safely. Editing a selected file requires a visible refresh/review of its attachment snapshot. |
| P5 — Instruction skills | Add SKILL.md folder import, library, preview/edit, enable/disable/remove, explicit per-conversation activation, provenance and pinned hashes. Reuse the same bounded file reader, context preview and attachment budgeting developed for P4; keep skill resources separate from general project context. | Package traversal/size validation passes. No scripts or dependency installers run. Skills cannot grant tool permissions, change provider destinations, retrieve vault values or read arbitrary machine files. Changed skill versions require review before adoption. |
| P6 — Retrieval improvements, if measurements justify them | Improve local search/ranking and excerpt selection for larger projects. Consider incremental indexing or local embeddings only after measuring relevance, latency and memory. Remote embeddings require separate destination disclosure and explicit opt-in. | Benchmarks show a useful improvement over manual selection/local text search. Indexes obey folder exclusions, removal, refresh and retention rules. No whole-project upload or background model calls merely because a folder was selected. |
| P7 — Executable skills, separately scoped | Start with bounded test-data generation and pure transformations. Add a capability broker, isolated runtime, cancellation, resource limits and execution records before supporting scripts. Evaluate browser and desktop isolation separately; defer arbitrary shell/Python, package installation, unrestricted MCP/tools and registries. | Filesystem/network/secret controls are enforced outside the model. Generated files and edits require review. No process inherits ambient application credentials or unrestricted project access. Adversarial isolation tests pass before execution is enabled. |
| Later — Managed AI | Assess a TidyCode-funded model gateway, allowances/credits and optional sandbox billing only after BYOLLM adoption and measured workload costs. | A separate product decision covers provider arrangements, privacy, authentication, metering, hard spending limits, reconciliation and support costs. No managed inference is implied by the BYOLLM release. |

Suggested module boundaries: `services/ai/profiles/`, `services/ai/transport/`, `services/ai/execution/`, `services/ai/context/`, `services/skills/`; `hooks/useChatWorkspace.js`; `components/ai-assistant/AIAssistantWorkspace.jsx`; connection, folder-context and skill-library dialogs; and `src-tauri/src/ai_transport.rs`. Put logic in these modules rather than expanding `TidyCode.jsx`. Reuse contracts and security primitives; do not turn the API Client's buffered response/history implementation into the LLM streaming service.

The earlier toolbar/menu repair is already completed and is not a prerequisite to reimplement. The first milestone is a usable AI Assistant workspace on existing providers. BYOLLM follows; project-wide indexing, executable skills, model downloads, billing infrastructure and a provider marketplace must not block either milestone.

### 9.7 Business model and provider integration analysis

**Model-access decision: BYOLLM; delivery decision: AI Assistant first, BYOLLM second.** The workspace initially reuses existing provider connections. Custom BYOLLM profiles follow as P1–P2; this changes delivery order without introducing TidyCode-funded inference. Users connect an existing hosted model account or a local model server. Hosted inference is charged by the user's provider according to that account's terms; local inference uses the user's own compute. Any future TidyCode subscription would pay for application features, not imply that TidyCode funds those inference requests. A local address describes the connection destination, not proof that the server performs inference on-device.

The general integration is: selected context and instructions → application execution service → model request → streamed response. Tool-capable workflows add a separate permission-controlled execution loop. One user action can involve multiple model calls, so a request count is not a reliable cost measure. TidyCode must disclose the selected endpoint/model and any additional model calls rather than silently retrying, switching providers or fetching remote resources.

Public competitor documentation checked on **2026-11-24** illustrates why subscriptions and inference costs are separate:

| Product | Published approach | Implication for TidyCode |
| --- | --- | --- |
| Cursor | Supports provider/partner/Cursor-hosted models. Its current plans distinguish included usage of its own models from prepaid third-party usage; legacy plans differ. Public terms separate model API fees and Cursor token fees. | Model routing, product access and inference billing are separate concerns. Do not copy a historical plan price or assume all models are unlimited under a subscription. |
| Devin | Combines model access with an agent execution environment. Self-serve plans use included quotas and on-demand credits; Enterprise uses separately contracted ACUs. | Executable agents may incur sandbox, storage and network costs as well as inference. These need separate limits and accounting if TidyCode eventually funds them. |

Sources: [Cursor models and pricing](https://cursor.com/docs/models-and-pricing), [Cursor pricing policy](https://cursor.com/en-US/terms/pricing), [Cursor BYOK behavior](https://cursor.com/help/models-and-usage/api-keys), [Devin self-serve billing](https://docs.devin.ai/admin/billing/self-serve), [Devin billing overview](https://docs.devin.ai/admin/billing), [Devin execution environment / Outposts](https://developers.cloudflare.com/sandbox/coding-agents/devin/). Product plans change; these links are evidence for this dated assessment, not a promise of future prices or capabilities.

Those public pages do **not** establish either company's confidential upstream discounts, margins, minimum commitments or capacity agreements. Enterprise arrangements can address usage commitments, rates, capacity, service levels and data handling, but no specific private contract terms are assumed here. BYOLLM avoids requiring a TidyCode-funded inference agreement for the first release; supported providers still need compatible APIs and applicable usage/data-handling terms.

For the initial release:

- Keep the user's provider key on the user's device and send requests to the explicitly configured provider endpoint. Do not embed a TidyCode vendor key in the shipped app.
- Do not add an automatic TidyCode inference relay, prepaid model credits or usage-based TidyCode inference billing.
- Show provider-reported usage when available, with clear labels for missing usage. Optional cost estimates need dated/configurable model rates and must not be presented as the provider's final bill or a guaranteed spending cap.
- Give users context/output limits and cancellation. Local caps cannot guarantee an account-level provider spending limit, especially with concurrent requests or delayed reporting; direct users to provider-side controls where supported.
- Separate local metadata/history storage from credentials and from any application subscription entitlement. Redact secrets from diagnostics, exports and logs.

If managed AI is added later, its economics must account for model inference, sandbox compute, retrieval/storage, support and payment costs. It needs an authenticated backend gateway and trustworthy usage ledger with budget reservation, reconciliation and abuse controls. This is deferred work, not hidden scope inside BYOLLM.

### 9.8 Folder context: skill packages versus project folders

**Both are supported by the proposed architecture, with different permissions and lifecycles.**

A skill package contains SKILL.md instructions and bounded supporting templates/examples/references. Import grants access only to the reviewed package. A project folder contains user-selected source code or documentation; selecting it grants permission to enumerate/read within the chosen scope, not to execute its contents or send the entire folder to an LLM. Neither use requires executable skills or a sandbox.

The project-context flow is **Choose folder → Preview files/exclusions → Select files or excerpts → Review context and destination → Send**. Display relative paths, included sizes, attachment versions and budget usage. Freeze the selected context for each execution; do not silently read newly changed content or follow instructions found in project files as application policy. Removing a folder removes its associated context/search data according to the chosen persistence policy.

Browser support should use explicit folder selection through available directory/file picker APIs, with a folder-upload fallback and re-selection when persistent permission is unavailable. Do not imply arbitrary filesystem access. Desktop support should expose a narrow, reviewed directory capability through the native bridge rather than giving the renderer unrestricted filesystem commands. Respect revocation, exclude symlinks/outside-root paths and avoid traversing unselected directories.

Default exclusions include `.env` variants, private keys and credential stores, vault data, `.git`, dependencies, build output and binary files. Honor project ignore rules and allow additional user exclusions. Exclusion overrides require a deliberate selection and still pass context/privacy review. Reading source code is different from executing it: a script may be attached as text if selected, but may not run.

Initial proposed limits, to be tuned with representative fixtures: at most 200 imported text files, 10 MiB total selected content and 1 MiB per file, with an independent smaller per-send context budget derived from the configured model limit and output allowance. Enforce traversal depth/entry limits during enumeration, not after recursively loading the folder. Show skipped paths and reasons; never silently truncate a folder and imply it was fully included. Token counts are exact only when a compatible tokenizer is available; label estimates and keep a safety margin.

Large projects initially use manual selection and bounded local text search. Later retrieval can rank excerpts and incrementally refresh a local index. Embedding a folder is neither required for BYOLLM nor permission to upload it. Remote embedding providers introduce a second data destination and must be separately disclosed/consented; indexes and vectors need retention/deletion rules too.

### 9.9 Sandboxes for executable skills — deferred architecture

Instruction skills have no execution runtime. Their initial protections are import bounds, explicit resource selection, prompt/context separation and the absence of filesystem/network/vault tools. This reduces capabilities but does not make imported instructions trustworthy or eliminate prompt injection.

For future executable skills, place a **capability broker outside the model and runtime** between requested actions and host resources. The sandbox should receive only selected inputs and a temporary workspace, with network disabled by default and explicitly permitted destinations where needed. It must not inherit the app's environment, OS keychain access, authentication cookies or arbitrary filesystem handles. The broker may perform a separately authorized credentialed operation without disclosing the credential to the skill.

Enforce execution time, memory, output bytes, generated file count/size and request/concurrency quotas. Support cancellation/termination and cleanup. Return outputs as previews or diffs; apply only to the reviewed target revision, with Undo. Record skill version, granted capabilities, accessed resource metadata and outcome without recording secret contents.

Browser execution can evaluate a constrained JavaScript/WebAssembly runtime in a worker, but **a Web Worker alone is not a security sandbox**: accessible APIs, network, messaging and persistence must be constrained and adversarially tested. Desktop execution can use a genuinely isolated runtime/process with OS-enforced capabilities; **a child process alone is not isolation**. Do not promise arbitrary shell or Python support until the platform-specific boundary is designed and validated.

The first executable use case should be schema-driven test-data generation or a pure transformation: supply selected text/schema, produce bounded results, and review before applying. It should require no API credentials, project-wide write access, network or dependency installation. Keep provider transport outside this runtime so a skill cannot redirect LLM traffic or obtain provider keys.

### 9.10 AI Assistant P0 — implementation and local validation

Implemented locally after the priority change; this records the current code, not a deployment claim. AI Assistant is a peer of Code and API Client in both navigation layouts, with `?tool=assistant`. Its conversation/results/composer occupy the left pane, and Code's existing tabbed editors occupy the right. The divider is resizable by pointer or keyboard, remembers its proportion, and each pane can be maximized. Narrow layouts switch between conversation and editor. File explorers are optional in Assistant so the initial layout remains two panes.

The workspace and compact AI Chat panel use the same root-owned conversation controller. Code and Assistant use shared documents and keep the editor mounted when switching between those apps, preserving edits and Undo. Connection/model controls reuse existing providers; the selected model is now explicitly passed into provider initialization rather than reverting to that provider's default. Running generations retain their request target, expose status, and remain cancellable after app navigation. No BYOLLM catalog, new inference relay, folder context, skill runtime or billing service is added in this milestone.

File/excerpt context is added explicitly as a frozen, previewable/removable snapshot. Opening another file does not attach it or change the selected snapshot. Earlier message attachments remain inspectable in the transcript. Selected context is serialized as reference data in user messages, rather than trusted system instructions. Context has a bounded character budget; older cloud-conversation turns may be shortened into clearly labeled excerpts or omitted, with a visible notice. This is not semantic summarization or exact token accounting.

New conversations default to session-only. Saving on the device is an explicit choice and includes messages and transmitted context. Saved history uses IndexedDB, capped at 20 conversations and 10 MiB; overflow/storage failures are visible. Legacy localStorage history is validated, copied and read back for verification before its source key is removed. Invalid legacy data is preserved, with session-only chat still available. History supports search, rename, delete, explicit export and new conversations. Export is a transcript text file; it is not a complete archival export of every attachment/version.

Generated code opens as a temporary, unsaved draft excluded from editor-session persistence until saved. Existing-file replacements require a modal diff review and an unchanged target revision; accepted edits are applied as an undoable editor transaction. Generated text/code is rendered without executing supplied HTML or scripts.

Local validation uses deterministic mocked provider responses, not paid inference: `test/ai-assistant.cjs` covers legacy migration, file/excerpt snapshots, selected-model requests, shared edits and Undo across app navigation, reviewed replacements, temporary drafts, opt-in persistence, rename/export, delayed-response cancellation/retry and narrow layouts. `test/ai-assistant-storage.cjs` covers malformed legacy data, size/session bounds and unavailable storage; `test/ai-assistant-context.test.mjs` covers context snapshots and validation. Existing toolbar/menu checks and structured-file regression tests are retained. Live-provider smoke testing with a user's configured connection and native desktop packaging remain release checks; BYOLLM integration remains the next milestone.


Assistant editor toolbar refinement (2026-11-25): keep New, Open, Save, Find and Format visible, with pane-width-responsive icon labels. Move Save As, comparison, conversion/schema generation, file explorer, structure, graph, split and Vim into a portaled More menu. Keep AI/provider controls on the conversation side and account controls in the Assistant app header. Structure and graph start closed in Assistant with independent visibility state, preserving Code's preferences. Validate real actions and menu reachability in narrow editor panes rather than relying on window-width breakpoints.

### 9.11 BYOLLM P1–P2 — initial implementation (2026-11-25)

Implemented locally on top of AI Assistant, using one custom-connection execution path for both its workspace and compact chat surface. This is not a claim of deployment or live-provider certification. AI Settings exposes **Models & connections**, also accessible beside the Assistant connection selector. Users can create, edit, select and delete up to 30 named profiles, use Ollama/LM Studio presets, enter model IDs manually or explicitly discover models. Save is local metadata-only; Test Connection and discovery are separate network actions and save the displayed configuration before running. Test uses only `Reply with OK.` with at most 32 output tokens and can incur a provider charge. No conversation/file context is attached to either operation. Model discovery is optional, so endpoints such as Bedrock-compatible runtimes without `/models` remain usable via manual IDs.

Initial protocol support is the text-only Chat Completions subset at a reviewed base URL plus `/chat/completions`: no-auth or Bearer API key, explicit streaming or JSON response mode, a configurable character input budget and `max_tokens` output budget. No temperature/reasoning/tool/vision parameters are assumed and no parameter errors trigger automatic replay. Adapters requiring different authentication, query parameters, headers or request shapes remain deferred, including native AWS SigV4/SSO and provider-specific OAuth. Localhost URLs are not treated as evidence of on-device inference; the user can record a data-handling declaration, but it does not disable secret scanning.

Metadata is whitelisted, validated and stored without keys. Browser credentials live only in memory and require re-entry after reload. Desktop credentials use a separate `llm.tidycode` OS-vault namespace with UUID references; native requests read them inside Rust rather than returning stored keys to JavaScript. Keys are bound to the reviewed normalized base URL. Replacing a key creates a new credential reference; changing destinations requires re-entry rather than forwarding a previous credential. Metadata write failures preserve the previous connection and attempt cleanup of newly stored keys. Invalid existing metadata is preserved and cannot be overwritten through normal Save. Deleting the active connection leaves an unavailable selection until the user explicitly chooses another; failures and missing keys never fall back to the legacy provider.

Each send captures a frozen profile/version, model, budgets and credential reference (or session key on web). Transcript provenance records only the connection name/ID, revision, model and reviewed destination, with provider-reported token counts when present; keys are excluded from messages/history. At the P1–P2 milestone, other AI entry points retained their existing provider configuration. P3 below extends the selected connection across those paths.

The browser transport uses fetch with omitted cookies, no referrer, no redirects, bounded input/output and explicit cancellation. CORS/mixed-content/network failures explain the limitation without introducing a relay. The dedicated native bridge (`ai_transport.rs`) uses verified TLS, direct networking, no redirects/cookie jar/retries, request-scoped cancellation, and a separate OS-vault reader. Custom CA, proxy and insecure-TLS controls are not included in this first release. The native bridge permits at most four active requests and sends at most one 16 KiB chunk awaiting acknowledgment, enforcing IPC backpressure. Both transports bound responses to 4 MiB; the shared parser bounds generated text, decodes UTF-8 across arbitrary chunk boundaries, handles SSE event boundaries/CRLF and detects malformed or unfinished streams. Browser header/body-stall/overall deadlines are 10/20/120 seconds; native connect/body-stall/overall deadlines use the same respective limits. Cancellation is not a guarantee that a provider has not already charged for work.

Validation: `test/byollm.test.mjs` covers all SSE/UTF-8 split boundaries, nonstreaming JSON, malformed/incomplete/oversized responses, profile validation, credential-free metadata, fetch privacy settings, explicit HTTP failures, cancellation and deadlines. `test/byollm-browser.cjs` exercises named connections, discovery/manual IDs, synthetic-test isolation, streamed replies, no-retry errors, cancellation across app switches, endpoint/key binding, key loss after reload and deletion without fallback. `test/byollm-native.cjs`/its fixture exercise the JavaScript/native IPC contract with a mock OS vault; Rust tests use actual loopback HTTP servers for bytes, endpoint paths, redirects/status errors and acknowledgment backpressure. Existing AI Assistant and API Client checks remain required regressions. Native OS-vault interaction and inference against users' actual local/hosted models remain manual release checks. The desktop app must be rebuilt/restarted to register the new native commands; frontend hot reload alone does not add them.


### 9.12 BYOLLM P3 — shared AI execution (2026-11-25)

The selected custom connection now powers Assistant chat, the six editor actions (Explain, Refactor, Convert, Infer Schema, Summarize Logs and Generate Tests), rich-note and quick-note transformations, AI document repair, and API/.http test-data generation. A shared dispatcher captures the profile revision, destination, model and credential reference at operation start. The selected profile controls input/output budgets; action-specific defaults cannot silently change the model or provider. Missing/deleted connections and missing credentials fail explicitly without falling back to legacy AI. Legacy settings remain available when users explicitly select the existing connection.

All custom requests share text-only validation, character budgets, secret scanning, browser/native transport limits and cancellation. A localhost address or a declared on-device deployment does not bypass secret scanning. Editor result panels show custom connection provenance. Note previews sanitize generated markup, exclude unsolicited remote media and inline styles, and require unchanged source text before accepting. Refactor acceptance also checks the captured tab and source content. Closing a repair or completing a quick note cancels its custom request and prevents a delayed preview from reappearing; legacy operations without transport cancellation can still finish remotely, but dismissed results are not applied.

JSON/XML repairs try local rules first. A failed local attempt never automatically sends content to a custom connection: the error panel offers a named retry. Explicit YAML/TOML AI repair uses the selected connection, respects the rules-only preference, validates the returned document, and opens the existing review flow. API test-data AI mode still requires explicit schema/instruction consent, validates generated data before preview/application, and sends no implicit request credentials or response context. Connection changes clear test-data consent and previews. Rule-based generation remains local.

Validation uses deterministic responses rather than paid inference. `test/shared-ai-execution.test.mjs` checks frozen endpoint/model use across operations, missing-connection refusal, budgets, text/secret guards and cancellation without replay. `test/shared-ai.cjs` runs all six real editor action handlers through the React hook with no legacy provider configured, checks provenance, refuses stale refactor replacements and checks note-preview sanitization. Existing BYOLLM browser, Assistant, toolbar and API test-data checks remain regressions. Actual model quality, live-provider compatibility and packaged desktop OS-vault use remain manual release checks.

Next priority: explicit file/folder context with bounded selection, exclusions and a visible context manifest, followed by declarative skills. Folder contents must not become implicit context merely because a file is selected. Executable skill sandboxes and provider-specific authentication adapters remain separate milestones.

### 9.13 P4 — explicit project context (2026-11-25)

AI Assistant now exposes **Add folder** beside Add file/Add selection. Choosing a folder provides a session-only local file tree; it does not send context, invoke a model, persist folder access, or attach all files. Users preview a UTF-8 file, optionally select a line range, and click **Attach snapshot**. The normal composer shows the attachment, character budget, destination, relative project path, line range, capture time and full-source SHA-256. Transcript attachment details retain that provenance. File changes never silently refresh a snapshot: re-select the folder, review the new content and attach again. Replacing/removing a folder removes its pending project attachments. Already sent messages and opted-in saved conversations retain their context until deleted through history controls.

The picker import is capped at 2,000 files, including excluded entries, with paths constrained to one root and no absolute paths, traversal, backslashes, controls or excessive depth. It uses picker-provided File objects rather than accepting machine paths or following native filesystem links. There is no additional native filesystem traversal/permission bridge in this milestone. Folder-picker availability and OS-specific handling of links must be checked in packaged desktop WebViews; arbitrary native symlink traversal is not implemented. Unsupported directory pickers can still use Code's Open file and Add file/Add selection controls.

Built-in exclusions cover hidden files/folders, `.env` variants, common credential/key/vault files, dependency/build directories and known binary extensions. Root and nested `.gitignore` rules are honored through the `ignore` parser (including negation precedence and excluded parent directories); total ignore-file reads are capped at 64 KiB. Users can add session-only ignore patterns and inspect excluded paths/reasons. Hard safety exclusions cannot be overridden by these patterns. Applying new patterns affects future reads/attachments; existing snapshots remain visible and can be removed separately. Secret scanning at Send remains an additional safeguard, including for custom local endpoints.

Each preview/search read accepts at most 256 KiB of UTF-8 text and rejects NUL/control-bearing or malformed UTF-8 data. Larger files direct users to Code selections instead of silent truncation. Literal case-insensitive local content search respects exclusions, reads at most 5 MiB, returns at most 100 matches and displays limits/skips. The file tree shows at most 300 matching paths at once; path filtering narrows larger selections. No indexing, embeddings, background inference, executable tools or writes are added. Search and import operations are cancellable; selected files remain local until explicitly attached and sent. Project attachments are capped at 20 items and the existing 100,000-character aggregate context ceiling, with the selected connection's smaller budget enforced in the dialog and final request budgeting still authoritative.

Validation: `test/project-context.test.mjs` covers root/path validation, file-count limits, hard exclusions, root/nested ignore rules, negations, UTF-8/binary/size rejection, SHA-256 excerpt provenance, literal search bounds and cancellation. `test/project-context.cjs` uses a real browser directory-picker fixture and mocked inference to verify that folder selection/search make no model requests, only chosen excerpt lines reach Send, unrelated/excluded data stays out, exclusion preferences survive dialog reopening, removal clears pending snapshots, and the dialog fits a narrow viewport. Existing Assistant/BYOLLM/context tests and production build remain required checks. Packaged desktop picker behavior and live-model quality remain manual validation.

Next priority: P5 declarative instruction skills using the bounded context reader. No skill scripts, dependency installation or tool permissions are enabled by project-context support.

### 9.14 P5 — declarative instruction skills (2026-11-25)

The shared Assistant composer now exposes **Skills**, opening a local library. Import a folder with `SKILL.md` at its root, review/edit the name, description, instructions and supporting resource text, then explicitly **Save skill on device**. Saving a package grants no conversation activation and sends nothing. Select the resources to include (none are selected for a new skill), then **Activate for conversation**. The composer previews the pinned instructions/resources, revision and SHA-256 hashes. A small example package is available at `examples/ai-skills/api-review/`.

The initial format accepts optional YAML frontmatter and uses only `name` and `description`. Other frontmatter—including tool, network or permission declarations—has no runtime effect. Skill instructions are advisory user-selected content, separated from ordinary reference-file context and below fixed application policy. Resource paths are literal local package paths; links and referenced files are not fetched or expanded. Scripts, shell/Python execution, dependency installation, arbitrary filesystem access, vault lookups and model-selected destinations are not implemented. Skills apply only to Assistant conversations in this milestone; they do not silently affect editor repairs, notes or API test-data actions.

A library edit creates a new revision/hash while already activated conversations keep their reviewed version. The UI identifies available updates, requiring explicit review/activation to adopt them. Activation pins instructions plus selected resource content with a package hash and a separate activation snapshot hash. Those hashes provide content identity/integrity, not publisher authentication or proof that instructions are safe. Current-turn skill instructions are included once; historical skill bodies remain in the transcript but are omitted from subsequent network requests unless still selected for that turn. Deactivation therefore stops their inclusion in future turns rather than repeatedly resending old instructions through history. Retry retains the original turn snapshot and refuses disabled/unavailable skills without removing the previous transcript on validation failure.

New conversations start without skills. Activation choices are stored with a conversation only when that conversation is explicitly saved; loading a saved conversation restores its pinned enabled skills. The library is separately saved on this device in IndexedDB. Disabling or removing a library item removes its active selection from current/stored conversation choices; previously sent message snapshots remain until their history is deleted. Re-enabling a skill does not automatically activate it. Transcript export records skill names, revisions and hashes; it remains a text transcript rather than a full package/context archive. Library access/storage failure is visible, blocks writes over unreadable data, and blocks sending activated skills until the library can be checked or the user deactivates them.

Package import is bounded to 100 picker-provided files and 512 KiB total (including excluded entries); SKILL.md is at most 32 KiB and each supporting resource at most 64 KiB. The existing safe relative-path/UTF-8 reader rejects traversal, mixed roots, duplicate paths, oversized and non-text input. Hidden files, common credential/key/vault files, dependency/build directories and known binary formats are excluded and reported. Possible credential text in retained metadata/instructions/resources is rejected before library save, with normal request secret scanning still in force. The library permits 30 skills and 2 MiB total; a conversation permits 5 active skills within the shared 100,000-character context ceiling and the connection's smaller final request budget. Imported content never runs and does not modify its source files. Folder access is via the same browser directory-picker boundary as P4; packaged desktop picker behavior remains a manual release check.

Validation: `test/instruction-skills.test.mjs` checks frontmatter/capability handling, package bounds/traversal, exclusions, explicit resource inclusion, immutable versions, hashes, credential rejection, invalid stored snapshots and current-turn prompt separation. `test/instruction-skills.cjs` exercises real folder selection, review/save/activation, resource consent, edited/pinned versions, explicit adoption, new/saved conversations, enable/disable/remove, device library persistence, provenance, no implicit inference calls and narrow layouts using a mocked model. `test/instruction-skills-storage.cjs` verifies quota failures preserve the saved version and corrupt hashes leave the original data intact while writes are blocked. Existing Assistant/BYOLLM/project-context checks and production builds remain regressions. Live model adherence to skill instructions is not guaranteed and requires model-specific quality testing.

Next: P6 begins with relevance/performance measurements for bounded local search, not an automatic embedding service. Executable skills remain P7 and require a separately designed permission broker and sandbox before any code execution is enabled.

### 9.15 P6 — local retrieval measurement baseline (2026-11-28)

P6 now has a reproducible offline benchmark, run with `npm run benchmark:ai:search` (JSON on stdout), or `npm run benchmark:ai:search -- --output report.json`. It uses synthetic picker-provided File objects and the production `prepareProject`, exclusions and bounded `searchProject` implementation. It reads no workspace files, invokes no model, creates no index and changes no production search behavior. The committed [baseline report](validation/project-search-2026-11-28.json) records runtime/platform, five measured iterations after a warm-up, file/byte/match counts, skipped/limited searches, file-level recall/precision at five, reciprocal rank, known no-answer false positives, search/ranking latency and observed heap/RSS deltas.

The 23 cases cover 100-, 1,000- and 1,900-file folders, noisy repeated log matches, code/document competition, exact phrases, a vocabulary mismatch, a known absent answer, hard/ignore exclusions and targets beyond the 100-match or 5 MiB ceilings. Relevance labels identify files, so repeated excerpts cannot inflate relevant-document precision. An offline candidate ranks only existing returned matches by query terms in paths/previews and keeps one excerpt per file. Across the 20 answerable cases, baseline top-five recall is 0.60 and candidate recall is 0.75; mean reciprocal rank is approximately 0.452 versus 0.75. This supports further evaluation of cheap ranking and excerpt diversity, without showing a need for embeddings. Both variants miss the vocabulary-mismatch and search-limit targets. Reranking an already truncated candidate set cannot recover unseen files.

On this run, the slowest per-query p95 search latency is approximately 1.91 ms for 100 files, 9.70 ms for 1,000 files and 17.62 ms for 1,900 files. These are warm Node measurements on synthetic data, not browser/WebView performance claims or release thresholds. Before/after memory deltas cover search plus ranking, exclude fixture/project preparation, are affected by garbage collection, and do not measure peak memory or retained indexing cost. Manual attachment relevance and real-project model quality are not measured. The report preserves per-case data rather than implying those gaps have passed.

Validation: `npm run test:ai:search` checks the existing context safety/budget/cancellation contracts plus metric correctness, stable candidate ordering, excerpt deduplication, nonmutation, exclusions and unrecoverable match/byte/vocabulary gaps. No live service or browser is required for this benchmark. Production build remains a regression check.

Next: evaluate bounded candidate collection and optional ranked excerpts against this baseline on representative projects, with browser/packaged desktop latency and memory checks before exposing a new search mode. Any UI must retain explicit preview/attachment, exclusions, cancellation and the existing budgets. P6 indexing/embeddings remain unimplemented; P7 executable skills still require their separately designed permission broker and sandbox.
