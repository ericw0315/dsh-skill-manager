# dsh-skills-mcp

[English](README.md) | 中文

DSH Web 的技能与 MCP 管理插件。左侧栏面板列表中的「技能与 MCP」入口会打开一个独立的主区域标签页，用于浏览、预览、创建、安装和删除本机技能，管理 MCP 服务，并从其他 Agent 导入两者。

标题右侧是固定的操作栏，与标题同处一行，按类型分两组，不随左侧选择变化；窄屏时按钮改用短文字，不折行；打开表单或导入页时隐藏：**技能**「创建技能 / 安装技能 / 从其他 Agent 导入技能」，**MCP**「添加 MCP 服务 / 从其他 Agent 导入 MCP 服务」，右侧为「刷新」（同时重新读取技能和 MCP）。左侧来源栏有两个分区标题：「技能」（点击查看全部技能，下面是各技能来源）和「MCP 服务」（显示服务数与运行数）。

## 安装

```sh
dsh plugin --profile web add dsh-skills-mcp
```

需要 DSH 0.4（`>=0.4.0-rc.1 <0.5.0`）。安装后刷新 DSH Web 页面；如果提示需要重启，重启 `dsh web`。

## 入口与页面

- 入口注册在 `sidebar.panellist`，与「上下文洞察」「定时任务」等面板并列，位于上下文洞察之后（order 25）。选中态、折叠提示和「更多」菜单中的固定/收起由侧边栏统一管理。
- 点击入口后，页面注册在根作用域 `main` keyed slot（key `dsh-skills-mcp`），替换对话区域，不显示 Chat/Trajectory 标签。点击侧边栏中的会话或其他面板即可返回。
- 页面没有会话绑定：它读取当前选中的会话来解析项目技能目录；没有会话时只展示和写入用户技能。切换会话会重新加载页面状态。
- 插件卸载或禁用时同时释放入口和页面；只有当前选中的正是本页面时才会切回对话。

来源栏、列表和详情在同一个面板内。来源栏按「类别 → 目录」显示，可折叠；悬停目录可查看完整路径。列表只标出例外状态（被覆盖、无法加载等）。`SKILL.md` 默认渲染为文档，可切换到源码。样式只使用 DSH 主题变量，跟随浅色、深色和皮肤。支持窄屏详情返回，以及焦点在页面内时的 `⌘/Ctrl + K` 搜索、列表内 `↑/↓` 移动、`Esc` 返回。

## 创建与安装技能

页面顶栏提供「创建技能」和「安装技能」。页内表单失败时保留输入，完成后刷新目录并打开新技能详情。

- **创建**：填写 kebab-case 名称（最多 64 字符）、用途描述和 Markdown 指令，生成合法的 `SKILL.md`。
- **本地安装**：填写运行 DSH 的机器上的绝对路径或 `~/` 路径，支持包含 `SKILL.md` 的目录或单个 Markdown 技能文件。目录安装保留脚本权限、参考资料和二进制资源，忽略 `.git`、`node_modules`、`.DS_Store`、`__pycache__`。
- **GitHub 安装**：支持公开仓库、`tree/<版本>/<技能目录>` 和 `blob/<版本>/<技能目录>/SKILL.md` 链接。仓库只有一个技能时可自动定位；有多个技能时指定目录。可覆盖分支、标签或提交。资源固定到同一提交下载，不需要 Git，不执行安装脚本。
- **保存位置**：项目技能写入 `<项目根>/.dsh/skills/<name>/SKILL.md`，用户技能写入 `$DSH_HOME/skills/<name>/SKILL.md`（默认 `~/.dsh/skills/`）。项目保存需要有工作区的会话。
- 不覆盖已有同名技能、目录或文件。正文必须是 UTF-8，包含名称、用途和非空指令；最多 256 个文件、总计 16 MB、单个资源 4 MB、`SKILL.md` 1 MB。不导入符号链接、子模块或特殊文件。
- 安装失败清理本次创建的目录；资源完整写入后才公开 `SKILL.md`，并通知宿主刷新发现。

## 删除 DSH 独立技能

打开 DSH 技能详情，点击「删除技能」，核对名称和完整路径后确认。项目目录和用户目录均支持删除；没有会话时可删除用户技能。目录型技能会连同其中的文件永久删除，单文件技能只删除对应 Markdown 文件；符号链接只移除链接本身。

公共和自定义来源不提供删除入口，接口也会拒绝删除这些来源、指向它们的根目录别名，以及已变化的文件。已加载到对话中的指令不会被删除。

