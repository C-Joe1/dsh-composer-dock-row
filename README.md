# dsh-composer-dock-row

共享、不侵入、可横向滚动的 DSH 输入框上方按钮行，支持插件注册控件，也支持用户自己快速添加按钮和菜单。

其他插件不再各自往输入框上方塞一行，也不需要互相读取全局变量：它们把按钮/菜单注册到这个插件声明的子 slot 中，行容器统一负责位置、单行布局、空白会话隐藏和溢出滚动。

## 为什么需要它

原生 `conversation.input.dock` 的每个注册项都会直接成为 `.composerStack` 的 flex 子项。多个插件各注册一项会变成上下多行；同时增加 `.composerStack` 高度会把 DSH-Claude-Style 的桌宠向上推，因为桌宠是相对 `.composerStack` 顶边绝对定位的（`bottom: calc(100% - 4px)`）。

本插件把行容器挂到 `.composerStack` 外面：

- 原生 slot 中只保留一个 `display:none` 的锚点；
- 实际的行宿主 `.dshcc-row` 通过 portal 挂载在同一个 `data-chain-overlay-fallback="conversation.composer"` 包装层内、`.composerStack` 正前方；
- 外层 `composerSeat` 正常向上增长，滚动区域为按钮行留出空间；
- `.composerStack` 的高度和顶边不变，输入卡片和挂在它顶边的桌宠都不会移动。

## 结构与契约

- 原生 slot：`conversation.input.dock`（order 5，不可见锚点）
- 子 slot：`c-joe1.composer-dock-row.items`，`kind: 'list'`，`scope: 'session'`
- 控件插件通过 `ctx.slots.inject('c-joe1.composer-dock-row.items', ...)` 注册：
  - 工作区按钮：id `workspace-move`，order 10
  - 模式按钮：id `four-modes`，order 20

子控件契约：

1. 根节点设置 `flex: 0 0 auto`，不设 `width: 100%`，不换行；标签过长在控件内部做 ellipsis。
2. 菜单、弹层、Tooltip 必须 portal 到 `document.body`；横向滚动视口会裁剪普通后代浮层。
3. 菜单打开时，如果行横向滚动、会话滚动或窗口缩放导致按钮位置变化，菜单应关闭或重新定位。
4. 控件随时可能返回 `null`（例如空白会话或尚未加载完成）；行插件会自动隐藏空行，不占高度。
5. 不要依赖行容器或其他控件插件的私有 CSS；样式按自己的类名命名空间隔离。

## 布局与溢出

- 行外框固定高 38px：32px 按钮区 + 6px 底部滚动条轨道带；底部再加 5px margin，与原先 11px 视觉间距一致。
- 单行 `flex-wrap: nowrap`；按钮不被压缩、不换行、不隐藏。
- 溢出由 `scrollWidth > clientWidth` 自动检测；只有溢出时显示 4px 轨道和滑块，出现/消失不改变行高，因此没有布局跳动。
- 滚动条是自定义 overlay 轨道，但保留原生滚动：触控板横向滑动、`Shift+滚轮`、触摸拖动、Tab 聚焦时自动滚入视野。
- 不劫持普通垂直滚轮，鼠标停在行上仍可滚动会话。
- 支持鼠标/指针拖动滑块、点击轨道跳转、轨道键盘 ←/→（40px）、Home/End。
- 轨道带 `role="scrollbar"`、`aria-orientation="horizontal"`、`aria-controls` 和 `aria-valuemin/max/now`；溢出时 `tabIndex=0`，不溢出时 `-1`。
- 使用 `ResizeObserver`、`MutationObserver`、`scroll` 和 `document.fonts.ready` 自动更新；控件增删、标签变化或窗口缩放后无需手动刷新。

## 与旧插件的关系

