---
name: ohos-extensions
description: 在 DSHM 端侧创建/修改用户技能（SKILL.md）与斜杠命令（/name）：用 skill_list / skill_save / command_list / command_save 或设置面板「技能与命令」；说明格式、命名限制、生效方式。
whenToUse: 用户要求「给我做个技能」「把这段流程保存成技能」「加一个 /xxx 斜杠命令」或想查看/修改已有用户技能与命令时。
---

# 端侧技能与命令的创建 / 修改

## 两种扩展

| 类型 | 存放位置 | 生效方式 | 工具 |
|---|---|---|---|
| 技能 SKILL.md | `$DSH_HOME/skills/<name>.md` | 上游 `dsh-skill-filesystem` 自动发现（内置 ohos-* 也在同目录，只读） | `skill_list` / `skill_save` |
| 斜杠命令 `/name` | `$DSH_HOME/commands/<name>.md` | 端侧 `dshm-user-commands` 插件每约 2 秒重读并注册进上游命令表 | `command_list` / `command_save` |

用户也可以在客户端「设置 → 技能与命令」里用表单新建、编辑、删除或粘贴导入 `SKILL.md`。

## 技能

- 先 `skill_list` 看已有名字，避免重名；内置 `ohos-*` 技能不可覆盖/删除。
- 名称规则：小写字母开头，仅 `a-z0-9_-`，不超过 64 字符。
- 用 `skill_save({ raw })` 提交完整 `SKILL.md` 最稳：

```markdown
---
name: weekly-report
description: 把工作区里的周报素材整理成周报 DOCX；当用户提到周报、weekly report 时使用。
whenToUse: 用户需要生成或更新周报时。
---

# 周报流程
1. ...
```

- 也可以分段传 `{ name, description, whenToUse, body }`；`description` 要写清“什么时候该加载这个技能”，触发才准确；`body` 写步骤、判据、命令、失败处置，不要写空泛口号。
- 保存后上游会热发现；如果 `/` 菜单或技能列表没立刻出现，让用户新建会话或重载页面。不要反复重试保存。
- 技能里不要假造端点/路径；引用环境事实时让模型先探测或读已有 `ohos-*` 技能。

## 斜杠命令

- 先 `command_list` 查看；内置命令名（`goal`、`compact`、`feedback`、`record`）和已有命令不要覆盖，重名会被跳过。
- 命令名只能是**扁平**小写名（`[a-z][a-z0-9_-]*`），**不支持冒号嵌套**（上游命令解析器限制）。
- `command_save({ raw })` 或 `{ name, description, body }`；正文是提交给模型的用户提示词，`$ARGUMENTS` 会替换为 `/命令 后面的输入`（没有占位符时输入会追加到末尾）。
- 示例：

```markdown
---
name: review
description: 对当前会话改动的文件做一次代码审查
---

请审查当前工作区最近改动的文件，按严重程度列出真实问题，并给出可执行的修复建议。补充要求：$ARGUMENTS
```

保存后约 2 秒内命令插件会重新注册；用户输入 `/review 重点看权限` 即触发。若提示重名被跳过，改一个命令名或让用户删除冲突文件。

## 边界

- 这些工具只写 DSHM 用户级目录，不写项目仓库；工作区级技能可手动放到 `<工作区>/.dsh/skills/`（上游同样会扫描）。
- 不要把密钥、Token 写进技能或命令正文。
- 新技能/命令不是插件：不需要重启应用、不需要改 `cordis.patch.yml`，也不会改动上游核心。
