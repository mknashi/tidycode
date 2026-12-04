# Tidy Code

A powerful, feature-rich text editor built with React and Vite.

## Features

- **Multi-tab editing** with drag-and-drop reordering
- **JSON/XML/YAML/TOML formatting** with syntax validation and error detection
- **CSV editing** with preview and column management
- **Auto-pairing** for brackets, quotes, and XML tags
- **Find & Replace** with undo support
- **Editable structure panel** for JSON, XML, YAML, and TOML: hover or focus a node to edit, add, or delete it
- **Nested structure templates** with editable previews, automatic formatting and selection, and one-step undo
- **Format-specific editing** for XML attributes and closing tags, YAML anchors and multiline strings, and TOML tables, arrays of tables, and typed values
- **AI Assistant (Beta)** with a conversation beside shared files, model connections, explicit context, and change review
- **Dark/Light themes**
- **Notes & Todo lists** integrated panels

## Structure Editing

Open a JSON, XML, YAML, or TOML file and show **Structure**. Hover over a row or move keyboard focus to it to reveal **Edit**, **Add**, and **Delete**. Review the dialog and click **Apply** to update and format the editor. Added and edited nodes are selected automatically. **Cmd/Ctrl+Z** undoes the change and formatting together.

See the [structure editing guide](docs/STRUCTURE_EDITING.md) for nested templates, adding children and siblings, and format-specific examples. The in-app Help and [public documentation](https://www.tidycode.ai/docs/) also describe these workflows.

## AI Assistant (Beta)

Open **AI Assistant** to work with a conversation beside the same files available in Code. Use **Connections** to choose a model connection, add file or project context explicitly, and review proposed edits before applying them. The navigation, workspace header, and Home entry point label this feature **Beta**.

## Getting Started

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

## Technologies

- React 18
- Vite
- Tailwind CSS
- Lucide React (icons)
