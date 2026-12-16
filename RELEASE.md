## 概要

输入框新增 **PStack 技能**菜单，可以按用途查找和调用手动技能。Poteto 工作流新增检查点提醒，并可在 **通用** 页限制 pstack 子代理显式选择的模型。升级插件前请先将 DSH 升级至 `0.3.0-alpha.1` 或更高版本，并确保 Node.js 为 `24.22.3` 或更高。

## 新增能力

- 在输入框左下角打开 **PStack 技能**，按名称或用途搜索。选择技能后，命令会插入草稿开头，保留原有内容，供你编辑后发送。
- **`/reframe`**：从需求描述和项目材料中提炼专业术语，结合经过核验的案例重写需求。输入 `/reframe` 并附上描述即可使用。
- **`/statechart` 支持 Lean 4**：生成引理依赖图、证明树和审计报告，标记未证明环节、失败步骤及自定义公理。调用 `/statechart` 并提供 `.lean` 文件和定理名；要求 Lean `v4.34.1`。
- 开启 **Poteto 工作流**后，上下文占用或用户轮数达到阈值时，模型会在轮次开始收到检查点提醒，之后按设定间隔重复提醒。会话重新打开时接续进度，上下文成功压缩后重新计数。在插件配置的 **通用** 页可调整新会话的阈值和间隔。
- 在 **通用** 页开启**限制 pstack 子代理显式选择的模型**后，新会话中的子代理只能显式选择已在 **角色模型** 中配置的提供方与模型组合，也可以继承父代理的模型。该选项默认关闭。
- 新增 **`/no-prose`**，用类型、lint 或测试替代可自动检查的代理指令，并验证剩余说明是否有助于完成任务。

## 行为变更

