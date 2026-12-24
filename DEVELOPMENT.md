# 开发

`npm install` 后，`npm run build` 打出 `dist/plugin.zip`，`npm run check -- --strict` 检查，`npm test` 跑测试（数据照 Microsoft Graph 的样子编的）。改法、发布的步骤见 [AGENTS.md](AGENTS.md) 和官网的[开发插件](https://juniexd.github.io/NextTodo/guide/plugins)。

## 微软的应用

登录要用在微软登记的应用，它的应用 ID 写在 `src/graph.ts` 的 `CLIENT_ID`，是公开的，不用保密。登记在 [entra.microsoft.com](https://entra.microsoft.com) 的 App registrations：

- 账号类型：Any Entra ID Tenant + Personal Microsoft accounts，个人和公司、学校的账号都能登录；
- 回调地址：类型选 Single-page application，填 `https://juniexd.github.io/NextTodo/oauth/`（就是 `nt.auth.redirect`）；
- 不建 client secret，也不用在 API permissions 里加什么：要的 `Tasks.Read` 在登录时问用户。

## To Do 的接口

用到的都是 [Microsoft Graph 的 To Do 接口](https://learn.microsoft.com/graph/api/resources/todo-overview)。文档没写清、写代码时要知道的：

- 截止只有日期，给的是设它的那个时区当天零点，换成了 UTC：北京时间 12 月 25 日是 `2026-12-24T16:00:00`。经接口设的可能是 UTC 的零点。所以取离它最近的、这台设备上的零点。
- `completedDateTime` 同样只有日期；几点完成的看 `lastModifiedDateTime`。
- 步骤和链接用 `$expand=checklistItems,linkedResources` 跟着任务一起取，附件要逐个任务取。
- 一个应用在一个邮箱上同时最多 4 个请求，10 分钟最多 1 万个；超了回 429，`Retry-After` 写着等几秒。
- 任务移到别的列表，ID 就变了。
- “我的一天”、列表的分组、手动排的顺序和共享的成员，接口里没有。
