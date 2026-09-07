# dsh-skill-manager

[English](README.md) | 中文

DSH Web 的本地技能管理插件。在侧边栏「新会话」与工作区浏览区之间提供「技能管理」入口，按当前会话浏览、选择技能。

## 会话隔离

从 0.4.0 开始，所有分组操作只作用于当前会话，不再修改 `SKILL.md`。

- 打开一个会话，再打开「技能管理」。切换会话时，面板跟随切换并重新加载配置。
- 「全部技能」展示项目、用户及自定义目录下的本地技能，支持搜索、来源与同名覆盖提示、元数据及原文预览。
- 「本会话技能分组」支持创建、编辑、删除、增删成员及独立开关。每个会话拥有自己的整套分组，之后的编辑不会同步到其他会话。
- 点击「应用到本会话」后，仅该分组内开启的本地技能可通过官方技能加载链路使用。其他分组、其他会话及其他本机 Agent 不受影响。
- 内置 `default` 分组包含当前扫描到的所有本地技能，不能改名、删除或增删成员，可调整开关。
- 首次打开面板不会限制技能。应用分组或调整当前默认分组的启停配置后，才建立会话白名单。
- 「解除本会话限制」恢复 DSH 原有的技能发现与加载行为，保留该会话的分组。
- 添加技能支持跨搜索勾选、全选当前结果及批量加入，底部统一显示保存状态或错误。
- `⌘/Ctrl + K` 聚焦搜索，搜索框内 `Esc` 先清空关键词；之后 `Esc` 依次返回详情、退出添加或关闭面板。分组编辑支持回车保存。
- 宽屏并排显示来源/分组、技能列表和详情；窄屏使用详情页与返回按钮，文件路径等信息可按需展开。
- 同一个会话 ID 重新打开或在 DSH 重启后恢复时，继续使用保存的配置。

选择技能不会覆盖文件自身的 `disable-model-invocation` / `user-invocable` 限制。模型不可调用的技能不会因为勾选而变成模型可调用。

## 实现原理

浏览器从 DSH 的 `sessions.list` 获取当前会话 ID，所有分组请求携带该 ID。宿主通过活动 Agent 或 `sessionQuery` 获取该会话的工作区，忽略浏览器提交的 cwd。

后端将会话分组及白名单写入 `$DSH_HOME/skill-manager/sessions/<会话 ID 的 SHA-256>.json`（默认 `~/.dsh/skill-manager/sessions/`）。写入使用同目录临时文件加原子替换；同一宿主进程内，同一会话的初始化和修改串行执行。白名单保存由宿主解析的技能名和真实文件路径，避免同名技能或符号链接改指后被错误授权。

插件通过 Cordis 的 `internal/get` waterfall 对经上下文属性读取的 `skills` 服务提供只读包装，在 `list`、`snapshot`、`get` 中读取 `options.scope.id` 对应的白名单。官方 `dsh-tool-skill` 的目录、模型工具调用及手动 `/skill` 调用都经过这些入口。底层注册表、缓存及技能定义不会被修改；加载完成后再检查一次最新配置，以阻止加载期间新保存的限制被绕过。损坏或不可读的会话策略会导致读取失败，不会回退到全量技能。

这使用了宿主现有的底层扩展事件，没有修改 DSH 源码。它不是宿主原生的通用权限服务：自行通过 `ctx.get('skills')` 获取原始服务的第三方 Consumer、不携带 Agent scope 的调用，以及内置的冷会话技能候选查询不受这个包装限制。内置补全可能仍展示未选中的名称，但官方 `/skill` 实际加载会受到限制。升级 DSH 后，应运行下文的真实宿主集成验证。

## 配置与技能的边界

- 隔离的是官方技能目录和后续加载，不会清除已进入会话历史的指令。
- 这不是文件访问沙箱。拥有读文件或 shell 工具的 Agent 仍可自行读取技能文件。
- 应用分组时记录当前可解析的本地文件。新安装的技能不会自动进入已生效白名单；可重新应用分组纳入新文件。成员文件消失时保留分组引用，不会改为授权同名的其他来源。
- 无本地文件的运行时或远程技能不在本插件目录内；启用会话白名单后会被过滤，解除限制后恢复宿主行为。
- 新会话、fork 会话和子 Agent 使用各自的 ID，不自动继承父会话白名单。
- 同一会话跨多个 DSH 宿主进程同时修改配置不提供跨进程锁；应由一个宿主拥有该会话。
- 面板通过打开、刷新和分组操作更新目录，不订阅文件变化。

## 从 0.3.x 升级

旧 `$DSH_HOME/skill-manager/groups.json` 仅作为首次创建会话配置时的分组模板读取。旧的全局生效分组不会自动应用；该文件不会再被插件改写。

旧版本已经写入技能文件的停用标记会保留，因为无法区分它们与用户或其他工具写入的标记。新版不会自动恢复这些文件；应根据实际需要检查并手动恢复旧标记。

原 `POST /api/skill-manager/toggle` 返回 410，防止旧客户端继续执行共享文件开关。删除插件不会删除会话配置，但插件未加载期间这些配置不执行限制。

## 接口

| 路由 | 方法 | 用途 |
| --- | --- | --- |
| `/api/skill-manager/list` | GET | 本地技能目录；传 `sessionId` 时由宿主解析会话工作区 |
| `/api/skill-manager/detail` | GET | `source`、`name` 指定的正文预览；支持 `sessionId` |
| `/api/skill-manager/groups` | GET | 必须携带 `sessionId`，读取本会话分组 |
| `/api/skill-manager/groups/mutate` | POST | 必须携带 `sessionId`，支持 `create`、`update`、`delete`、`add-members`、`remove-members`、`toggle`、`activate`、`reapply`、`reset` |
| `/api/skill-manager/toggle` | POST | 已废弃，返回 410 |
| `/api/skill-manager/health` | GET | 路由与存活检查 |

所有接口要求回环 socket 和回环 Host，并限定 HTTP 方法；分组请求体最大 256 KB。预览最大 256 KB，以纯文本呈现。技能扫描只深入一层，支持 `<root>/<name>/SKILL.md` 和 `<root>/<name>.md`。

## 安装与验证

在本仓库目录运行：

```sh
dsh plugin --profile web add link:$(pwd)
```

重启 `dsh web`，打开一个会话，再点击「技能管理」。已有链接安装更新后也需要重启，以加载新的服务过滤器和浏览器代码。

```sh
npm run check
npm test
# 额外验证实际构建的 Cordis、SkillRegistry 和官方 tool-skill：
DSH_SOURCE_ROOT=/absolute/path/to/deepseek-harness node scripts/test-sessions.mjs
```

常规测试覆盖目录、分组、两个会话隔离、重启恢复、并发编辑、文件身份、加载竞态、HTTP 和前端 smoke。可选集成验证调用真实宿主模块，覆盖模型目录、模型加载和 `/skill` 加载；不发起模型请求。浏览器 smoke 使用 DOM/React 桩，不替代真实 DSH 页面验收。

零构建、无额外运行时依赖：`lib/index.js` 负责目录与路由，`lib/groups.js` 负责分组模型，`lib/sessions.js` 负责会话存储及过滤，`lib/client.js` 使用宿主 React 提供界面。