- **Poteto 工作流提示**：从每轮追加提醒改为单一系统提示，集中提供完整工作流要求。
- **Poteto 工作流预设**：聊天模式与极简模式不提供 Poteto 工作流，开关在这两种预设下禁用并显示关闭。
- **`/docs-drift`**：移除固定项目结构假设，按项目维护约定判定文档归属；流程精简为只读审查与授权修复，`/docs-drift report` 仍然只读，`/docs-drift fix` 只修复授权范围内有证据的文档问题。
- **放弃未保存修改**：确认弹窗移除额外勾选框，直接选择取消或放弃。
- **角色配置保存**：保存角色时只查询待保存的模型，全部保存共用一次查询，减少重复请求。
- **工具调用指引**：从只按顶层可见工具判断能力是否可用，改为识别直接调用及经其他工具调用的入口，适配程序工具调用方式。
- **`/setup-pstack`**：从已保存的角色配置开始，确认后只改本次选中的角色，保留其他角色和预算，并在保存后回读核对。
- **Poteto 的模型发现**：统一走 `pstack_models` 和 `pstack_roles`。开启工作流后，原生 `list_subagent_models` 也会隐藏。 [ADR 0019](https://github.com/l246804/dsh-pstack/blob/86c6e14/docs/adr/0019-route-poteto-delegation-through-pstack.md)

## 破坏性变更与迁移

- **Node.js 最低版本**：`24.21.1` → `24.22.3`，升级插件前请检查运行环境。
- **DSH 运行要求**：需要 DSH `0.3.0-alpha.1` 或更高版本，请先升级 DSH，再升级插件。
- **配置目录**：全局文件统一放入 `$DSH_HOME/pstack/`，角色与设置文件在启动时自动迁移。手动编辑或脚本访问请使用新路径；旧修复队列不迁移，未完成的修复需重新扫描、排队并重启 DSH。 [ADR 0013](https://github.com/l246804/dsh-pstack/blob/86c6e14/docs/adr/0013-share-pstack-home-across-profiles.md)
- **工具契约**：`pstack_subagent` 不再接受单独的子代理工作目录，改为跟随会话目录；`pstack_roles` 的路由输出与委派工具统一。
- **`pstack_subagent` 的委派深度**：移除按次 `maxDepth` 参数；插件的行配置支持正整数、`0`（禁止继续委派）和 `provider-managed`（交由提供方管理），省略时使用宿主默认值。达到上限时系统提示会提醒模型。 [工具定义](https://github.com/l246804/dsh-pstack/blob/86c6e14/src/subagent.ts)
- **`pstack_interrupt`**：返回契约与 DSH 原生中断工具对齐，成功结果表示中断请求已受理。 [工具定义](https://github.com/l246804/dsh-pstack/blob/86c6e14/src/subagent.ts)
- **`decision-write` 和 `decision-audit`** 由上游 **`domain-modeling`** 取代。若项目指令仍引用旧技能，请改为引导 agent 使用 `domain-modeling` 厘清术语、更新术语表和记录架构决策。 [ADR 0018](https://github.com/l246804/dsh-pstack/blob/86c6e14/docs/adr/0018-use-upstream-domain-modeling-for-adrs.md)
- **`/retro` 已移除**：插件不再随包提供 `retro` 技能；现有 `/reflect`、`/correct` 和 `/no-prose` 分别处理会话经验、重复错误与指令精简。
- **Playground（维护者）**：验证场改为每个场景独占 Docker 容器、home 与工作区，要求本地 `playground/config.ts`；脚本只负责准备与停止，由 agent 在真实客户端操作取证，自动跑批、浏览器封装、日志解析与证据收集命令已移除。已有环境需按[运行指南](https://github.com/l246804/dsh-pstack/blob/86c6e14/playground/docs/run.md)重新配置，命令改为 `prepare --scenarios`、`prepare --reset` 和 `stop --scenario`。依据：[ADR 0012](https://github.com/l246804/dsh-pstack/blob/86c6e14/docs/adr/0012-isolate-playground-workers-in-containers.md)、[ADR 0017](https://github.com/l246804/dsh-pstack/blob/86c6e14/docs/adr/0017-keep-run-evidence-local-and-publish-scenario-results.md)、[ADR 0021](https://github.com/l246804/dsh-pstack/blob/86c6e14/docs/adr/0021-agent-led-playground.md)
- **仓库维护命令**：`vp run native:fetch` 移除 `--version` 和 `--commit`，默认按 `native/upstream.lock.json` 恢复；更新上游改用 `vp run native:fetch:latest`。维护说明见 [native/AGENTS.md](https://github.com/l246804/dsh-pstack/blob/86c6e14/native/AGENTS.md)。

## 修复

- **Poteto 子代理与工具限制**：修复子代理误接收主工作流提示、误受委派限制，以及关闭模式或卸载插件后限制残留的问题；修复 PTC 会话中原生委派工具可能绕过限制的问题，使限制在程序工具调用中同样生效。
- **角色配置**：未知角色会告警并跳过，其他有效角色仍可使用；角色名称含大小写或空白别名时也能正常保存和清除，并支持替换损坏条目；保存单个角色时保留其他条目，空角色可以保留并继续调整预算。已知角色配置有误时，角色查询和预算保存会返回错误。
- **模型目录**：移除目录数量截断，避免大型部署中的可用模型无法显示或选择。
- **设置界面**：修复读取失败时错误显示为关闭状态，以及配置弹窗宽度异常的问题。
- **Poteto 开关状态**：切换预设后模型菜单首屏即显示新预设的状态，切回可用预设时恢复之前的选择；修复开关被旧响应覆盖以及菜单重新挂载后状态丢失的问题。
- **旧会话修复**：修复后读取日志验证结果，失败时恢复原日志与状态，并保留之后已保存的 Poteto 开关。持久化暂时不可用或读取失败时保留待修复队列并在下次启动重试；只有队列内容损坏时才清除，清理失败不再阻止模块加载。
- **全局配置**：设置、角色单行与批量保存、预算更新和启动迁移共用按文件的跨进程写锁；设置读取不再使用进程内缓存。Web 与 Desktop 共用同一 `$DSH_HOME` 时，修改后的全局默认值会立即被其他运行中的 profile 读取，已保存的会话设置保持不变。
- **设置弹窗关闭**：关闭时只等待进行中的保存；进行中的保存失败会保持弹窗打开并保留失败项的草稿，检查点保存失败的提示会滚入可见区域。
- **推荐插件列表**：补齐 DSH 要求的查询参数，修复插件列表读取和刷新失败。
- **`pstack_subagent` 参数 schema**：可选字段改用单类型声明，修复参数 schema 超出 DSH JSON Schema 子集时在 PTC 中类型退化为 `unknown` 的问题。
- **非本地执行主机**：会话选用非本地执行主机或通过 PTC 嵌套调用时，四个 pstack 工具仍由宿主调度。
- **`/setup-project-docs`**：修复重跑时覆盖已有有效文档指针的问题；按既定范围补齐缺失文档和失效指针，已授权的工作无需重复确认。
- **`/statechart`**：同步上游的原生 Windows 兼容修复。

## 兼容基线

- DSH：`>=0.2.2-rc.2` → `>=0.3.0-alpha.1`，请先升级 DSH。
- pstack：`0.15.43` → `0.15.51`。

## 其他（内部）

- CI 增加 peer 依赖、手动技能目录、上游替换文件和发布元数据检查；发布流程校验说明非空、标记 GitHub 预发行版，并在创建升版提交时同步兼容表、历史归档和徽标。兼容表改为保留每个已发布版本并补齐 `0.2.0-beta.1` 以来的历史记录。

## 鸣谢

- @MaxonT（#49）
