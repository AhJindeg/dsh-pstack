# 发布包替换文件

`pstack/` 中的文件按上游相对路径放置，构建时替换原生生成树的同名资源。本表须列全 `pstack/` 下每个替换文件，由 `tests/documentation.test.ts` 检查。

| 上游路径 | 替换原因 | 上游升级时复核 |
| --- | --- | --- |
| `docs/guide/01-setup.md` | 随包指南说明 DSH 的角色 JSON、预算设置和同会话生效方式。 | 对照随包 setup 的步骤、验证技能引导和 README 的配置入口。 |
| `skills/automate-me/SKILL.md` | 原来从系统提示获取 Cursor 的 `agent-transcripts/` 目录。 | 对照 DSH 会话日志路径、zstd 格式和会话搜索说明。 |
| `skills/poteto-help/SKILL.md` | 路由问题按 `pstack_roles` 的当前结果作答，配置和技能使用指向 DSH 的入口与适配答案。 | 对照 setup、费用和模型选择相关的指引，以及帮助中推荐的技能及其运行时要求。 |
| `skills/poteto-mode/playbooks/babysit.md` | watcher 需要 Bun；原命令依赖 shebang，Windows 不可靠。 | 对照 Bun 运行时要求和缺少 Bun 时的 `gh` 回退。 |
| `skills/poteto-mode/playbooks/eval.md` | 原来从系统提示获取 Cursor 的 `agent-transcripts/` 目录。 | 对照 DSH 会话日志路径、zstd 格式和会话搜索说明。 |
| `skills/poteto-mode/playbooks/session-pickup.md` | 原来从系统提示获取 Cursor 的 `agent-transcripts/` 目录。 | 对照 DSH 会话日志路径、zstd 格式和会话搜索说明。 |
| `skills/poteto-mode/playbooks/shipping.md` | watcher 需要 Bun；原命令依赖 shebang，Windows 不可靠。 | 对照 Bun 运行时要求和缺少 Bun 时的 `gh` 回退。 |
| `skills/poteto-mode/playbooks/worktree-cleanup.md` | 原命令是 Cursor 日志路径的 bash 脚本，并含 Cursor 应用缓存和 macOS 专属清理。 | 对照 Node 审计脚本、DSH 会话日志和 macOS 可选步骤说明。 |
| `skills/recall/SKILL.md` | 原路径、slug 和“一行一条消息”的格式说明都属于 Cursor。 | 对照 DSH 会话日志路径、zstd 格式、会话 ID 和会话搜索说明。 |
| `skills/setup-pstack/SKILL.md` | Cursor 技能会将用户选择保存为 `.mdc`。DSH 版发现实际可用的路由，写入角色 JSON，并通过 `pstack_roles` 回读。见 [#87](https://github.com/l246804/dsh-pstack/issues/87)。 | 对照角色配置流程、单路由退化提示和可选的验证技能引导。 |
| `skills/show-me-your-work/SKILL.md` | 日志、审计和跨厂商复审说明依赖 Cursor 的 helper 与日志路径。 | 对照 `log.mjs`、DSH 会话日志和缺少其他厂商路由时的报告规则。 |

`upstream.lock.json` 记录 `native/upstream/` 中对应文件的 SHA-256。更新上游后运行 `vp run overrides:check`。按本表复核提示的文件并同步替换内容后，用 `vpx scripts/pstack-overrides.ts --write` 刷新并提交 lock。CI 会执行同一检查。
