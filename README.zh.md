# dsh-skill-manager

[English](README.md) | 中文

DSH Web GUI 的**技能管理**插件。它在左侧树**「新会话」与「工作区」之间**插入一个
入口，点开后按**来源**浏览与预览本机全部技能：

| 分组 | 目录 | 含义 |
| --- | --- | --- |
| 本机公共技能 | `<项目>/.agents/skills`、`$DSH_AGENTS_HOME`（`~/.agents/skills`） | 公共 agent 约定目录，本机其他 agent 读的是同一批文件 |
| DSH 独立技能 | `<项目>/.dsh/skills`、`$DSH_HOME/skills`（`~/.dsh/skills`） | 只有 DSH 会加载 |
| 自定义目录 | `$DSH_BUNDLED_SKILL_DIR` 与配置的自定义根 | 部署额外配置的 skill 根 |
| 内置与运行时 | — | `ctx.skills` 报告但本机没有文件的技能 |

插件是**只读**的：不写入、不移动、不启停、不删除任何技能。

## 面板内容

- 来源列：按来源分组列出真实存在的根目录，显示绝对路径、技能数量，目录缺失或
  不可读时给出说明。
- 列表列：按名称与描述搜索，每个技能带徽记——`生效`、`被 <来源> 覆盖`
  （更近的根赢得同名）、`模型不可调用`、`仅模型可用`、`单文件`、`符号链接`、
  `运行时`，以及 `无法加载` 并给出具体原因（缺 `name`、`name` 不是 kebab-case、
  缺 `description`、调用开关写成 camelCase、调用开关不是布尔值、文件过大）。
- 预览列：描述、适用场景、来源、文件路径（可复制）、大小与修改时间，以及
  `SKILL.md` 原文。

发现规则对齐官方 [`@deepseek-ai/dsh-skill-filesystem`](https://www.npmjs.com/package/@deepseek-ai/dsh-skill-filesystem)：
只扫一层（`<root>/<name>/SKILL.md` 与 `<root>/<name>.md`），项目根是最近的
`.git` 祖先，同名冲突用同一套 rank 顺序解析（项目 `.dsh` 100、项目 `.agents` 200、
运行时 250、自定义 300、用户 `.dsh` 400、用户 `.agents` 500），因此面板能指出到底
哪一份生效。当同一棵插件树里挂了 `skills` 服务，它的目录会被合并进来，用于标记
「真的被加载」以及列出只存在于运行时的技能名。

## 路由

| 路由 | 方法 | 说明 |
| --- | --- | --- |
| `/api/skill-manager/list` | GET | 当前工作区的分组技能目录（可选绝对路径 `?cwd=`） |
| `/api/skill-manager/detail` | GET | 单个 `SKILL.md` 内容（`?source=` + `?name=`） |
| `/api/skill-manager/health` | GET | 健康检查与路由表 |

安全模型：技能文件是本机用户内容，所以三条路由都只接受 GET，且只接受本机调用
（loopback 套接字**且** loopback `Host` 头）。浏览器从不发送路径，只给出来源 id
与技能名；宿主重新扫描该来源并按名匹配，因此过期或伪造的声明都无法读到 skill 根
之外的任何文件。预览内容上限 256 KB，并以纯文本渲染。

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

- 刻意只读——启停、创建、编辑、删除技能不在本插件范围内。
- frontmatter 解析是零依赖的小子集（标量、引号、块标量）；生僻 YAML 以官方
  provider 为准，本解析器读不动的技能会以 `无法加载` 列出而不是被隐藏。
- 项目技能跟随宿主进程所在的工作区，除非请求带上 `?cwd=`；面板自身不切换工作区。
- 目录在面板打开与点「刷新」时拉取，不订阅 `skills/change` 事件。
