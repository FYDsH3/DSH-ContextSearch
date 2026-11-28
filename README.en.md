# DSH-ContextSearch

English | [中文](README.md)

[![Validate](https://github.com/FYDsH3/DSH-ContextSearch/actions/workflows/validate.yml/badge.svg)](https://github.com/FYDsH3/DSH-ContextSearch/actions/workflows/validate.yml)

A **Ctrl+F** (macOS: **Cmd+F**) find bar for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) conversations. It searches the loaded transcript, highlights every match, and scrolls each active match to the middle of the conversation.

![DSH-ContextSearch icon](icon.svg)

## Features

- **Ctrl+F / Cmd+F** opens the find bar; Escape closes it
- Search as you type; every match is highlighted and the active match uses a stronger color
- **Enter** / **↓** for the next match, **Shift+Enter** / **↑** for the previous one, **F3** to repeat
- Every active match scrolls the conversation to its position and centers it, including the first match while typing
- **Aa** toggles case-sensitive matching
- Select text in the transcript and press Ctrl+F to search the selection
- A match inside a collapsed tool or reasoning row expands that row; nested capped group scrollers move to the match first
- Results follow streaming output and newly loaded messages
- The bar follows the host theme, light/dark mode, and the active Chinese or English locale

## Install

This repository is a local DSH bundle, not an npm package.

1. Clone or download this repository.
2. In DSH, open **Plugins** and choose **Add plugin**, then select this directory (the one containing `package.json`).
3. Make sure `DSH-ContextSearch` is enabled. It becomes available immediately; no restart is needed.
4. Open any conversation and press **Ctrl+F**.

Developers can also install the package directory through `plugin_manager` `install_bundle`; the bundle row is `dsh-context-search`.

## Usage

| Action | Keys |
| --- | --- |
| Open find | `Ctrl+F` / `Cmd+F` |
| Next match | `Enter` / `↓` / `F3` |
| Previous match | `Shift+Enter` / `↑` / `Shift+F3` |
| Match case | `Aa` button |
| Close and clear highlights | `Esc` / `×` |

## How it works

- The find bar registers in the `shell.overlay` slot and paints with the host `--dsw-alias-*` theme variables
- It reads the text nodes under `[data-chat-flow]` inside `[data-conversation-scroll]`, joins them into one searchable string per block, and therefore matches across inline elements such as bold text and inline code
- Matches are highlighted with the [CSS Custom Highlight API](https://developer.mozilla.org/docs/Web/API/CSS_Custom_Highlight_API) without modifying host DOM
- A `MutationObserver` follows streaming output, folding, and message paging
- Scrolling walks nested scroll containers, then centers the match in the conversation viewport above the sticky composer
- Collapsed `hidden="until-found"` rows are expanded through `beforematch`, then measured again

## Limitations

- Only messages already **loaded** in the current conversation are searched; older history that has not been paged in is not included
- Images, attachment contents, composer drafts, and file contents are not searched
- Only vertical scrolling is handled; horizontally scrolled code blocks are not moved to the match
- The plugin depends on the DSH Web Client and the Chat view; other views only expose their currently rendered text

## Project layout

| File | Purpose |
| --- | --- |
| `index.js` | Host half (empty) |
| `client.js` | Web Client: shortcut, search, highlights, scrolling |
| `cordis.patch.yml` | Inserts the `dsh-context-search` Loader row |
| `package.json` | Bundle and `dsh.client` declarations |
| `locale/*.json` | Plugin Manager title and description (Chinese/English) |
| `icon.svg` | Plugin icon |
| `scripts/validate.mjs` | Dependency-free repository validation shared by CI and local runs |
| `.github/workflows/validate.yml` | GitHub Actions validation workflow |

## Development

There is no build step: `client.js` is written directly in DSH's `window.__ModuleLoader__.load` module format, and React comes from the browser module table. After editing, disable and re-enable the plugin in Plugins (or restart DSH) so the new Client bundle loads.

Local validation:

```sh
npm run validate
```

The checks cover the package name and `dsh.bundle` / `dsh.client` declarations, exports and files, the patch row, locale files, the Client module id, platform module dependencies, JavaScript syntax, icon constraints, both READMEs, the LICENSE, and stale identifiers.

## License

[MIT](LICENSE) © 2026 FYDsH3