如果未安装/未启用本插件，[dsh-four-modes](https://github.com/C-Joe1/dsh-four-modes) 和 [dsh-workspace-manager](https://github.com/C-Joe1/dsh-workspace-manager) 的 C-Joe1 自定义版本会自动回退到各自的单控件栈外宿主：

- 各自只显示自己的按钮；
- 仍不改变 `.composerStack` 高度，也不移动桌宠；
- 本插件加载后自动合并为同一行，卸载后自动回到独立回退。

两个控件不再设置 `window.__dshWorkspaceMoveControl` 或派发 `dsh:workspace-move-control-changed`。

## 用户自定义按钮与菜单

除了让插件作者通过子 slot 注册 React 控件，普通用户也可以在 **设置 → 输入框工具栏** 中配置自己的按钮和菜单，无需写代码。

- 打开 DSH 设置，进入「输入框工具栏」页面；没有设置面板的旧版本 DSH 仍会保留原有共享按钮行，只是不显示配置页。
- 点击「新增按钮」或「新增菜单」，填写名称、可选图标、提示文字，并选择动作。
- 菜单是平面的一层菜单，每个菜单项可以有自己的说明、图标和动作。
- 用上移/下移排序，用复选框启用或停用；编辑期间可以「保存更改」立即应用，或「放弃修改」恢复上次保存的配置。
- 支持导出/导入 JSON 以及恢复默认。导入会先校验，修改只有在点击保存后才生效。
- 可设置自定义分组显示在第三方插件按钮「之后」（默认）或「之前」，不会改变第三方插件内部的 order。
- 按钮行最右侧固定有一个 `＋` 快捷按钮（所有按钮与自定义项之后）：点击弹出一个轻量菜单，可直接选择「新增按钮」「新增菜单」或「管理全部项目…」。
  - 「新增按钮」弹出快速表单：名称、图标、动作，保存后立即加入按钮行。
  - 「新增菜单」弹出快速表单：菜单名称和各菜单项，保存后立即加入按钮行。
  - 「管理全部项目…」在当前窗口弹出管理面板，提供排序、编辑、启用/停用、导入导出等完整操作，不需要先打开设置页。
  - 空白会话仍隐藏整行。

### 支持的动作

| 动作 | 说明 |
| --- | --- |
| 插入文本（光标处） | 通过输入框公开的 `captureInsertion()` + `insertText()` 插入固定文本，保留已有文字和引用 chip |
| 替换输入框内容 | 用固定文本替换整个草稿；草稿非空时会先弹出确认框 |
| 运行斜杠命令 | 运行固定的单行 `/...` 命令，例如 `/compact`；草稿非空或输入框不在可编辑阶段时禁用 |
| 打开链接 | 只允许 `http` / `https`，在新窗口打开；保存和执行时都会校验 |
| 复制文本 | 写入系统剪贴板 |

第一版不执行任意 JavaScript、Shell 或 HTTP 请求，也不会自动发送普通文本。需要复杂交互的插件继续使用 `c-joe1.composer-dock-row.items` 子 slot。

### 实用示例

不知道先加什么？下面是几种成本很低、但日常很省操作的定义方式。点击按钮行最右侧的 `＋` →「新增按钮」/「新增菜单」，照着重填即可；示例里的名称、提示词和链接都可以换成自己的。

#### 1. 一键插入审查或总结提示词

适合写代码时反复使用同一段开场白，不想每次重新打字。

- **按钮名称**：代码审查
- **图标**：文档
- **动作**：插入文本（光标处）
- **文本内容**：

```text
请审查当前工作区的改动：先列出严重问题，再说明潜在风险，最后补充缺失的测试。
```

点击后提示词只插入输入框光标处，不会覆盖已有草稿，也不会自动发送；确认或补充后再回车。也可以做一个「总结进度」按钮，插入：

```text
请用三段总结当前进展：已完成、验证结果、下一步。
```

#### 2. 把常用斜杠命令收进「会话工具」菜单

菜单比一排按钮更省空间，适合放不常点但需要时很急的命令。

- **菜单名称**：会话工具
- **菜单项示例**：
  - 压缩对话 → 运行斜杠命令 `/compact`
  - 选择模型 → 运行斜杠命令 `/model`
  - 下一模式 → 运行斜杠命令 `/mode next`（需要安装 [dsh-four-modes](https://github.com/C-Joe1/dsh-four-modes)）

斜杠命令要求输入框草稿为空；如果正在写字，对应菜单项会显示为不可用，避免误覆盖内容。

#### 3. 项目快捷入口菜单

把当前项目常用的外部页面集中在一个菜单里，比开书签或复制链接更快。

- **菜单名称**：项目入口
- **菜单项示例**：
  - 打开仓库 → 打开链接 `https://github.com/example/project`
  - 查看接口文档 → 打开链接 `https://docs.example.com/api`
  - 打开需求看板 → 打开链接 `https://example.atlassian.net/browse/PROJ`

打开链接动作只接受 `http` / `https` 地址，并会在新窗口打开。

#### 4. 复制测试命令或提交模板

适合经常需要把同一段命令贴到终端，或者重复填写固定格式的提交说明。

- **按钮名称**：复制测试命令 → 动作：复制文本 → `npm test`
- **按钮名称**：复制提交模板 → 动作：复制文本 →

```text
fix(scope): 简要说明问题
```

点击后直接写入系统剪贴板，不需要选中任何输入框内容。

#### 5. 「写作」菜单快速切换表达要求

把几种常用写作指令做成菜单项，按场景挑一个插入，再附上正文。

| 菜单项 | 插入的提示词 |
| --- | --- |
| 精简表达 | 请把下面内容压缩到原来一半，保留事实和数字，去掉重复表达： |
| 正式回复 | 请把下面内容改写为简洁、专业、礼貌的正式回复： |
| 英文版本 | 请把下面内容翻译成自然、准确的英文，保持原有结构和术语： |

这些文本都使用「插入文本（光标处）」，因此可以先写草稿，再在合适位置插入要求，不必重新组织已有内容。

#### 6. 一键替换为空白草稿上的完整提问

如果某些问题总是从固定模板开始，可以建一个「启动代码任务」按钮：

- **动作**：替换输入框内容
- **文本内容**：

```text
请先阅读相关文件，分析问题根因，然后直接给出修改方案并运行测试。
```

当前输入框已有内容时，会先弹出确认框再替换；确认框可以取消，适合从空白会话快速开始。

> 提示：插入/替换文本都不会自动发送消息；运行斜杠命令只执行 DSH 已注册的命令；打开链接和复制文本不会改变会话内容。

### 存储与模型

配置保存在浏览器本地存储的 `dsh-composer-dock-row.custom.v1` 键中，不新增 Host 路由：

```json
{
  "version": 1,
  "rev": 3,
  "customPlacement": "after",
  "items": [
    {
      "id": "review",
      "type": "button",
      "label": "代码审查",
      "icon": "note",
      "enabled": true,
      "action": { "type": "insert-text", "text": "请审查当前改动" }
    },
    {
      "id": "tools",
      "type": "menu",
      "label": "快捷工具",
      "items": [
        {
          "id": "compact",
          "label": "压缩对话",
          "enabled": true,
          "action": { "type": "run-command", "command": "/compact" }
        }
      ]
    }
  ]
}
```

- 上限：32 个顶层条目、每个菜单 16 项、名称 32 字符、说明/提示 120 字符、文本 8000 字符、URL 2048 字符、命令 300 字符、配置 128 KB。
- 同源标签页通过 `storage` 事件同步；保存会检查 `rev`，发现其他窗口已修改时提示重新载入，不静默覆盖。
- 本地 JSON 损坏或版本不支持时，自定义项回退为空，其他插件按钮继续显示；设置页会提示问题，保存有效配置或恢复默认后覆盖损坏内容。
- 菜单内容更新、切换会话、滚动按钮行/会话、窗口缩放、点击外部或按 Escape 时自动关闭；菜单通过 portal 挂到 `document.body`，不受横向滚动容器裁剪。
- 动作执行通过 session-scope slot 的标准 `inputActions` / `useInput` props 完成；错误和成功提示使用不占布局的 portal toast。

## 安装

```sh
dsh plugin --profile desktop add github:C-Joe1/dsh-composer-dock-row
```

本地开发可以链接目录，修改 `client.js` 后刷新 DSH 页面或等待 HMR：

```sh
dsh plugin --profile desktop add link:D:/path/to/dsh-composer-dock-row
```

配套控件已安装或可一并安装：

```sh
dsh plugin --profile desktop add github:C-Joe1/dsh-four-modes
dsh plugin --profile desktop add github:C-Joe1/dsh-workspace-manager
```

## 验证

```sh
node --check client.js
node test/row.test.mjs
node test/custom.test.mjs
```

真实 DSH 中的关键验收点：

- 已开始会话中，按钮行出现在输入卡片上方；空白新会话不显示；
- 与 DSH-Claude-Style 同桌宠时，`.composerStack` 的 top/height 与桌宠 rect 不因按钮行存在或溢出滚动条出现而改变；
- 增加测试按钮直到超出宽度：按钮不压缩、不换行；出现可拖动、键盘可操作的细滚动条；轨道点击与拖动能到达最右端；
- 模式菜单和工作区菜单在溢出行中打开不被裁剪；滚动行时菜单关闭；
- 卸载本插件后两个控件各自回退且仍不推高 `.composerStack`；重新加载后回到同一行且不重复。
- 已开始会话的行最右侧出现 `＋`；点击后弹出快速菜单；可选择新增按钮/菜单并在表单保存后立即看到新条目；「管理全部项目…」可打开管理面板；空白会话不显示该按钮。
- 设置页新增、编辑、复制、删除、排序、启用/停用条目；保存后当前会话立即出现自定义按钮。
- 插入动作在已有草稿中保留文字与引用；替换动作先确认；草稿非空时命令动作禁用；非法链接不可保存。
- 刷新页面或重启后配置保留；导出/导入 round-trip 正常；其他标签页修改触发冲突提示。
- 自定义菜单可在溢出行中打开，不被裁剪，滚动或 Escape 时关闭。

## 已知边界与回滚

- 当前支持 DSH Web/Desktop 的 LTR 布局；RTL 未纳入。
- 依赖 DSH 稳定结构：`[data-composer-seat]`、`[data-chain-overlay-fallback="conversation.composer"]` 和 `conversation.input.dock`。如果未来 DSH 改了 composer 结构，行插件会降级为在 slot 内联渲染并输出一次 `console.warn`，按钮仍可用。
- 不修改 DSH 核心或 DSH-Claude-Style；不读取其私有类名。
- 回滚：停用本插件即可自动回到两个控件的独立回退行；完全恢复旧版本则还原两个控件仓库的 `client.js` 并删除本插件。

## License

MIT © 2026 C-Joe1
