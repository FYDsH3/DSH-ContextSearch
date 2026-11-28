# DSH-ContextSearch

在 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的对话里按 **Ctrl+F**（macOS 为 **Cmd+F**）搜索当前已加载的上下文。所有命中都会高亮，切换匹配时对话会自动滚动到对应位置并居中。

A Ctrl+F find bar for DeepSeek Harness conversations: it searches the loaded transcript, highlights every match, and scrolls each active match into the middle of the conversation.

![DSH-ContextSearch icon](icon.svg)

## 功能

- **Ctrl+F / Cmd+F** 打开查找栏，Esc 关闭
- 输入即搜索，命中文本全部高亮，当前命中以更深的颜色标出
- **Enter** / **↓** 下一个，**Shift+Enter** / **↑** 上一个，**F3** 继续查找
- 每次切换匹配都会把对话滚动到该匹配并居中，包括输入搜索词时定位到第一个匹配
- **Aa** 切换是否区分大小写
- 在对话里选中文字后按 Ctrl+F，选区会自动成为搜索词
- 命中折叠的工具/思考行时自动展开该行；折叠分组内部的滚动区也会先滚动到匹配
- 搜索时跟随流式输出和新增消息自动更新结果
- 界面跟随宿主主题、明暗模式和中文/英文语言

## 安装

本仓库是一个本地 DSH bundle（不是 npm 发布包）。

1. 克隆或下载本仓库到本地。
2. 打开 DSH 的 **Plugins** 页面，点击 **Add plugin**，选择本目录（含 `package.json` 的目录）。
3. 确认 `DSH-ContextSearch` 已启用。安装后即时生效，无需重启。
4. 打开任意对话，按 **Ctrl+F**。

开发者也可以从 profile 侧安装：把包目录传给 `plugin_manager` 的 `install_bundle`，插件行为 `dsh-context-search`。

## 使用

| 操作 | 按键 |
| --- | --- |
| 打开查找 | `Ctrl+F` / `Cmd+F` |
| 下一个匹配 | `Enter` / `↓` / `F3` |
| 上一个匹配 | `Shift+Enter` / `↑` / `Shift+F3` |
| 区分大小写 | `Aa` 按钮 |
| 关闭并清除高亮 | `Esc` / `×` |

## 实现

- 查找栏注册在 `shell.overlay` 槽位，用宿主 `--dsw-alias-*` 主题变量绘制
- 读取对话滚动容器 `[data-conversation-scroll]` 内 `[data-chat-flow]` 的文本节点，按块合并成一个可搜索字符串，跨行内元素（加粗、行内代码等）也能匹配
- 用 [CSS Custom Highlight API](https://developer.mozilla.org/docs/Web/API/CSS_Custom_Highlight_API) 高亮，不修改宿主 DOM
- 用 `MutationObserver` 跟随流式输出、折叠和消息分页
- 滚动时逐层处理嵌套滚动容器，最后在对话视口中把匹配居中，并避开底部粘性输入框
- 遇到 `hidden="until-found"` 的折叠行会触发 `beforematch` 展开后重新定位

## 限制

- 只搜索当前对话**已加载**的消息；尚未分页加载的更早历史不在结果中
- 不搜索图片、附件内容、输入框草稿和文件内部内容
- 只做纵向滚动；超长代码块内部横向滚动到匹配尚未处理
- 依赖 DSH 的 Web Client 与 Chat 视图；其他视图下仅能搜索其已渲染文本

## 项目结构

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 半部（空实现） |
| `client.js` | Web Client：快捷键、查找、高亮和滚动 |
| `cordis.patch.yml` | 向 Loader 插入 `dsh-context-search` 行 |
| `package.json` | bundle 与 `dsh.client` 声明 |
| `locale/*.json` | 插件管理页的标题与说明（中文/英文） |
| `icon.svg` | 插件图标 |

## 开发

没有构建步骤：`client.js` 直接使用 DSH 的 `window.__ModuleLoader__.load` 模块格式编写，React 从浏览器模块表取得。修改后需要在 Plugins 里禁用再启用插件（或重启 DSH），让新的 Client bundle 重新加载。

---

## English

DSH-ContextSearch adds a browser-style find bar to DeepSeek Harness conversations. It searches the currently loaded transcript (not unloaded history), highlights every match with the CSS Custom Highlight API without touching host DOM, and centers each active match in the conversation scrollport, including matches inside collapsed tool or reasoning rows and nested scroll containers. Install it as a local bundle through **Plugins → Add plugin**, then press `Ctrl+F` (`Cmd+F` on macOS) in any conversation.
