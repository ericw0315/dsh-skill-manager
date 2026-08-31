# dsh-skill-manager

[English](README.md) | 中文

DSH Web GUI 的**技能管理**插件。它在左侧树**「新会话」与「工作区」之间**插入一个
入口，点开后按**来源**浏览与预览本机全部技能：

| 分组 | 目录 | 含义 |
| --- | --- | --- |
| 本机公共技能 | `<项目>/.agents/skills`、`$DSH_AGENTS_HOME`（`~/.agents/skills`） | 公共 agent 约定目录，本机其他 agent 读的是同一批文件 |
| DSH 独立技能 | `<项目>/.dsh/skills`、`$DSH_HOME/skills`（`~/.dsh/skills`） | 只有 DSH 会加载 |
| 自定义目录 | `$DSH_BUNDLED_SKILL_DIR` 与配置的自定义根 | 部署额外配置的 skill 根 |

每个技能带一个**开关**，控制 Agent 是否加载它。除此之外插件不写任何东西：不移动、
不创建、不删除技能，也不改 `SKILL.md` 的正文。

## 面板内容

- 来源列：按来源分组列出真实存在的根目录，显示绝对路径、技能数量，目录缺失或
  不可读时给出说明。
- 列表列：按名称与描述搜索，每行右侧是 Agent 加载开关；徽记有 `生效`、
  `被 <来源> 覆盖`（更近的根赢得同名）、`仅模型可用`、`单文件`、`符号链接`，
  以及 `无法加载` 并给出具体原因（缺 `name`、`name` 不是 kebab-case、
  缺 `description`、调用开关写成 camelCase、调用开关不是布尔值、文件过大）。
- 预览列：带标签的开关与当前状态、描述、适用场景、来源、文件路径（可复制）、
  大小与修改时间，以及 `SKILL.md` 原文。

## Agent 加载开关

开关写的是官方 frontmatter 字段 `disable-model-invocation`——`dsh-tool-skill`
正是按它过滤模型可见的技能目录，所以这个开关直接决定 Agent 能不能加载该技能。

- **关闭**：在该技能自己的 frontmatter 里写入 `disable-model-invocation: true`。
- **打开**：**删除**这一行，而不是写 `false`。字段缺失即等于可调用，这样从未被关过的
  技能文件保持逐字节不变——`.agents/skills` 是和本机其他 agent 共享的，diff 越小越好。

写入方式是按行的**外科手术式**改写加原子替换（同目录临时文件 + `rename`，保留文件
权限位、行尾风格与 BOM）：注释、引号、块标量、其它字段一律原样保留。符号链接会先
`realpath` 再写目标文件，因此链接不会被替换成普通文件。没有 frontmatter、或本插件
解析不了的技能会被拒绝而不是被猜着改。

开关只管**模型**这一面；`user-invocable`（人手动调用）不在本插件的写入范围内。
官方 provider 默认开启目录监听，因此改动**无需重启 `dsh`** 即刻生效（实测约 0.4s）。

发现规则对齐官方 [`@deepseek-ai/dsh-skill-filesystem`](https://www.npmjs.com/package/@deepseek-ai/dsh-skill-filesystem)：
只扫一层（`<root>/<name>/SKILL.md` 与 `<root>/<name>.md`），项目根是最近的
`.git` 祖先，同名冲突用同一套 rank 顺序解析（项目 `.dsh` 100、项目 `.agents` 200、
运行时 250、自定义 300、用户 `.dsh` 400、用户 `.agents` 500），因此面板能指出到底
哪一份生效。当同一棵插件树里挂了 `skills` 服务，它的目录会被用来交叉验证每一行是否
「真的被加载」。只存在于运行时、本机没有文件的技能名不单列成组：它们没有文件可以
打开、预览或开关。

## 路由

| 路由 | 方法 | 说明 |
| --- | --- | --- |
| `/api/skill-manager/list` | GET | 当前工作区的分组技能目录（可选绝对路径 `?cwd=`） |
| `/api/skill-manager/detail` | GET | 单个 `SKILL.md` 内容（`?source=` + `?name=`） |
| `/api/skill-manager/toggle` | POST | 开关 Agent 加载（`{source, name, enabled, cwd?}`） |
| `/api/skill-manager/health` | GET | 健康检查与路由表 |

安全模型：技能文件是本机用户内容而 `toggle` 会改写它们，所以每条路由只接受自己那
一个方法（其余一律 405），且只接受本机调用
（loopback 套接字**且** loopback `Host` 头）。浏览器从不发送路径，只给出来源 id
与技能名；宿主重新扫描该来源并按名匹配，因此过期或伪造的声明都无法读到 skill 根
之外的任何文件。预览内容上限 256 KB，并以纯文本渲染；`toggle` 的请求体上限 8 KB。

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

零构建、零运行时依赖：`lib/index.js` 是宿主半边，`lib/client.js` 是预打包的浏览器
半边。

## 已知限制

- 唯一的写入是 Agent 加载开关；创建、编辑、移动、删除技能不在本插件范围内。
- 开关按技能文件生效。同名技能被更近的根覆盖时，关掉被覆盖的那一份不会改变实际
  加载的那一份——预览列会直接提示这一点。
- frontmatter 解析是零依赖的小子集（标量、引号、块标量）；生僻 YAML 以官方
  provider 为准，本解析器读不动的技能会以 `无法加载` 列出而不是被隐藏。
- 项目技能跟随宿主进程所在的工作区，除非请求带上 `?cwd=`；面板自身不切换工作区。
- 目录在面板打开、点「刷新」以及每次开关之后拉取，不订阅 `skills/change` 事件。
