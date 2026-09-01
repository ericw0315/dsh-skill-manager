# dsh-skill-manager

[English](README.md) | 中文

DSH web GUI 的技能管理插件。它在左侧树「新会话」与工作区浏览区之间插入一个入口，
打开的面板用两个维度管理同一批本地技能：

- **全部技能**：当前 Agent 能获取到的所有技能，按来源分组，附完整
  `SKILL.md` 预览，以及该技能所属的分组。
- **技能分组**：在这批技能之上的命名分组，每个分组维护**自己的**开关；同一时刻
  只有一个分组「生效」，也只有生效分组会被写回技能文件。

| 分类 | 目录 | 含义 |
| --- | --- | --- |
| 本机公共技能 | `<project>/.agents/skills`、`$DSH_AGENTS_HOME`（`~/.agents/skills`） | 通用 agent 约定，本机其他 agent 读同一批文件 |
| DSH 独立技能 | `<project>/.dsh/skills`、`$DSH_HOME/skills`（`~/.dsh/skills`） | 只有 DSH 会读 |
| 自定义目录 | `$DSH_BUNDLED_SKILL_DIR` 及部署额外配置的目录 | 部署自行扩展的 skill 根 |

插件不会移动、创建或删除技能，也不会改动 `SKILL.md` 正文。

## 维度一：全部技能

- 来源列：按来源分类列出真实目录，显示绝对路径、技能数量，目录缺失或不可读时给出
  说明。
- 列表列：按名称与描述搜索，每行给出徽标——`生效`、`被 <来源> 覆盖`（更近的根
  赢得同名技能）、`当前已停用`（文件此刻的状态）、`仅模型可用`、`单文件`、
  `符号链接`，以及带具体原因的 `无法加载`（缺 `name`、name 不是 kebab-case、
  缺 `description`、调用开关写成 camelCase、调用开关不是布尔值、文件过大）。
- 预览列：文件当前状态、**分组胶囊**（点一下即可把该技能划入/移出某个分组）、
  描述、适用场景、来源、文件路径（可复制）、大小与修改时间，以及原样呈现的
  `SKILL.md` 正文。

这一页刻意没有开关：开关属于**某一个分组**。

## 维度二：技能分组

- 新增、重命名、加说明、删除分组；把任意技能划入或移出分组（在分组的「添加技能」
  里选，或直接点全部技能预览里的分组胶囊）。
- 每个分组维护自己的成员开关。在一个分组里关掉某个技能，不影响该技能在其他分组
  里的使用——状态记录在分组里，而不是文件里。
- **default** 是内置分组：固定包含全部技能，不能重命名、删除或增删成员，只能改
  开关。首次运行时它的开关会按文件现状初始化，因此安装本插件不会改变任何行为。
- 同一时刻只有一个分组「生效」。把某个分组设为生效分组时，会把它投影到技能文件：
  分组内开启的技能保持可加载，其余一律停用；确认框会先告诉你这次将启用多少、停用
  多少个文件。

分组配置保存在 `$DSH_HOME/skill-manager/groups.json`（原子写入），里面只有分组名和
`<来源 id>::<技能名>` 引用，不含任何路径。

## 真正写进技能文件的是什么

投影写的是官方 frontmatter 字段 `disable-model-invocation`——也正是
`dsh-tool-skill` 过滤模型可见目录所依据的字段，因此它直接决定 Agent 能不能加载
这个技能。

- **关**：在该技能自己的 frontmatter 里写入 `disable-model-invocation: true`。
- **开**：把这一行**删掉**，而不是写 `false`。字段缺省即可调用，所以从未被关过的
  技能文件逐字节保持原样——`.agents/skills` 是与本机其他 agent 共享的目录，diff
  越小越是好邻居。

写入是**外科手术式**的行内编辑加原子替换（同目录临时文件 + `rename`，保留文件
权限、主导换行符与 BOM）：注释、引号、块标量以及其他字段全部原样保留。符号链接会
先用 `realpath` 解析，绝不会把链接替换成普通文件。没有 frontmatter 或解析不了的
技能一律拒绝写入，而不是猜。

投影只覆盖**模型**这一面；`user-invocable`（人工手动调用）不在写入范围。官方
provider 默认监听这些目录，因此开关**无需重启 `dsh`** 即可生效——实测约 0.4 秒。