## 发现其他 Agent 的技能

「从其他 Agent 导入技能」打开技能导入页：左侧按 Agent 列出，右侧按位置分节，勾选后批量导入，导入后页面保持打开并刷新状态。技能部分只读扫描 Claude Code（`~/.claude/skills` 及已安装插件的 `skills/`）、Codex（`~/.codex/skills`）、Cursor（`~/.cursor/skills`、内置的 `skills-cursor`）、Gemini CLI、OpenCode、Windsurf、GitHub Copilot 的技能目录；有会话时还扫描当前项目的 `.claude/skills`、`.codex/skills`、`.cursor/skills`、`.gemini/skills`、`.github/skills`。指向 DSH 已有目录（如 `~/.agents/skills`）的目录不会重复扫描，隐藏目录跳过。

- 页面按 Agent 分组：左侧是找到的 Agent（每个只出现一次，显示条目数和可导入数，未找到的列在底部），右侧是所选 Agent 的条目，再按位置分节（用户目录、各插件、内置、当前项目）。同一技能出现在多个 Agent 时会在每个 Agent 下显示，并注明「也在 …」，勾选状态共享；「全选」只作用于当前 Agent。
- 内容相同的技能出现在多处时合并为一个条目；同名但内容不同的版本分别显示并标记「N 个版本」，一次只能选其中一个。
- 状态：可导入、「DSH 已有」（内容相同或指向同一目录）、「DSH 已有同名技能（内容不同）」、无法加载。默认只显示可导入的，可搜索名称、描述和来源。
- 导入时选择保存位置（当前项目需要会话 / 用户全局）和方式：**复制**沿用本地安装流程，生成含脚本与资源的独立副本，符号链接形式安装的技能从其真实目录复制；**链接**在 DSH 技能目录中创建指向真实来源目录的符号链接，跟随来源更新，来源删除后失效。同名冲突、无法加载或包含内部符号链接的技能逐项报告失败，不影响其他项。导入后刷新目录并通知宿主重新发现；其他 Agent 的文件不会被修改。

## MCP 服务

> DSH 0.2.2 起内置 MCP 管理器（`@deepseek-ai/dsh-mcp-manager`）。它管理的服务也会列在这里并显示实时状态，可重新连接，但配置只读；环境变量和请求头只返回名字。本页新增的服务写为独立的 `dsh-mcp-client` 条目，两边的服务名不能重复。

技能和 MCP 在同一个页面：左侧来源栏先列技能来源，下方「MCP 服务」入口显示服务数和运行数；选中后中间列出当前组合中所有 `@deepseek-ai/dsh-mcp-client` 条目，右侧显示状态（运行中 / 已加载但无工具 / 启动中 / 启动失败及原因 / 已停用）、连接配置和该服务注册的工具（`mcp__<名称>__<工具>`）。

- **添加 / 编辑**：填写服务名称（1–32 个字母、数字、`_`、`-`，不可重名），选择本地命令（stdio：命令、每行一个参数、`KEY=VALUE` 环境变量、工作目录）或远程服务（Streamable HTTP：地址、`Name: Value` 请求头），可选单次调用超时。以 `!!js ` 开头的值保存为表达式，例如 `GITHUB_TOKEN=!!js process.env.GITHUB_TOKEN`，令牌不必写入文件；编辑时表达式原样保留，不会被解析成明文。表单未覆盖的字段（如 `reconnect`、`maxInstructionBytes`）在编辑时保留；切换连接方式会移除另一方式的字段。
- **从其他 Agent 导入 MCP 服务**：独立的 MCP 导入页，布局与技能导入相同，只读扫描 Claude Code（`~/.claude.json` 的用户级与当前项目私有配置、当前项目 `.mcp.json`）、Claude Desktop、Cursor（用户级与项目 `.cursor/mcp.json`）、Codex（`~/.codex/config.toml`）、Gemini CLI、VS Code（用户级与项目 `.vscode/mcp.json`）和 Windsurf 的配置。同一服务（相同命令和参数，或相同地址）出现在多处时合并显示并列出来源；已在 DSH 中的服务标记为已导入，SSE 传输标记为不支持。列表只返回名称、命令/地址和环境变量、请求头的**名字**，值不会发送到浏览器。勾选并可修改导入名称后批量导入：导入时在本机重新读取源文件；`${VAR}` / `${VAR:-默认值}` 引用、Codex 的 `env_vars`、`bearer_token_env_var`、`env_http_headers` 转换为 `!!js process.env.…` 表达式，其余值按原文复制（列表中标记「含明文值」）。源中已停用的服务导入后保持停用。源文件不会被修改。
- **启停 / 删除**：停用写入 `disabled: true`；删除需二次确认，移除该条配置并断开连接。
- **写入方式**：新条目以 `- insert:` 块写入当前 Profile 的 `cordis.patch.yml`（id 为 `mcp-<名称>`；顶层 `- id:` 行只能覆盖已存在的条目，Loader 会忽略未知 id），只修改本插件写入的块，其他行和注释保持不变，文件权限保持 600；然后通过 HMR 的 `reconcileProfile` 立即应用（与插件管理相同的路径）。应用失败、或应用后 Loader 中没有出现新条目，都会恢复原文件并报错。0.7.x 曾以顶层行写入、从未生效的 MCP 配置会在列表顶部提示，可一键「修复并加载」（转换为 `insert:` 块，同名重复的移除）。未启用 HMR 时只保存，重启 DSH 后生效，页面会提示。
- 由插件包或其他配置层提供的 MCP 条目只读，可在插件管理中启停。被编辑条目块内的注释不会保留。

