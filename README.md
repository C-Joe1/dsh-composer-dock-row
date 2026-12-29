# dsh-composer-dock-row

共享、不侵入、可横向滚动的 DSH 输入框上方按钮行。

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
```

真实 DSH 中的关键验收点：

- 已开始会话中，按钮行出现在输入卡片上方；空白新会话不显示；
- 与 DSH-Claude-Style 同桌宠时，`.composerStack` 的 top/height 与桌宠 rect 不因按钮行存在或溢出滚动条出现而改变；
- 增加测试按钮直到超出宽度：按钮不压缩、不换行；出现可拖动、键盘可操作的细滚动条；轨道点击与拖动能到达最右端；
- 模式菜单和工作区菜单在溢出行中打开不被裁剪；滚动行时菜单关闭；
- 卸载本插件后两个控件各自回退且仍不推高 `.composerStack`；重新加载后回到同一行且不重复。

## 已知边界与回滚

- 当前支持 DSH Web/Desktop 的 LTR 布局；RTL 未纳入。
- 依赖 DSH 稳定结构：`[data-composer-seat]`、`[data-chain-overlay-fallback="conversation.composer"]` 和 `conversation.input.dock`。如果未来 DSH 改了 composer 结构，行插件会降级为在 slot 内联渲染并输出一次 `console.warn`，按钮仍可用。
- 不修改 DSH 核心或 DSH-Claude-Style；不读取其私有类名。
- 回滚：停用本插件即可自动回到两个控件的独立回退行；完全恢复旧版本则还原两个控件仓库的 `client.js` 并删除本插件。

## License

MIT © 2026 C-Joe1