目录发现方式与 [`@deepseek-ai/dsh-skill-filesystem`](https://www.npmjs.com/package/@deepseek-ai/dsh-skill-filesystem)
一致：只扫一层（`<root>/<name>/SKILL.md` 与 `<root>/<name>.md`），项目根取最近的
`.git` 祖先目录，同名技能按同一套优先级解析（项目 `.dsh` 100、项目 `.agents` 200、
运行时 250、自定义 300、用户 `.dsh` 400、用户 `.agents` 500），所以面板能说清到底
哪一份生效。若同进程挂载了 `skills` 服务，还会用它的目录交叉校验每一行是否真的被
加载。只存在于运行时、没有本地文件的技能不会单独成为一类：它们背后没有文件可打开、
可预览、可开关。

## 路由

| 路由 | 方法 | 用途 |
| --- | --- | --- |
| `/api/skill-manager/list` | GET | 当前工作区的分组目录（`?cwd=` 可选，须为绝对路径） |
| `/api/skill-manager/detail` | GET | 单个 `SKILL.md` 正文（`?source=` + `?name=`） |
| `/api/skill-manager/toggle` | POST | 直接开关单个文件（`{source, name, enabled, cwd?}`） |
| `/api/skill-manager/groups` | GET | 分组、成员、开关与当前生效分组 |
| `/api/skill-manager/groups/mutate` | POST | `create`、`update`、`delete`、`add-members`、`remove-members`、`toggle`、`activate`、`reapply` |
| `/api/skill-manager/health` | GET | 存活检查与路由表 |

安全模型：每个路由只接受一个方法（其余返回 405），且只接受回环调用（回环 socket
**且** 回环 `Host` 头），因为技能文件是本地用户内容，而写入会直接改写它们。浏览器
永远不发送路径——它只提供来源 id 加技能名（或 `来源::名称` 引用），宿主重新扫描那一个
根目录再按名字匹配，因此伪造或过期的声明都无法读到 skill 根之外的任何文件。预览内容
上限 256 KB，并以纯文本渲染；`toggle` 请求体上限 8 KB，分组请求体上限 256 KB。

## 入口位置怎么实现的

dsh 的侧边栏外壳在「新会话」和工作区浏览区之间没有暴露任何 slot（只有
`sidebar.brand.*`、`sidebar.workspaces`、`sidebar.settings`、
`sidebar.footer.action`），所以这一行是基于外壳自身盒子的自愈式 DOM 插入：优先
插在工作区区域之前，否则插在底部区域之前，否则插在「新会话」控件之后。
`MutationObserver` 会在外壳重渲染后把行放回原位，标记属性保证幂等，收起态的
窄轨样式由 `[data-sidebar-collapsed]` 处理。

## 安装

```sh
# 本地目录安装
dsh plugin --profile web add link:$(pwd)/dsh-skill-manager
# 发布到 npm 之后
dsh plugin --profile web add dsh-skill-manager@latest
```

之后重启 `dsh web`，左侧树「新会话」下方就会出现「技能管理」入口。

## 开发

```sh
npm run check   # 两个半边与脚本的语法检查
npm test        # 宿主测试（临时目录 + 真实 loopback 套接字）与客户端 smoke 测试
```

零构建、零运行时依赖：`lib/index.js` 是宿主半边，`lib/groups.js` 是分组存储，
`lib/client.js` 是预打包的浏览器半边。

## 已知限制

- 唯一的写入是开关与分组投影；创建、编辑、移动、删除技能不在本插件范围内。
- 开关按技能**文件**生效。同名技能被更近的根覆盖时，关掉被覆盖的那一份不会改变实际
  加载的那一份——预览列会直接提示这一点。
- 只有生效分组会写回文件，并且会停用所有不在该分组内的技能：分组是「配置档」，不是
  叠加层。
- 成员对应的文件消失时会保留并标记，而不是悄悄删掉，避免一次目录未挂载就改写分组。
- frontmatter 解析是零依赖的小子集（标量、引号、块标量）；生僻 YAML 以官方
  provider 为准，本解析器读不动的技能会以 `无法加载` 列出而不是被隐藏。
- 项目技能跟随宿主进程所在的工作区，除非请求带上 `?cwd=`；面板自身不切换工作区。
- 目录在面板打开、点「刷新」以及每次真正写入文件之后拉取，不订阅 `skills/change` 事件。