## 从 0.5 升级

0.6 移除了技能分组能力：不再有「技能分组」标签页和对话输入框旁的分组选择器，也不再按会话过滤技能加载——所有会话恢复为 DSH 默认的技能发现。原有的 `$DSH_HOME/skill-manager/groups.json` 和 `sessions/` 目录不会被读取或删除，确认不再需要后可手动删除。文件自身的 `disable-model-invocation` / `user-invocable` 设置不受影响。

## 接口

| 路由 | 方法 | 用途 |
| --- | --- | --- |
| `/api/skills-mcp/list` | GET | 技能目录；可选 `sessionId` 提供宿主解析的项目上下文 |
| `/api/skills-mcp/detail` | GET | 按 `source`、`name` 预览正文；可选 `sessionId` |
| `/api/skills-mcp/create` | POST | `scope`、`name`、`description`、`instructions`；项目范围必须有 `sessionId` |
| `/api/skills-mcp/install` | POST | `scope`、`kind`、`source`，GitHub 可选 `directory/ref`；项目范围必须有 `sessionId` |
| `/api/skills-mcp/delete` | POST | 删除 DSH 独立目录中的一个技能，需提交列表中观察到的完整文件身份 |
| `/api/skills-mcp/discover` | GET | 扫描其他 Agent 的技能并与 DSH 目录比对；可选 `sessionId` 以包含项目目录 |
| `/api/skills-mcp/import` | POST | `keys`、`scope`、`mode`（`copy` / `link`）；项目范围必须有 `sessionId`，逐项返回结果 |
| `/api/skills-mcp/mcp/list` | GET | MCP 条目、运行状态、启动错误和工具列表 |
| `/api/skills-mcp/mcp/mutate` | POST | `action`：`create` / `update`（附 `config`）、`enable` / `disable` / `delete`（附 `id`）、`restart`（内置管理器的服务）、`import`（附 `items: [{ key, serverName? }]`，可选 `sessionId`） |
| `/api/skills-mcp/mcp/discover` | GET | 扫描其他 Agent 的 MCP 配置（只返回名称和键名）；可选 `sessionId` 以包含项目级配置 |
| `/api/skills-mcp/health` | GET | 健康检查和路由表 |

路由限制回环 socket、回环 Host 和 HTTP 方法，写入要求同来源 JSON。技能写入请求体最大 2 MB。写入的工作区由宿主解析，不信任浏览器提供的 cwd。创建或安装成功返回 201，同名冲突返回 409；错误使用 `{ ok: false, error }`。

## 开发与验证

```sh
dsh plugin --profile web add link:$(pwd)
npm run check
npm test
# 可选：使用真实 React/jsdom 验证页面表单与删除流程
DSH_SOURCE_ROOT=/absolute/path/to/deepseek-harness npm run test:client-host
```

修改 `lib/client.js` 后刷新页面即可加载；修改宿主路由（`lib/index.js`、`lib/mcp.js` 等）需重启 `dsh web`。

零构建、无新增运行时依赖。`catalog.js` 负责发现，`mcp.js` 负责 MCP 配置读写，`mcp-discover.js` 负责发现其他 Agent 的 MCP，`skill-import.js` 负责导入，`skill-discover.js` 负责发现其他 Agent 的技能，`index.js` 提供路由，`client.js` 使用宿主 React 注册侧边栏入口和主区域页面。
