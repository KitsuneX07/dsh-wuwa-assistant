# dsh-doc — 本项目内副本（已装入 .agents/skills）

这是 DSH 随装 skill `dsh-doc` 的项目级副本，只在当前项目生效，不写入任何全局目录。

- 位置：`.agents/skills/dsh-doc`（`project-agents` skill 根，rank 200）
- 内容：`SKILL.md` + `references/`（16 篇）+ `templates/`（`decoration/`、`mcp/` 两套），共 43 个文件，113,879 字节
- 来源：`C:\Users\KitsuneX07\AppData\Local\Programs\DeepSeek Harness\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh-agent-preset\skills\dsh-doc`
- 对齐版本：DSH Desktop **0.2.2-rc.5**

## 影响

- 本项目里同名的 `dsh-doc` 会覆盖随装副本（随装来自 preset 的 `customSkillDirs`，rank 300）。本项目的 DSH 会话，以及 Codex 一类读取 `.agents/skills` 的 agent，拿到的都是这一份。
- 与随装内容一致，所以当前行为不变；变化只发生在 DSH 升级之后——这里不会自动更新。

## 使用

先读 `SKILL.md`，其中的路径都相对于本目录。常用入口：

| 任务 | 文件 |
|---|---|
| 从零写一个 bundle、安装、验证 | `references/plugin-development.md` |
| 包清单、`cordis.patch.yml`、locale、icon、exports | `references/host-plugin.md` |
| Web UI / Slot 注册 | `references/ui-plugin.md` |
| MCP 服务器（纯配置组合包） | `references/mcp-bundle.md` |
| 扩展点选择、状态机制 | `references/practices.md` |
| 安装后验证、UX 评审 | `references/verification.md` |
| Agent preset | `references/compositions.md` |
| 全部可安装包清单 | `references/packages.md` |
| 模板 | `templates/decoration/`、`templates/mcp/` |

模板复制到工作区别处再改，不要直接改这里。

## 维护与移除

- DSH 升级后：从安装目录重新复制覆盖本目录，或删除本目录回退到随装版本。
- 移除：删除 `.agents/skills/dsh-doc/` 整个目录即可，不影响其他 skill 和 profile。
- 注意：本副本在 `app.asar` 之外，`SKILL.md` 里关于「目录位于 app.asar 内、原生工具读不了」的说明是针对随装路径的，这里的文件用普通文件工具即可读写。
