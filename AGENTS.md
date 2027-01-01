<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, run `npx --no-install next internal agent-feedback-instructions` once from the directory whose `package.json` declares `next` without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

<!-- END:nextjs-agent-feedback -->

## 工作方式
- 只改当前工作区。跳过 git diff、git reflog、git fsck --lost-found。
- 一次只改一个文件，最多两个，且要在清单里说明理由。
- 不改与目标无关的文件，不重排格式，不做顺手清理。
- 不新增依赖，不引入图表库。
- 工具调用失败就跳过，在清单里报告，不重试。
- 写完就停。

## 唯一允许的命令
- `npx tsc --noEmit`，不带文件名
- record / replay / verify 由人工执行，agent 不跑
- 允许 git add 和 git commit 命令

## 已定语义，不要重新讨论
- runLedger 不关心领取；领取只属于 runUnclaimed
- 池子行是否存在只看当月该池是否分到票权（wStart > 0n || wEnd > 0n），与金额无关
- 每个池子恒两个币槽，0 值保留
- 安静月份用空数组，不写两个 0
- 12 个月键恒定输出，即使为空
- coarse 是分辨率产物，不是"这个月空"
- 状态关键读取用 readStrict（5 次后抛），可降级的用 read
- 结构变更必须让旧快照判旧，不静默兼容旧数据
- replay DIFF 需要判断；出现 `no replay for` 说明请求集合变了，必须重录

## 版本号
- payload 字段增、删、改名都要把导出常量加一
- 只升，不复用

## 字段
- 不改既有字段名，只做新增

## 输出
- 只出逐条对照清单
- 不贴完整文件，不贴 diff，不写变更摘要