# Structure Editing

The Structure panel edits JSON, XML, YAML, and TOML alongside the code editor. Changes update the current file in memory; use Save to write them to disk.

## Common Workflow

1. Open a supported file and turn on **Structure**.
2. Hover over a node's row, or move keyboard focus to it, to reveal **Edit**, **Add (+)**, and **Delete (×)**.
3. Enter or review the node's name, type, and content. Confirm deletion in its dialog.
4. Click **Apply** to update and format the document. Added or edited nodes are selected in the structure and editor; collapsed ancestors expand to reveal them.
5. Press **Cmd+Z** on macOS or **Ctrl+Z** on Windows/Linux to undo the change and formatting together. Focus returns to the editor after Apply.

Layout and expand/collapse controls stay in the footer below the tree. Choose an outline aligned with source lines or a compact tree. When several YAML or TOML nodes share a line, the row's selector chooses which node its actions affect. The footer also provides an **Add at document root** control for YAML and TOML.

The root cannot be deleted. Edit its contents instead. Fix syntax errors before using node editing. If the source changes while a dialog is open, close the dialog and reopen the node; Apply refuses to overwrite those newer edits.

## JSON

- **Edit** changes a value and, for object properties, its name.
- **+** on an object or array adds a child. On a scalar value it adds a sibling in the parent object or array.
- **String (plain text)** accepts unquoted text such as `test` and handles JSON escaping automatically.
- **JSON** accepts numbers, booleans, `null`, objects, and arrays. Enter `[]` for an empty array or `{}` for an empty object.
- Selecting an existing object or array under **Nested structure** immediately fills its shape and switches the value type to JSON. Property names and array positions remain; leaf values become `null`. Review or edit the generated value before Apply.
- Duplicate property names and invalid JSON values are rejected.

For example, a template from `{"name":"Alice","details":{"age":30}}` creates:

```json
{
  "name": null,
  "details": {
    "age": null
  }
}
```

Use **+** on the array to append an item before its closing `]`. To add a property after an array, add to its parent object. Content after the document's final closing bracket is invalid JSON.

## XML

- Enter an element name without angle brackets, plus optional attributes such as `id="123"`.
- Choose **Child** to insert inside the selected element or **Sibling** to insert after it. The root can only receive children.
- **Text** escapes XML special characters automatically. **XML** accepts nested elements, comments, CDATA, and other inner markup.
- New empty elements use explicit matching tags, such as `<book></book>`. Adding a child to an existing self-closing element expands it into a paired element automatically.
- **Use nested structure from `<book>`** appears when an existing element in the chosen collection has that exact name and nested children. It fills empty nested elements without copying text or ordinary attributes. Required namespace declarations are retained. XML names are case-sensitive: `book` and `Book` differ.
- Validation rejects malformed XML, duplicate attributes, undeclared namespace prefixes, and unresolved entities. Formatting preserves mixed text, CDATA, comments, entities, and `xml:space` content.

For example, an existing book can supply:

```xml
<book>
  <author></author>
  <title></title>
  <details>
    <edition></edition>
  </details>
</book>
```

## YAML

- Edit mappings, sequences, and scalar values. **Add as** chooses a child or sibling where supported.
- Use **String** for plain text, **YAML** for typed values or nested content, or the literal (`|`) and folded (`>`) multiline string modes.
- Enter an optional anchor name without `&`. In YAML value mode, an alias such as `*defaults` can refer to an existing anchor. Renaming an anchor updates its aliases. Removing an anchor that still has references is blocked.
- Comments, tags, anchors, aliases, merge keys (`<<`), flow collections, and document markers are preserved. Cyclic aliases appear as reference leaves rather than expanding forever.
- Multi-document files keep their separate documents and markers. Edits target the selected document; the root Add control uses the document at the editor cursor.
- Choosing a nested template immediately fills a mapping or sequence with `null` leaf values. Anchors and existing values are not copied; merge references become empty mappings.

A literal string can be entered as plain multiline text in the dialog:

```yaml
description: |
  First line
  Second line
```

YAML block strings cannot be placed directly inside flow collections. Selecting a multiline mode converts containing flow collections to block style as needed while preserving the entered text.

## TOML

- Edit key/value pairs, ordinary arrays, inline tables, tables (`[name]`), and arrays of tables (`[[name]]`). Nested changes stay in the correct table or array entry.
- Names are quoted safely by default: `server.port` is one literal name. Enable **Treat name as a dotted TOML key** to interpret it as a path instead.
- String modes cover basic, literal, multiline basic, and multiline literal strings. TOML value mode accepts arrays, inline tables, booleans, numeric bases/separators, and date/time literals.
- Choose **Table** or **Array of tables** when adding to a block table or the document root. Enter assignments and relative nested section headers; the containing header and full nested paths are generated automatically.
- An array-of-tables group can be renamed as a whole. Edit its individual entries to change their content, or add a sibling/child entry using the group's structure.
- Choosing a nested template fills its contents immediately. TOML has no `null`, so placeholders use empty strings, `0`/`0.0`, `false`, and neutral date/time values. Review these defaults before Apply.
- Comments, numeric representations, string styles, and date/time text are preserved during source edits. Duplicate keys, invalid values, and conflicting table definitions are rejected. An incomplete document can retain a read-only recovered outline until its syntax is fixed.

For example, adding a `server` table with this dialog content:

```toml
port = 8080
[tls]
enabled = true
```

produces:

```toml
[server]
port = 8080
[server.tls]
enabled = true
```

To create an empty array or inline table, use TOML value mode with `[]` or `{}`. To append another record to `[[books]]`, add an entry to that array-of-tables group and optionally select an existing entry as its template.

## AI Assistant (Beta)

AI Assistant is labelled **Beta** in navigation, its workspace header, and Home. Its conversation sits beside files shared with Code. Use **Connections** to choose a model connection, attach context explicitly, and review proposed edits before applying them. Structure-panel edits are direct editor actions and do not require an AI request.
