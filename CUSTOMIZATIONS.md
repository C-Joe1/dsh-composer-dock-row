# 自定义版本（C-Joe1）

这是由 C-Joe1 维护的独立共享按钮行插件，从自定义版 [dsh-four-modes](https://github.com/C-Joe1/dsh-four-modes) 的 `DockRow` 拆分而来，并解决两个结构性需求：

1. **非侵入布局**：行宿主通过 portal 插入到 `.composerStack` 正前方（同一 `conversation.composer` 包装层内），不改变 `.composerStack` 自身高度与顶边，因此不推动 DSH-Claude-Style 桌宠或其他依赖 stack 顶边的插件；外层 `composerSeat` 仍为按钮行预留正常滚动空间。
2. **溢出仍可用**：单行横向滚动 + 固定底部轨道带内的自定义细滚动条；溢出时自动显示，支持拖动、轨道跳转、键盘、触控板/触摸与 Tab 聚焦滚入，出现/消失不改变行高。

## 契约

- 子 slot：`c-joe1.composer-dock-row.items`（list，session scope）。
- 原生 `conversation.input.dock` 中仅保留 order 5 的隐藏锚点。
- 控件插件按需注册；当前：工作区 `workspace-move` order 10，模式 `four-modes` order 20。
- 不带任何模式或工作区业务逻辑；不包含发布版测试按钮。

## 配套修改

- `dsh-four-modes`：移除旧 `DockRow` 与跨插件全局监听，保留模式按钮与菜单，新增共享 slot 适配器与独立回退行。
- `dsh-workspace-manager`：移除 `window.__dshWorkspaceMoveControl` 与 `dsh:workspace-move-control-changed`，保留菜单与 `POST /dsh-workspace-manager/api/move-session`，新增共享 slot 适配器与独立回退行。

## 版本

- `0.1.0`：首个独立版本；共享行容器、栈外挂载、空态隐藏、溢出滚动条、热加载回退切换。

- `0.2.0`：新增用户自定义按钮与菜单，并在按钮行最右侧提供 `＋` 快捷菜单（快速新增按钮、快速新增菜单、当前窗口内管理面板）。设置页注册到可选 `settings.section`；配置保存在 `dsh-composer-dock-row.custom.v1`；支持插入/替换文本、运行斜杠命令、打开链接、复制文本五类动作；新增校验、导入导出、修订冲突保护与 portal 菜单/确认框/状态提示。
