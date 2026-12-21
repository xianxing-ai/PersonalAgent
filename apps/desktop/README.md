# Synstar Desktop

F20 固定校验使用现有工作文件夹设置。选定工作区、可信 Node 和 PowerShell 后，在「F20 固定校验」选择 TypeScript 契约、实现及对应文档。运行时使用已固定的 AgentArts 版本与已就绪的本机 Laya。在普通主对话中请求「用 F20 验证案例 f20-case」，按原授权卡批准本次来源和隔离检查。TypeScript 检查使用隔离副本和应用随附的固定编译器。成功需要独立核对原文件、候选样例及校验回执，结果只交回对话。

2026-11-07 MOD-19 打包与安装脚手架（review）：
声明生产打包配置 `electron-builder.yml` 与 `package.json` 的 `build` 字段，配置保守 NSIS（普通用户权限 `asInvoker`、自选安装路径、卸载保留用户数据）；增加 `package:win` 脚本；通过 `scripts/release/packaging-scaffold.check.mjs` 静态校验配置完整性与敏感文件（`.env`、`credentials`、`*.pem` 等）排除。运行命令：`npm run check:packaging-scaffold`。本片仅为脚手架声明，真机安装与打包后内置 SQLite 仍未验收，不可发布。详见 [MOD-19-PACKAGING-SCAFFOLD-20261107](../../docs/modules/MOD-19-PACKAGING-SCAFFOLD-20261107.md)。

2026-10-27～28：普通设置入口、Solid Glass 材质、Windows 窗口圆角、简化配置默认值、默认工作文件夹与工作区星云重绘优化，见[实现与验证边界](docs/SOLID_GLASS_SETTINGS_20261027.md)。

2026-10-27 / Issue #523：在 PR #522 上改用原 Runtime 检查点索引读取持续工作流，后台维护按宿主独立节流和防重入；事件与待办仍走原 120ms 入口。修复前后测量、Windows GUI 与验证边界见[修复记录](docs/DESKTOP_IDLE_POLLING_ISSUE523_20261027.md)。

2026-10-26 会话持久化移交候选（review）：Conversations 的同步 API 与内存视图保留，私有 SQLite 增量保存消息、草稿、偏好及 UI 任务链接；TaskRuntime 仍是任务与执行事实来源。旧 v1～v4 只读启动不迁移，首次修改经原字节备份、事务导入和独立读回后写入旧版拒绝的 v5 marker；ready 缺库拒绝空建，未知提交冻结并核实。Main 最终退出接线已在候选中，Windows 打包与真实用户资料迁移未验收。

来源 Windows/Node24.15 合成 10k×2KiB 样本的 append P50/P95 为旧版 49.05/56.92 ms、候选 1.50/7.36 ms；同时首次迁移 957.32 vs 69.67 ms，重开 195.07 vs 67.293 ms，峰值 RSS 336.391 vs 158.492 MiB，关闭后 marker+backup+DB 60.861 vs 21.154 MiB。逻辑 payload 减少不代表物理 I/O，canonical 消息 Map 仍常驻，不能据此宣称内存或启动改善。最新完整 v5→v4 历史导出尚未实现，禁止删库/marker 或直接恢复旧备份假称保留新历史。

已接收源码与回执并三方整合到 main `934b7c44` 的候选；来源尚有 65 项未交付的 A12 输入与 main 不同/缺失，完整原始日志未提供，不能称完整 Windows 工程复原或继承 A12 全绿。移交时待验的两项 GUI smoke 已在本次 Issue #523 本地修复中补跑通过，详见上方记录；公共 SQLite Evidence 仍 pending，PR376 stub 不证明实际 Root 生命周期。Linux 验证单列，不提升接口冻结状态。[ADR-0041](../../docs/adr/0041-desktop-conversation-incremental-persistence.md) 仍 proposed。

2026-10-23：界面快照中的同步权限检查、空闲待办广播和高刷新率 Canvas 绘制修复，见[范围、权限边界与验证](docs/DESKTOP_PERFORMANCE_20261023.md)。已完成本地体验，进入 PR 审查。

2026-10-21 新邮件、明显天气变化的订阅与本机 Laya 提醒判断，见
[接线、使用和验收边界](../../docs/competition/CONNECTOR_CHANGE_TRIGGERS_20261021.md)。
仅在原工具审批后持续读取，poll-only 不等于远端推送；其他连接器和默认云闭环分别验收。

2026-10-23 / Issue #506：邮件变化按实际确认的 `mail.inbox` 页合并，首次完整读取仍只建立基线；每页新增邮件创建一个本机 Laya 判断任务，不逐封创建任务，也不把私人信头送到云模型。长页在同一任务内分组串行检查完整信头，保留原期限和门槛，任一组无法确认则整页暂缓。未开工的旧单封事件按同一原读取页合并；已有判断、取消和通知回执继续沿原身份恢复。静默／暂缓判断不进入聊天流，需要提醒时只走已有通知中心与渠道。关闭邮件变化提醒可在「通知与打扰」选择「连接器」、标识填 `mail`，读取当前范围后将打扰模式设为「静默」并保存；不会关闭天气提醒或邮件读取。持续订阅本身仍可通过现有 `connector.watch.stop` 停止。离线 focused 测试已覆盖分页、去重、恢复、原来源权限与通知回执；真实账号与桌面最终验收仍由本轮集成执行，不以 Fake 回执替代。

## 2026-10-22 主工作区重新设计（review）

基于当前 main 制作黑白亚克力工作区：左侧为 Codex 式主／子对话侧栏，按真实状态分组，右侧默认显示连接器小卡片；顶部为贯穿整幅的星云光雾、星尘与立体轨道球横幅，主体仍为原亚克力背景。中央默认主对话，点子智能体原地切换到绑定的子对话并保留各自草稿。保留当前模型选择器、简洁输入框、会话和授权消费链，补回权限／请求批准和 Live 入口；Live 复用原语音面板，音频用途继续由原语音设置确认。独立交互预览明确标注演示数据，生产入口不虚构在线状态。用户已授权检查和展示最终画面后提交 PR。[范围与验证](docs/COMMAND_CENTER_PREVIEW_20261022.md)。

连接卡片继续消费真实宿主状态：天气卡通过原 Runtime/Policy/ToolGateway 查询和刷新已保存城市；知识卡打开原知识源设置，订阅区区分已配置、待重启与已接入。子智能体侧栏和分对话顶部提供停止按钮，沿原父子绑定取消当前真实 activeTaskId。青岛天气、只读本地知识源及两项公开 RSS 已分别记录真实验证；账户、执行授权和原生组件缺项仍明确显示，不由能力目录的 ready 状态代替。

每轮主对话及合法 Competition 子代理的设备时间、IANA/offset 和待办安全授权引导接线见 [#474 工作记录](docs/issue-474-time-context-20261021.md)。仅为原获准上下文出口的环境数据；统一提问卡消费仍按该记录依赖 #475，未授权能力不因此可执行。

2026-10-21：PUBLIC 参考、知识源、远程 MCP、Obsidian 应用配对与语音权限回调接入原任务同一卡。口头 yes/no 仅引导原卡；系统权限与真实配对继续使用原流程。实现、兼容变化及 Fake/集成验证边界见[权限回调记录](../../docs/competition/evidence/APPLICATION_PERMISSION_CALLBACKS_20261021.md)。

2026-10-21 Laya 设置「启动本地模型」修复：未配置云或邮件时也装配原本机服务管理宿主；仍仅管理员 Competition 设置可启动，保留模型发现、内存与停止门禁。真实模型健康、Synthetic 按钮验证和首次真实 UI 超时分别记录于[接线与验收说明](docs/laya-settings-startup-20261021.md)。

2026-10-17 审查回归修复与验证边界见 [PR #376 修复记录](docs/PR376_REGRESSION_FIXES_20261017.md)。


## 2026-10-17 窗口控件与布局修复

管理后台和大工作区统一原生最小化、最大化/还原及关闭操作；桌面偏好入口移至常规设置。窄窗口导航、短窗口空间和表单控件尺寸一并修正。实现边界、原生缩放矩阵和测试命令见[本次验证记录](docs/FRONTEND_LAYOUT_20261017.md)；`npm run test:frontend-layout --workspace=@personal-agent/desktop` 使用独立 Fake 配置检查实际窗口。

## 2026-10-21 模型与思考入口（provisional）

小面板与大工作区统一使用「模型名＋思考档位⌄」入口。菜单列出受信目录中的全部可用文本模型并支持搜索，不受首页精选列表限制；不提供不存在、不可用或非文本模型。后台设置页保持原有控件。

菜单首先显示模型名称、档位及唯一的粗滑轨，点击名称旁的小箭头再展开可搜索模型列表。移除单独的模型滑块和「执行步骤预算」控件。「默认模型组合」的六个档位会实际选择已配置模型：最低／轻度使用默认子模型，平衡及以上使用默认主模型；目标原生强度依次为 minimal、low、medium、high、xhigh、max，仅取当前模型公布的最接近枚举，同距离选较低值。目录未公布的参数不发送；少数档位可能使用相同原生枚举，但仍有不同执行深度。不按名称猜测新模型或自动推断性能排名。

默认模式保留设置中的主／子模型配置，每次执行从当前目录解析，改变默认配置后不会继续固定旧模型 ID。手动选择支持原生强度的模型后，滑块按该模型公布的枚举调整 `reasoningEffort`，并同步内部执行深度（none/minimal→0、low→1、medium→2、high→4、xhigh/max→5）；「默认」省略强度覆盖并保留执行深度。未公布原生强度的模型使用供应商默认，滑块仅调整执行深度，界面明确显示这一边界。

Fast 使用顶部闪电按钮，保持独立开关。模型、原生强度和执行深度复用现有 `conversation.model`、`thinking.update`，由一个队列串行保存。Desktop 私有 `conversation.model` 兼容增加默认预设载荷 `{modelId:'',modelSelection:'default',depth,fast,catalogRevision}`，宿主校验来源、会话、目录和档位后原子保存；手动选择不接受这些额外字段。拖动期间预览，释放后保存；中间提交合并，旧响应不能覆盖新选择。失败展示已确认的实际状态，部分保存不伪称全部成功；提交任务前等待设置保存成功。切换会话或目录会废弃旧界面请求。不改变 Core Schema、Runtime 编排、模型网关或数据库。

Conversations v4 兼容保留旧记录，增加可选 `modelSelection:'default'` 偏好；旧偏好不自动改写。首次启用前复制并核对同目录的 `.before-default-thinking-<digest>.bak`，保留原历史和草稿。旧客户端不认识此字段，回退须保留当前记录并移除该可选偏好或做迁移；启用前备份不包含之后新增的消息。

小工作区保留原有当前主对话，隐藏会话管理，主进程拒绝该窗口的新建、切换、归档、恢复；已有历史和草稿保留，不删记录、不迁移数据库。大工作区仍可管理独立对话。子智能体派发、完成提示和独立页面属于另一个工作包。

验证入口：`node --test test/default-thinking-selection.test.mjs` 经过实际控制器→main 偏好分支→Runtime→显式合成 AgentArts 传输，核对六档默认模型与强度、手动原生强度及供应商默认省略，共八个请求；也验证目录/会话失效、持久化、回退备份与默认配置变更。`node test/model-thinking-renderer-smoke.cjs` 使用实际面板/工作区源码、显式合成桌面桥和独立临时浏览器，验证粗滑轨、小箭头选模型、搜索、原生枚举、默认组合、保存失败/重试、Escape 焦点及 251px 深浅主题。可用 `PA_PICKER_BROWSER` 选择已有 Playwright 浏览器渠道，`PA_PICKER_TEST_OUTPUT` 指定仓库外截图/结果目录。

完整产品脚本 `node test/native-reasoning-slider-smoke.cjs` 加载实际 Electron main、Preload、面板、工作区及 Runtime，使用独立 userData 和显式合成传输；核对手动模型及默认轻度档的委派执行与主对话汇总请求，全局默认配置不得被改写。它还检查目录扩展模型、工作区独立选择、单滑块、窄屏及页面/控制台错误。可用 `PA_SLIDER_TEST_ELECTRON` 指定已有 Electron。本独立分支在固定 `bff06880` 新构建后，72 项定向测试、Desktop typecheck、架构 3/3 及实际 Electron/Renderer 两脚本通过；原移交树的 74 项保留为历史结果。首次安装 DNS 和单项 TEMP rename 的外层限制及必要重试分别登记于[接手与验证记录](../../docs/competition/evidence/MODEL_THINKING_PICKER_REVIEW_20261021.md)。请求回执证明接线，不代表供应商真实推理质量或平台验收；没有真实模型、麦克风或外部账号调用。

2026-10-20 交互优化工作包：统一侧栏、表单、按钮的悬停／按压／焦点反馈，设置切页采用可取消的短淡入；普通快照保留常规和外观页的交互节点。系统及应用降低动效时取消过渡。交付与证据范围见 [交互优化记录](docs/INTERACTION_POLISH_20261020.md)。已通过 PR #440 合入 main。

悬浮球小面板使用连续的玻璃材质：Windows 11 22H2 及以上通过原生 Composition 视觉层模糊背景并裁剪四角，其他系统、缺少构建环境、减少透明度或高对比度模式保留可读的不透明圆角底色。对话和输入区分行布局，菜单保持实心背景。扩大后的工作区与设置页面继续使用不透明主题；不改变 Runtime、语音或会话执行规则。[当前交付、环境要求与验证](docs/PANEL_LIQUID_GLASS_20261021.md)，[原材质版本记录](../../docs/modules/DESKTOP_PANEL_GLASS_20261019.md)。

2026-10-18 子智能体工作包：Competition 主对话启用真实 Runtime 子任务委派；大工作区移除任务输入区，最多两行最近入口，“更多”查看全部持久历史。每个独立子对话都有输入、发送、停止及追加消息记录，后续消息创建新执行且保留原任务终态；小面板仅首次完成时短暂提示。139 项定向测试和实际窗口检查通过，未发送真实模型测试消息；完整内部模型逐轮记录仍不可读。权限与恢复限制见 [工作包说明](docs/live-task-visibility-20261018.md)。思考滑块及单主对话管理另由独立工作包交付，未在此冒称已经集成。

<!-- current-design-20261013 -->
> 本文按所记版本阅读，API/阶段/验收事实保留。当前依据：[完整主架构](../../docs/design/workflow-architecture-20261013/DESIGN.md) · [28功能流程](../../docs/design/workflow-architecture-20261013/WORKFLOWS.md) · [连通图](../../docs/design/workflow-architecture-20261013/index.html) · [接口状态](../../docs/interfaces/CURRENT_INTERFACE_CATALOG.md) · [协作规则](../../CONTRIBUTING.md)。Competition 由 AgentArts 负责 Agent/Workflow 构建、编排、评估与部署；本机 Laya 保留邮件/天气提醒选择及默认编码修复的既有有界判断，并可对当前已观察窗口的有限控件提出建议，独立 Local Profile 仍为实验候选；本地Runtime保留Policy、ToolGateway、TaskRuntime及Evidence。具体节点、领域资格、外部比赛资格与真实验收分别核实，AgentArts失败不得静默回退Local Profile。常规 PR 首轮须有合资格非作者有效批准，后续仅修复 CI 的提交保留批准；Owner具体PR审核例外须留记录，必需技术CI不豁免。

## 2026-10-16 远程 MCP 原生管理与生产装配（provisional）

Competition 后台顶栏新增「远程 MCP 管理」，打开独立 sandbox/contextIsolation 窗口。普通页面只能打开窗口和看到布尔状态，不能调用管理 IPC 或读回密钥。管理窗口支持导入服务定义、加密保存短期凭据、原生确认连接、创建/审核单次只读任务、原任务结果/Evidence 引用读回、停止、断开和撤销。无真实云端调用；不自动向 AgentArts 公布该工具或导出结果。

使用步骤：

1. 从已审查的本机 JSON 导入定义，顶层只含 `endpoint`、`server`、`tool`、`directoryDigest`。结构与下节配置 API 一致，`tool.descriptor.name` 限 `mcp.remote.*`，含对象输入/输出 Schema、版本和必要 scopes。摘要用 `@personal-agent/mcp` 的 `remoteMcpDirectoryDigest(tools)` 对真实工具目录计算，不接受自动信任发现的工具；文件不能含 token 或额外字段。
2. 在独立窗口输入已有短期 token 和规范 ISO UTC 到期时间（空 token 明确不使用凭据）。原生确认固定地址/版本/目录后保存；保存不联网。定义、Schema 或凭据变化后，正常退出并重启，重新装配 Runtime；不热换旧任务 Schema。旧格式中不在远程命名空间的配置保留原密文并报告不可用，需显式导入符合命名空间的新定义。
3. 点击「确认连接」，原生确认仅开启本次会话。连接不授予工具执行；重启后默认断开。后台未初始化原 Runtime 时仍可保存，试调用明确不可用，不创建另一套 Runtime 或静默回退 Local。
4. 输入业务参数，创建本地审批任务；审核原任务的工具、参数与 revision，再原生确认批准一次或拒绝。ToolGateway/Policy 执行和 SQLite/Evidence 继续是事实来源；重启可选原任务读回，不重放。旧会话待审批任务无法以新会话许可执行，应拒绝并重新提交。
5. 断开中止待连接确认；撤销先废止内存凭据，再清除本机密文。删除失败报告未完成，原任务记录保留；不声称撤销服务端签发的 token。

`npm run test:remote-mcp-product-smoke --workspace=@personal-agent/desktop` 使用实际产品 main、Preload、独立管理窗口、Electron safeStorage 与 SQLite，经过两次重启验证默认断开、批准前零调用、一次执行、原结果读回、旧审批拒绝和撤销。原生对话框响应为显式合成适配，HTTPS 请求由测试专用入口映射到本机 HTTP 合成服务；这不是远程 TLS/OAuth、真人确认或 AgentArts 验收。测试入口不进入生产 main。详见[本包记录](../../docs/modules/MOD-06-MANAGEMENT-20261016.md)。

## 2026-10-16 远程 MCP 加密配置与宿主装配（provisional）

`electron/remote-mcp-config.js` 的 `createRemoteMcpConfig({userData,safeStorage})` 仅供受信主进程调用。严格保存固定 HTTPS endpoint、服务/工具/schema、目录摘要与可选已签发 token/expiry；全量配置通过现有 Electron safeStorage 加密并原子替换。`snapshot()` 不返回地址、凭据或引用；`hostConfiguration()/binding()/secretStore/revocationSignal()` 是 host-only 端口，不能暴露为 Renderer 通用 IPC。

保存不联网、不连接、不授权工具。每次成功轮换递增 revision、更换 secretRef 并撤销旧 host；保存失败保留旧文件与旧状态。每次加载生成独立会话 nonce，重启默认断开，旧 envelope/许可不能恢复执行。`revoke()` 立即禁用内存访问并尝试清除本机加密文件，删除失败报告 `revoke_pending`、保留原文件；不声称已撤销服务端 token。单 userData 由一个主进程拥有，不支持并行配置写入。

`createDesktopRemoteMcpHost({config,confirmConnection,fetch?})` 复用原 bound host，默认拒绝连接。受信原生确认回调只看到 endpoint、服务/工具标识、目录摘要与是否有凭据；异步确认后重验配置/取消/期限，断开或关闭能阻止迟到确认。连接后 `arguments(businessArguments)` 提供当前 envelope，`tools` 经既有 RuntimeApplicationOptions.tools 接入原 Policy/ToolGateway。原生连接确认不授予工具执行许可，配置改变后必须重装配，不能热换已注册 schema。

此处为 #371 的宿主首片记录，当时未新增 Renderer 页面/IPC 或默认生产装配；本分支后续管理入口见上节。确认回调单测为显式合成替身；真实远端与 OAuth 未验收。Competition 的本机 HTTP + SQLite Runtime 审批/重启测试与真实 Electron safeStorage 双进程测试分开记录；既有 Local 窗口回归不能替代比赛验收。

构建依赖后执行：

```powershell
node --test apps/desktop/test/remote-mcp-config.test.mjs tests/integration/remote-mcp-host-runtime.test.mjs
npm run test:remote-mcp-storage-smoke --workspace=@personal-agent/desktop
```

真实 safeStorage 烟测用两个隔离 Electron 进程和公开合成 token，正常 `app.quit()` 关闭并读回忽略目录的 receipt；没有工具或模型调用。首次加密后立即强制终止可能使 Chromium 加密状态未落盘，恢复将为 unavailable、保留原密文；本包不承诺首次保存后的崩溃恢复。详见 [ADR-0031](../../docs/adr/0031-remote-mcp-host-configuration.md) 与[验收记录](../../docs/modules/MOD-06-HOST-CONFIG-20261016.md)。
## 2026-10-16 V5 当前验收状态

本次 r3 真实验收已取得 AgentArts 公网 WSS Upgrade HTTP 101，并通过文字任务的原生推理强度 low 调用。实时语音 runner 使用公开 PCM 完成整轮，结果为 passed；这不代表已通过实际麦克风、扬声器或设备交互验收。Qwen 完整子任务派发仍在复测，当前不宣称通过。

当前主通道、模型选择、持久化配置及验收边界见 [Desktop AgentArts Models V5](../../docs/competition/DESKTOP_AGENTARTS_MODELS_V5.md)；本轮原始回执与结果入口见 [V5 验收证据](../../docs/competition/evidence/desktop-agentarts-v5-20261016/README.md)。下方 2026-10-09 WSS 说明保留为历史记录，其中“公网 Upgrade 尚未证实”等结论仅描述当时状态。
## 2026-10-17 窗口控件与布局修复

管理后台和大工作区统一原生最小化、最大化/还原及关闭操作；桌面偏好入口移至常规设置。窄窗口导航、短窗口空间和表单控件尺寸一并修正。实现边界、原生缩放矩阵和测试命令见[本次验证记录](docs/FRONTEND_LAYOUT_20261017.md)；`npm run test:frontend-layout --workspace=@personal-agent/desktop` 使用独立 Fake 配置检查实际窗口。

## 2026-10-09 自有镜像 WSS 消费增量

Competition可信主进程已消费WSS传输及连接状态，此接入仍为 **provisional**。启用`PA_AGENTARTS_TRANSPORT=wss`时，必须显式提供`PA_AGENTARTS_WSS_URL`，没有自动推导的公网地址，也不会依次试探不同路径。地址限定同一 HTTPS 网关 origin 与运行时名称，只接受`/runtimes/{runtimeName}/ws`或`/runtimes/{runtimeName}/invocations/ws`这两个精确路径；明文、跨源、URL认证信息、查询参数与其他路径均拒绝。

官方目前只确认镜像内的`/ws`容器入口。直接公网`/runtimes/{runtimeName}/ws`没有已验证依据；`PREFIX_MATCH`的`/runtimes/{runtimeName}/invocations/ws`只有普通请求映射依据，WebSocket Upgrade 转发尚未证实。两个配置候选均不能据此宣称华为公开 WSS 已支持；实际公开地址、Upgrade、鉴权与连接生命周期须另行验收。

`PA_AGENTARTS_APP_TOKEN`与镜像`PA_AGENT_WSS_AUTH_TOKEN`匹配并只留在受信环境。`PA_AGENTARTS_HTTPS_FALLBACK=1`明确允许证明未发出invoke的连接失败使用同部署备用。降级/认证失败/未知核实可见，未知任务不会重发。既有未配置消费者保留HTTPS兼容。配置、实际TLS连接、Runtime和Desktop合成验证分别记录，不代表华为公开WSS或物理窗口验收。具体接口与余项见[镜像接口](../../docs/competition/OWNED_IMAGE_INTERFACES.md)。


本地 [MOD-08K](../../docs/modules/MOD-08K-BACKUPS-INDEX-PLUGIN-01.md) 接通私人 SQLite
备份清单与逐事实删除。备份放在 userData 的 `private-memory-backups/*.sqlite`；不自动
创建，新增应用副本须登记。清理保留无关事实，失败或登记失联时不报告完成。
整篇 Wiki 写回备份按用户选择保留，不能证明无关时明确显示删除仍未完成。
Knowledge 索引仅在内存、总正文最多 8 MiB；删除私人事实和撤销来源会清空缓存。
插件安装包由 `apps/obsidian-plugin` 构建，当前没有插件 Runtime 配对或真实宿主验收。

Wiki 来源增量（[MOD-08H](../../docs/modules/MOD-08H-WIKI-MEMORY-PROJECTION-01.md)）：
Competition 私人记忆与知识工具共用受信知识源，原生目录选择与加密配置可在重启后复用；
切库、停用或撤销阻止旧引文保存与消费。摘录及更正仍逐条原生确认，任务仍逐任务确认。
新鲜第一页及消费前验证来源，已知变化显示“来源已变化”，缺失/扫描失败不自动删除。
无新增云调用；旧格式事实继续可管理与删除，消费需重新检索确认。

Wiki 写回增量（[MOD-08I](../../docs/modules/MOD-08I-WIKI-WRITE-RECOVERY-01.md)）复用既有
受控精确补丁工具。正文成功与记忆投影完成独立记录，重启恢复只做来源重校验；管理页核实
原任务时可见投影是否仍待恢复。新摘录仍逐条确认，不自动写入 Memory 或发送云端。

后续 [MOD-08J](../../docs/modules/MOD-08J-WIKI-SOURCE-MONITOR-01.md) 装配后台只读来源
检查，使用现有定时入口每 30 秒检查一次，并展示状态。仅校验原确认记忆，新增笔记
不自动形成记忆；缺失与扫描失败保留历史，不删除文件。尚无完整全文索引或安装插件。

> 维护入口（2026-10-07）：项目主要负责人为 zemeng；当前分工以 [模块分工](../../docs/MODULE_ASSIGNMENTS.md) 为准，最新状态见 [ROADMAP](../../docs/ROADMAP.md)。历史日期、作者和验收结论按原记录保留。

## 2026-10-11 球体、反馈与键盘操作继续交付

PR #302 已于 2026-10-08 合并，当前主分支为 `e86bac5`；下文旧日期的“未合并”记录保留当时基线。新成果沿原 PR #313 和 `desktop/orb-motion-settings` 交付，尚未合并。 当前最新完整检查固定4225dd1：799项/788通过/11跳过、typecheck通过，全部1116 tracked文件hash和HEAD前后相同；任务取消、定位反馈、首次状态恢复和标准按钮激活增量详见下方本日记录。

- 真实任务的审批、外部核实、取消等待优先于 Live 球体视觉；历史完成任务不遮住当前 Live 标签。Compact 与 Workspace 使用现有降低动效偏好，隐藏期间快照和偏好更新不重启动画；点击动画不在恢复动效后重播。
- 面板错误反馈不会被普通状态快照抹去；提交结束不会清空期间新增的草稿。停止请求跨 DOM 更新保持禁用，失败可重试；复制、定位等操作恢复同一对象的键盘焦点，不跳到另一个任务。
- 旧 Workspace 快照不会覆盖已推送的新状态。拖动结束、切换面板拖动、窗口重载或销毁使迟到的 Orb 启动失效；不能在松开鼠标后恢复跟随。Compact 操作失败用标题与可访问标签提示，保留实际 Task/Live 状态；旧请求不能覆盖新反馈。
- 面板新手势拥有独立身份，只有实际开始新拖动才转移Host归属；普通点击不阻止旧已松开手势的清理，旧拖动启动回包不得移动或结束当前新拖动；页面卸载后不补发移动/结束。Goal列表区分创建、修改及任务身份，短ID碰撞显示完整ID，取消和迟到读回仍绑定原任务。
- Workspace设置按模型与完整思考参数对分别追踪当前请求；保存失败回填最新已观察值，旧拒绝不覆盖新请求或尚未提交的滑块值。普通音频快照保持待保存意图，成功重试只清本组自己的旧错误；不新增IPC或任务。
- 面板思考参数保持原逐次输入保存方式，旧成功或失败不覆盖新意图；模型菜单内按Escape回到可见模型按钮，菜单外保留原关闭面板行为。头像异步读取在继续编辑、取消、关闭或卸载后失效，不能用旧回包覆盖新资料。
- 外观页普通快照保留原主题与降低动效控件，按住Space或鼠标期间不丢动作；降低动效复选框有明确可访问名称。设置与快捷键页只在同页HTML未改变时复用导航，实际状态改变仍重建，其他模块页面保持原行为。
- 主动建议在完整公开review、许可、待处理状态和最终HTML均未改变时保留原动作节点，按住Space或鼠标期间不丢一次操作；selected、来源、回执或新公开字段改变仍重建，未知受理继续锁定，不增加任务或审批权限。
- 窄设置窗口保留 118px 侧栏，品牌和搜索提示完整可见，搜索框使用原主题焦点令牌。实际112×112球体页面使用内侧焦点圈，8组主题/降低动效前后组合可见，Enter/Space各触发一次；Proactive 音频快照更新保留同一非审批动作的焦点，不抢输入和终态操作。配置保存、业务表单和权限边界沿原入口。

Node 24.15.0 下根树固定源码 `9cd32d8` 的完整 Desktop 测试为799项：788通过、11跳过、0失败；类型检查通过。2026-10-11 01:22:46Z至01:23:28Z检查期间HEAD与全部1115个tracked文件哈希前后相同，原日志SHA256为`d526df2f036a7855fb6b55cba844c4c7d1df912ccb156ddeabfda534b0e2b4e1`。此前Workspace786、Panel793、Profile799和根5d0e5bd各自冻结阶段证据保留，不用旧阶段结果代替最新源码检查。Chromium加载原页面，验证错误反馈、连续键盘操作、目标任务身份/窄屏、拖动新旧回包/卸载、隐藏/显示、降低动效、外观held-key/pointer、设置导航与主动建议手势/绑定失效；18组布局压力和16组主题/键盘焦点组合保留原证据。桥接、窗口、屏幕和音频流为明确替身；头像读取是合成FileReader与隔离浏览器存储，CSS viewport压力不等于Electron字体缩放。

原 Electron 与工作区 smoke 均实际失败：当前 Linux 环境通过 `npm ci --ignore-scripts` 安装依赖，脚本启动的 `electron.exe` 不存在，且无 Xvfb。原失败日志保留；Windows 原生窗口、多屏/DPI、物理音频与真实云服务仍未验收。新增消费者证据位于隔离工作树 `.cache/desktop-noon-{panel,hide,refresh,action,orb-pref,drag,workspace-hidden,orb-operation}-fix/`；合成验证不能替代现场验收。

## 2026-10-07 原功能源码核对

本节核对 `main@4b5ec614` 已有入口；当前开发 PR #302 尚未合并，其新增修复不能记为该基线已交付。下文旧日期的记录保留原验收范围，模块状态继续为 `in_progress`。

| 功能 | 已有源码与消费入口 | 具体剩余边界 |
| --- | --- | --- |
| 桌面本机设置 | [DesktopHost](electron/desktop-host.js) 提供托盘及后台的“桌面设置与恢复”、偏好读取/保存、窗口恢复；[设置页](src/desktop-settings/settings.js) 和 [外壳](src/ui/desktop-shell.js) 消费本机偏好 | 这是 Desktop 本机设置，不是 Runtime `settings.get/update`；后者仅有 Schema/Fake，生产握手不公布且调用返回 `UNSUPPORTED_CAPABILITY`。物理多屏/DPI、真实崩溃及快捷键冲突仍须 Windows 验收 |
| 授权管理 | [后台](src/features/admin/view.js) 消费待处理审批、公开 `approval.list` 的脱敏分页历史及一次性允许/拒绝；[受信宿主](electron/evidence-host.js) 逐次检查会话与任务归属，消费已有宿主元数据读取和授权撤销端口并核对 grant 删除读回 | 不提供原始参数或 Evidence 内容；宿主撤销不是新增 wire operation，也不代表跨任务持续授权或完整凭据管理已完成 |
| AgentArts 配置与状态 | [后台模型页](src/features/admin/agentarts-model.js) 展示配置状态，并挂载 [配置控件](src/app/agentarts-controls.js)；[主进程配置](electron/agentarts-config.js) 负责 HTTPS 目的地校验、加密保存、恢复与撤销，配置路由消费 Runtime 启动结果并提示是否需重启 | `configured` 表示已持有配置，配置快照的 `runtimeReady` 只表示目的地可供本机装配；Runtime 启动成功、云端连接成功和真实任务完成分别核实。真实 deployment/version/trace、工具回传及云端结果仍待联合验收 |
| 文字会话与 Live 历史 | [会话元数据](electron/conversations.js) 持久化面板/工作区任务归属、每会话思考/辅助模型偏好及 Live 发言；任务恢复使用公开 `task.list/conversation.list/approval.list`，状态仍由 Runtime 决定 | 当前使用 `desktop-panel`、`desktop-workspace` 两个固定会话；显式创建、重命名、归档、删除和重试关联尚无公开生产 API，不能由 UI 另建任务或会话系统 |
| SIS 与 Live 语音组合 | 主进程 `initializeSisVoice()` 已把 Huawei SIS 端口、同一授权 PCM 源、[Desktop 语音消费](electron/voice-input.js) 及本机 WAV 播放装配；听写仅填输入框。Live 使用独立可信宿主和显式开启入口，业务工作仍经过 Runtime/Policy/ToolGateway | 本机 `voice.record.*`、播放及停止入口不等于生产 wire `voice.start/stop` 已公布；本轮未重新执行真实 SIS/IAM、麦克风、扬声器、Live 网络续连或 AgentArts 联合验收，也不撤回旧记录中用户确认听到 Live 的事实 |
| 有界唤醒 | 根 build/锁文件已包含 `@personal-agent/voice-wake`；`@personal-agent/voice` 已公开 `bindVoiceWake`、共享 PCM 端口和 Windows System.Speech 限定词检测器 | Desktop 尚未注册 `WakeLifecycleController`、可信唤醒授权和检测器组合，也没有显式启用入口；需先按已公布端口确认组合方案。中文识别器可用性、实际命中、误触、回声和设备释放另需 Windows 实测 |
| 受控编程工作区 | [WorkspaceConfigHost](electron/workspace-config-host.js) 与 Worktrees/环境控件已消费受限枚举、读取、补丁预览/暂存/条件应用及固定命令；许可绑定本次进程、任务 checkpoint 与代次，撤销不复活旧任务 | “写入和命令未交付”是历史状态；当前能力仍受权限、平台和已有文件限制。Artifact 服务、真实项目补丁/命令、Windows 恢复与 AgentArts 联合验收未完成，详见 [工作区设置边界](../../docs/modules/MOD-18-DESKTOP-WORKSPACE-SETTINGS.md) |

本节通过源码、公开接口目录和入口归属核对更新；没有运行真实云服务或设备验收。生产设置/连接器 wire API、会话管理 API 和完整持续授权仍按 [接口目录](../../docs/interfaces/CURRENT_INTERFACE_CATALOG.md) 保持未公布边界。只读 AgentArts 状态页及唤醒首片的旧模块说明是历史增量记录，不能据其中“未接线/未纳入根 build”的旧结论否认当前已存在的代码，也不能据新代码宣布整个模块完成。

## 语音设备释放与配置编辑

### PR #302 的唤醒增量（2026-10-08；2026-11-10 已在 main）

上表保留 `main@4b5ec614` 的基线含义；该提交没有 Desktop Wake 宿主。PR #302 已以 `cc64ebdf` 进入当前 main：`initializeSisVoice()` 装配 [Wake宿主](electron/wake-voice-host.js)、共享授权 PCM 及限定词检测器，并提供可信面板的显式 `voice.wake.enable/disable`。单次许可最多 10 分钟，隐藏面板、撤销、停止或释放未确认仍按原生命周期处理，唤醒后的听写只填输入框。中文识别器、真实命中/误触/回声和 Windows 设备释放仍需现场验收。

本轮补充了活动任务拒绝退出前的资源保护，以及SIS配置保存失败时保留可显式重新启用的旧Wake宿主。原启动、晚到任务和未知释放守卫保留，不自动续退或复活许可；保存后资源释放未知不回滚已保存配置。原公开消费者及合成端口检查分记于[本轮集成交接](../../docs/modules/MOD-27-28-INTEGRATION-HANDOFF.md)，不能当作真实设备或云验收。

晚到任务阻止退出后，显式成功配置新的语音宿主会重新建立该宿主的退出清理归属；下次显式退出取消新宿主尚在识别的请求。初始化失败或旧资源释放未知仍保留原守卫。检查使用实际公开Voice/Config组合和合成ASR、app及设备回执，不证明物理设备验收。

### Goal审批到期的界面恢复（PR #302 未合并增量）

Goal任务只在原公开审批记录的身份、任务、工具、revision与状态全部匹配时展示原期限。期限缺失、无效或已过期时不提供批准/拒绝按钮；页面打开期间到期也会更新，点击时再次检查。刷新和取消目标任务仍可使用，已受理或受理未知的写入继续锁定，不能重复提交。界面时钟检查不替代Runtime原审批期限守卫，也不改变原授权或图版本；真实Runtime/SQLite与原完整HTTP页面的合成期限验证另记于本轮交接。

Live 输出和麦克风采集在确认音频上下文关闭（采集还需确认所有轨道停止）前保留当前设备归属；释放未确认时阻止新会话。单个清理步骤失败仍继续尝试释放其余资源，迟到回调和已注销页面的命令不会重新开启设备。停止语音继续与 Runtime 任务取消分离。

Live 的软件回声保护持续到当前播放队列排空并经过原尾窗；排空回执绑定本次标识，过期回执不能结束新播放的保护。此保护不等于声学回声消除；播放期间开始、转写在尾窗后才到达的语音仍需单独处理和验收，物理设备验收未完成。

Live 配置保存期间可继续编辑。保存成功后，新修改保留为未保存草稿，宿主刷新不覆盖它；没有新增修改时才关闭设置并接受后续读回。正在处理的保存和界面启停请求不会重复提交。

上述边界由 `test/live-voice-playback.test.mjs`、`test/microphone-capture.test.mjs` 和 `test/live-voice-controls.test.mjs` 的合成测试覆盖；它们不证明 Windows 麦克风、扬声器或真实 Live 云端验收。

### 隐藏面板后的听写恢复（PR #302 未合并增量）

隐藏、主页面导航或 renderer 崩溃时，主进程请求关闭唤醒并取消活动的手动听写；
`cancelCapture` 中止该次会话，随后等待采集、识别和相关资源的释放确认。
迟到的旧听写不能重新填入草稿；停止语音不自动提交或取消 Runtime 任务。
仅隐藏同一存活面板保留当前输入草稿；导航重载和崩溃不承诺草稿持久化。
重新打开面板不会自动恢复 Wake 或录音，须在有效 SIS 配置及释放确认后显式开启；
原唤醒许可的取消与期限继续生效，不能借重开延长或恢复旧许可。
释放未确认时保持设备门禁；退出或重启不能作为物理释放已验证的回执。
此说明对应尚未进入 main 的 [PR #302](https://github.com/zemeng5208/PersonalAgent/pull/302)，
不改变旧设备验收记录；实现与现场边界见 [MOD-14](../../docs/modules/MOD-14-VOICE-SESSION-01.md)
和 [MOD-15](../../docs/modules/MOD-15-WAKE-LIFECYCLE-01.md)。

## 2026-09-27 当前语音与主动提醒增量

本轮按 Competition Profile 区分两个入口：麦克风使用 SIS 听写，只填入可编辑输入框，
不自动发送；波形按钮和可配置快捷键开启原生 Live，千问负责连续听说，业务工作继续
由 AgentArts 与本地 Runtime / Policy / ToolGateway 处理。用户本轮已确认听到 Live
并能正常对话。期间几次停止是主代理操作，不能作为 Live 自行断连的证据。

Live 双方发言与文字混合展示、持久化、去重、定位及续连的新增代码已完成定向离线验证；
当前运行进程尚未重载，不能据此宣称关闭重开、应用重启和真实网络续连已验收。
“电脑操控”页主动监控与云分析目前只有接口和逻辑离线验证，尚无实机云链验收。
监控设计为只读 CPU / 内存、30 秒采样、本次应用会话最长 8 小时；开关默认关闭且不跨重启恢复。
显式开启云分析后，持续压力可触发最小脱敏指标的 AgentArts 分析，亦可手动请求；
实际系统调整仍须经过 Policy 和必要审批。配置、采样、云分析与本地执行分别验收。

邮件、订阅与社交变化进入带来源的事实与目标影响链；Laya 负责已授权范围内简单低风险的
自主分类与决策，Agent 汇总重点和处理结果。这是本轮要求，尚不能据此声称连接器闭环
或千封吞吐已验证。具体证据和继续入口见 [本轮记录](docs/live-proactive-20260927.md)。

下文保留历史里程碑；旧 SIS 播报与旧语音交互说明不替代本轮原生 Live 的验收。

MOD-11 / MOD-12 / MOD-13，负责人 `zemeng`。桌面工作区增量已随 PR #25 合并，本地外壳增量随 PR #33 合并；PR #34 已将任务、会话和脱敏审批恢复迁移到公开 Client 查询。模块仍按未完成边界保持 `in_progress`。关联 PA-001、PA-002、PA-004，消费公共客户端和契约 `0.1.0-alpha.1`。

Desktop 只依赖[当前接口目录](../../docs/interfaces/CURRENT_INTERFACE_CATALOG.md)中已冻结的 Core Runtime Profile 1；事件通道、Host 生命周期和 Model/Agent/Tool 路径仍为 `provisional`，语音、设置/连接器生产路由、Windows Host 等未公布能力显示为 `unavailable`。

当前新增界面与集成只服务 [Huawei ICT AgentArts Competition Profile](../../docs/competition/HUAWEI_ICT_AGENTARTS_PROFILE.md)。正式比赛界面必须显示实际 profile、AgentArts deployment/version、trace 与不可用状态，不得把 Local/Fake 输出标成 AgentArts 结果，也不得静默回退。现有盘古/Local 配置界面作为可选历史基线保留，当前不新增功能且不进入比赛退出条件。

Competition 文字接线由可信 Desktop 主进程显式选择，不由 Renderer 决定。部署完成后可
仓库构建后运行根命令 `npm run start:desktop`，默认选择 `huawei_ict_agentarts`。缺少 AgentArts 配置时从模型设置保存加密凭据，保持该 profile；不自动切换 Local。可通过进程环境显式提供 `PA_RUNTIME_PROFILE=huawei_ict_agentarts`、
`PA_AGENTARTS_GATEWAY_URL`、`PA_AGENTARTS_RUNTIME_NAME`、
`PA_AGENTARTS_INVOKE_MODE=published` 和完整的
`PA_AGENTARTS_AUTHORIZATION` 请求头值。Authorization 只在每次云调用时由主进程
读取，不进入任务正文、Renderer 快照、日志或仓库。缺少或非法配置会让 Runtime
初始化或调用明确失败；Competition 模式不会回退到盘古、Local Agent 或 Fake。
Competition 的 `task.submit` 使用 30 分钟请求 deadline，以覆盖多工作流编排；该 deadline
仍由 Client 写入请求并贯穿 TaskRuntime 与 AgentArts 调用。本地取消或超时沿现有契约
传递：任务 deadline 到期时 Runtime 向协调与 AgentArts 调用传播终止信号，用户取消则
通过 `task.cancel`；提交调用本身超时不等于任务已经停止。上述路径均不自动重试，
远端是否停止仍需 AgentArts trace 独立读回。
Local 与 Fake 继续使用 Client 的默认 deadline。
管理后台原有盘古配置、测试和启停动作在 Competition 模式下会明确拒绝，避免把
Local 配置误写成 AgentArts 状态。

Competition 对话提交显式提供 30 分钟任务期限，覆盖云端工作流与本地后续处理；
回答提前完成时立即返回，用户仍可取消。状态查询继续使用 Client 的 10 秒 RPC 默认值。
此期限经公开请求传给 Runtime，不能把默认 RPC 期限误当成整个云端任务的执行预算。
#521 原先在 180 秒基线上采用 600 秒总预算；本次兼容整合将其作为最低预留，不缩短 #503 已有的 30 分钟，两种 Competition 模式均为 30 分钟；摘要确认及单次摘要请求仍各受 180 秒和原任务剩余期限约束。
子任务沿用原父任务的绝对 deadline，派发与恢复均不重新获得 30 分钟；云端未显式配置
`PA_AGENT_TIMEOUT_MS` 时同样跟随该 deadline。部署仍设置较短上限时会提前超时。

Competition 语音试用显式接华为 SIS 短音频 ASR 和同步 TTS，保持现有按键采集、
Runtime 文字消费和本机 WAV 播放。可信面板中的“华为 SIS 语音配置”只接受
`cn-north-4` 或 `cn-east-3`、对应项目 ID 和**独立的 SIS IAM Token**；
主进程用 Electron `safeStorage` 加密后写入当前用户数据目录，不向 Renderer
快照、日志或 AgentArts 请求暴露 Token。启动时也可由主进程读取
`PA_HUAWEI_SIS_REGION`、`PA_HUAWEI_SIS_PROJECT_ID`、
`PA_HUAWEI_SIS_IAM_TOKEN` 和可选的 `PA_HUAWEI_SIS_TOKEN_EXPIRES_AT`，已保存的加密配置优先。Token 到期后须在可信
面板更新；当前没有自动刷新。未配置或无法解密时明确显示不可用，不回退到
Windows 本地识别/合成。配置成功仍仅表示端口可用；SIS 云请求、麦克风、
扬声器及完整语音收发尚需一次真实验收。

Competition 工具目录由主进程从实际注册的工具生成。当前只选择
`workspace.read_text@1.0.0`，根目录固定在随 Desktop 提供的合成夹具目录，
且 `meeting-update.json` 必须仍是预期内容、可读取、未过期且任务未取消。
云端只收到受限输入 Schema；只有提案精确请求这一个文件，并经本地 Policy、
ToolGateway 与结果校验后，才会投影合成正文。原始工具结果、Evidence、绝对路径、
凭据和其他文件内容不外发。Goal 工具仍在受信宿主目标操作入口执行，本片不列入
云端可选目录；普通目标读写闭环等待各自已登记的公共接口和审批验收。
目录选中只证明本地合成读取条件，AgentArts 部署与真实调用仍须独立读回验证。
显式空 `PA_RUNTIME_PROFILE`、空/非法 `PA_AGENTARTS_INVOKE_MODE` 以及
Competition 与 `--fake-model`/`PA_DESKTOP_MODEL_MODE=fake` 的组合都会拒绝启动；
只有完全未提供 profile 时才保留既有 Local 默认，`--fake-runtime` 仍是显式离线入口。

## 已落地的界面

2026-09-06 外观更新：ORB-02 所有粒子固定纯白、满不透明度，正反面及所有任务状态保持高亮，不再随状态变暗或闪烁。原稿的点数、位置和尺寸保留；此前逐像素一致记录对应调整亮度之前的版本。

原版 ORB-02 示例引擎移植到 `src/features/orb/orb.js`：170 个 Fibonacci 球壳点、matrix 渲染。原版比选卡片没有使用 lattice 纬度环分布；不能把同名“规则点阵”布局替换进去。待机绘制参数保持原样，只在产品代码修正状态切换的 shape 取值及减少动效时的重绘。

球体窗口 112px，画布按原版卡片保持 132px 并居中（球面约 70px），避免缩小画布后点距变密。无窗口阴影、无球体模糊，透明边缘用径向渐隐。以球心 90px 检测靠近，420px 面板按工作区左右避让；拖动抑制展开，输入/点击固定。独立后台关闭不销毁 Runtime。冷光青与标准毛玻璃令牌来自恢复后的原稿；后台表格共享父层玻璃材质。

任务提交、快照读取、事件订阅、能力目录、授权决定和取消调用公共 SDK。桌面主进程普通启动使用项目内持久化 `TaskRuntime`，显式 `--fake-runtime` 才使用测试 Runtime；两者都通过 `@personal-agent/client` 握手。没有 UI 计时器伪造任务进度，状态由 `event.subscribe` 后的 Runtime 事件回读驱动。取消受理显示“正在取消”，终态以 Runtime 快照为准。停止播报是独立的 `voice.stop` 操作，不调用 `task.cancel`；SIS 未配置时保持不可用并提示配置原因。

安全页将待处理授权与已处理历史分开。历史通过主进程的只读分页入口读取公开、脱敏的 `approval.list`，每页最多 50 条，可刷新或继续加载更早记录；历史行不提供批准动作。授权响应成功后重新读回首批历史，不用界面猜测最终状态。此入口不公开原始工具参数或新 Runtime operation。

后台“模型”页已提供盘古 V2 的真实 API 配置与连接测试：Endpoint、模型、部署和 API Key 通过受限 IPC 发送到主进程。ModelArts MaaS 可填 `https://api.modelarts-maas.com/openai/v1`，适配器会追加 `/chat/completions`；点击“测试真实连接”才会发起实际请求。保存配置时 API Key 使用 Electron/Windows 加密存储，绝不进入快照、日志或前端；重启后会自动恢复，无法使用系统加密存储时会拒绝落盘。面板思考滑块和快速模式可在连接失败时继续调整，用于桌面测试，但 Runtime 尚未公开对应参数，尚未把它伪装成任务参数。

模型页使用“模型列表 → 添加或编辑”结构，并支持真实启停；停用后的模型不会用于新任务。管理后台提供个人、集成、编码、任务四组共 20 个导航入口，配备统一线性图标和导航搜索。主题和降低动效会在桌面窗口间同步；新增页面中尚未接入的服务显示明确状态，页面数量不代表对应后端能力已经交付。

## 运行

先在仓库根执行已有的 `npm ci` 和 `npm run build`。桌面 workspace 的 `postinstall` 会安装锁定版本的 Electron 二进制；桌面依赖由根 workspace 解析。若只单独运行本模块可使用：

```powershell
npm install --prefix apps/desktop --package-lock=false --cache .cache/npm
$env:electron_config_cache = Join-Path $PWD '.cache/electron'
node apps/desktop/node_modules/electron/install.js
npm start --prefix apps/desktop
```

普通启动使用 `.cache/runtime.sqlite` 中的本地 Runtime；显式联调命令为 `npm run dev:fake --prefix apps/desktop`。fake 标识常驻面板和后台，任务状态由“推进联调一步”手动驱动，测试数据仅在内存，本机联调配置在模块 `.cache`。无真实盘古、语音、外部账号调用。

`electron/runtime.js` 提供 `register({transport, now?, readEvents?, attachClient?})`，生产路径传入 `@personal-agent/runtime/application` 的传输对象；生产路径不会自动加载 testkit。托盘菜单可打开面板、后台或退出应用，关闭后台不会销毁 Runtime。Electron 44.2.0 仍是模块开发依赖，根 workspace、锁文件和打包流程待 goo122 统一集成。当前应用不含分发安装包。

## 验证与限制

2026-09-05：Windows / Electron 44.2.0；公共底座 build 通过；关键测试 2/2；Electron smoke 通过原生热区、收起、拖动抑制、面板/后台和任务取消流程。`orb-fidelity.cjs <原版设计目录>` 在 132px 原稿尺寸验证产品待机球体逐像素一致（170 点）。已直接观察实际窗口截图。Node 26.3.0 与底座声明的 Node 24.15.x 不同，目标 Node 版本待集成环境验证。


`npm test --prefix apps/desktop` 检查跨屏工作区定位和公共客户端取消到终态的语义。Desktop 改动按范围运行以下 Electron 验收：

```powershell
npm run test:smoke --workspace=@personal-agent/desktop
npm run test:workspace-smoke --workspace=@personal-agent/desktop
npm run test:runtime-application-smoke --workspace=@personal-agent/desktop
npm run test:text-smoke --workspace=@personal-agent/desktop
```

截图保存在模块 `.cache` 下的对应 QA 目录。真实模型、付费服务和外部账号仍需用户另行授权。

后台未连接的业务页显示真实空状态，不把设计稿的手写业务数据带入产品。盘古 Provider 已接入，但真实 Endpoint/API Key 需要在“模型”页显式配置和测试；思考参数仍待 Runtime 公共契约与根装配接入。SIS 语音仅完成代码接线，真实服务和设备未验收；外部 Runtime 进程/Named Pipe、全局快捷键、安装卸载仍待对应模块接入。当前玻璃为 CSS 材质；原生 Windows 桌面背景模糊未验收。多屏位置算法已测，物理多显示器/DPI 切换未实机验收。PR #25 已合并，但不代表 MOD-11/12/13 或 P0 全部完成。

## Competition 本机私人记忆确认

管理后台“记忆”页允许用户每次会话手动选择一个本机 Vault 文件夹并只读搜索。
当前生产桥在应用管理副本清单明确、删除维护可用时允许逐条确认写入；清单未知、存在
未接通的副本或删除维护失败时保持禁用。真实来源的端到端验收仍未完成。
主进程重新读取原文，同时展示来源、完整引文和摘要；确认后才通过 MOD-09J
写入独立的 `private-memory.sqlite`，同源更正使用精确版本。取消、超时、
来源变化均不写入。Vault 路径不保存，重启后需重新选择。私人事实不进入
现有公开 Goal 投影，也不是新 wire capability。任务消费另需精确任务、版本及原生许可；
AgentArts 发送还需单独的出机确认，保存记忆本身不授予消费或云端发送权限。
管理页可分页查看独立私人库中已保存的当前版本，无需重新选择 Vault；逐条删除前
原生对话框再次展示摘要和来源。受信宿主要求当前版本匹配，删除全部版本与相关
快照后截断 WAL，并读回确认；取消和过期版本保持原数据。此入口不删除 Vault 原文件。
若删除事务已提交但 WAL 截断受旧读者阻塞，管理页暂拒绝继续读取；重启后受信宿主
重试截断并检查删除标记，成功后才恢复列表。合成数据覆盖此故障与恢复顺序。

当前仅有合成数据的持久写入和删除测试；真实 Vault 只验证了只读检索与拒绝确认，
尚无用户逐条确认的真实持久写入验收。删除保障覆盖当前应用数据库、已登记任务副本
及精确收据；私人 Memory 源库尚无生产 backup/restore 路径，外部独立副本与已发送正文不在本机删除保证内。
验收步骤见 [本机私人记忆验收](../../tests/manual/desktop/README.md#私人记忆本机验收)。

私人记忆控制器关闭后释放会话 Vault，并拒绝新的搜索和已开始搜索的结果；
关闭期间尚未完成的目录选择不得重新安装来源。该检查不声称中断已经发生的系统文件读取。
合成回归与验证条件见 [关闭生命周期记录](../../docs/modules/MOD-09-VAULT-LIFECYCLE-20261008.md)。

## 文字交互垂直链路

显式 `PA_RUNTIME_PROFILE=local` 时，文字任务通过 Runtime Application 的 `task.submit` 入口执行已有 Agent、`ModelGateway` 和 Provider。普通启动的 Competition Profile 由 AgentArts 编排，辅助模型配置只用于其委派子任务。Desktop 主进程负责安全配置、IPC、事件订阅和任务展示；缺少配置保持不可用，不会生成假回答。`--fake-runtime` / `--fake-model` 的显式联调入口默认 Local，不能与显式 Competition 同时启用。

离线验收使用显式 Fake Model：

```powershell
npm run dev:text-fake --prefix apps/desktop
npm run test --workspace=@personal-agent/runtime
npm run test:text-smoke --workspace=@personal-agent/desktop
```

Fake Model 只验证 Runtime、Agent、持久化和桌面显示链路，不代表真实盘古连接已经验收。真实调用仍需在“模型”页配置并手动点击连接测试。

## 2026-09-06 桌面交互里程碑

本轮在 MOD-11 / MOD-12 / MOD-13 已有接入之上完成了可用的文字对话交互：Enter 发送、Shift+Enter 换行、重复发送、发送按钮状态、自动滚动和真实模型名称展示；任务回答改为用户气泡与助手正文的对话布局，不额外插入任务 UUID。助手回答下方提供复制、系统分享（不可用时仅复制分享文本）和本地点赞反馈。

正文完整性修复后，Desktop 不再从 `resultSummary` 尾部猜测并删除模型元数据：
回答按不可信字面正文展示、复制和保留，HTML 展示继续转义。旧 Local 生产者附带的
`[model=...; verification=...; tokens=...]` 可能作为普通文本可见；结构化元数据需由
公共接口另行提供，不能由摘要文本推断。本项不会改变 Runtime 结果或验证等级。

执行中的任务由 Runtime 状态驱动“思考中 / 执行中 / 整理回答 / 等待中”，左侧使用 3×3 黑色底格与白色扫光动画。面板标题栏支持拖动面板与悬浮球，并根据工作区尝试左右换边和上下避让。剪贴板写入由主进程受控 IPC 完成，渲染器仍不能直接持有密钥或执行 Shell。现有 ORB-02 粒子动画未在本轮改动。

验证覆盖文字任务成功、Provider 不可用、取消中的模型请求、Enter 与按钮提交、自动滚动、复制与点赞、思考动画、面板和悬浮球拖动、工作区约束、后台关闭和任务取消；单元测试、类型检查及 Fake Electron 冒烟在本地通过。真实盘古配置可以由 Windows 加密存储恢复，但真实服务可用性仍以每次连接测试和任务结果为准。

### 已知问题：屏幕边缘拖动后的透明命中区域

在当前 Windows 分辨率 / DPI 环境中，把组合窗口拖向右侧的上角或下角后，仍可能在悬浮球右下方留下透明但会拦截鼠标的区域。代码已避免在拖动中主动重设悬浮球尺寸，并增加视口上限回归检查，但用户实机仍可复现，因此本问题保持未解决，不能把“无透明余块”列为本里程碑完成项。

后续需要按实际 DPI、显示器工作区和 Electron 原生命中测试继续采样，分别记录 BrowserWindow 外框、渲染视口和透明像素区域；验收标准是右上、右下、多显示器及不同缩放比例下，球体外透明区域均不拦截桌面点击，同时球体和标题栏拖动保持可用。

## 2026-09-08：独立桌面本地增量（MOD-11/12/13）

对应 PA-001 / PA-002，仅补桌面本地能力，不修改 Runtime、公共契约、业务通知、会话或审批语义。托盘和后台标题栏新增“桌面设置与恢复”入口：

- 保存悬浮球、后台、大工作区和设置窗口位置；显示器移除/工作区变化时修正可见位置；悬浮球拖动结束可贴近边缘吸附，保留原尺寸与动画。
- 可设置悬浮入口置顶、靠近展开、可选 Ctrl+Shift+Space 显示悬浮球；同一 userData 只启动一个实例，第二次启动显示已有面板。
- 独立设置页支持系统/浅/深主题、减少设置页动效、中英文与跟随系统；后台导航/窗口控件支持外壳语言切换，业务正文不在翻译范围。字体缩放影响设置、后台和大工作区，不影响球体与小面板；原有外观主题入口保持原语义。
- 本机版本、Electron/平台/显示器信息、脱敏本地日志、显示/重载/最小化/最大化恢复。重载由用户明确选择，提示未提交输入会丢失；设置页自身异常使用原生恢复提示。

偏好和轮转日志在 Electron 当前 userData 下，不发送外部服务；测试使用独立 userData。没有改动 ORB-02 动画源码、小工作区玻璃样式或其缩放。

新增命令：`npm run check:desktop-local --workspace=@personal-agent/desktop`、`npm run test:desktop-local --workspace=@personal-agent/desktop`。本轮本地单元测试 6/6、桌面语法检查与架构检查通过；隔离 Windows/Electron 测试验证设置保存、中英文、120% 字体、球体 zoom=1、置顶、窗口控制、单实例、日志及重启后的偏好/位置恢复。设置页原生 capturePage 截图已观察，120% 字体未横向裁切；pageerror/console error 检查通过。

限制：恢复测试触发的是 render-process-gone 处理器，不是操作系统级真实崩溃；真实强制崩溃会断开 Playwright，未据此宣称真实崩溃恢复通过。物理多屏/DPI 切换、系统热键冲突与原有透明命中余块仍需相应实机验收。本轮不代表 MOD-11/12/13 全部完成，也未制作安装包或自动启动真实模型。

### 基础桌面验收维护

在已合并 PR #33 的 `58b3dc8` 基线上，`test:workspace-smoke` 的原生窗口居中、主题、工作区交互及截图流程本机通过；历史居中失败此次未复现，尚不能据此保证所有 DPI 环境通过。

`test:smoke` 已更新为现行 420px（窄屏收缩）面板和 20 项导航的精确列表。任务监控通过现有 `admin.open({page:'tasks'})` 宿主入口打开，保留任务表状态、后台关闭后任务仍存续及取消到终态的检查。Windows / Electron Fake Runtime 验收通过，包括悬浮热区、拖动、模型配置与启停、主题、搜索及页面错误检查；未调用真实模型服务。


### 2026-10-11：任务取消与定位反馈跨快照

面板和Workspace的任务进度刷新仅在相同完整Task身份、当前非终态/非取消中、无在途取消且动作结构一致时保留原取消按钮的连续连接，Space/指针操作保持一次原IPC。身份、状态、pending或动作变化仍按原方式重建，其他动作不会沿用旧节点。定位失败结果按Task、原错误文本和当前请求对象保存；跨进度刷新重新投影，旧Task/错误/重请求或卸载后的回复失效。MOD35 Host/parser未改。

根固定43e35f608ae4493ecf981caa776cd1ba8d3efc32、Node24.15.0，01:41:00Z–01:41:40Z完整Desktop799项/788通过/11跳过、typecheck退出0，全部1116 tracked文件SHA及HEAD前后相同，原完整日志SHA2567304c71ca9e3b2dd0576d97c7bc790e3b85814067a7bff7fdb733927f9541887。首次c12ce76全套唯一失败是原审批过期VM未提供新增unload依赖，原失败保留；只补两依赖，六项原断言不弱化。Chromium原页面上的held键鼠、pending/unknown/retry/Task身份和定位迟回/转义/外部焦点控制分别固定；Task/IPC数据为明确Fake，无真实任务写入或现场设备验收。此后仅本README更新，不代表全部MOD或整体MVP完成。


### 2026-10-11：首次状态读取恢复与标准按钮激活

首次snapshot失败保留Orb/Panel/Workspace/admin原DOM和订阅，成功状态可继续恢复；独立读取错误只在有效render后清理，不覆盖原操作错误。有效订阅比initial完成更早时，迟回不会覆盖新状态；未知回复不会伪造成空Task成功。Orb原按钮补标准detail=0激活，鼠标/Enter/Space/HTMLElement.click及模拟touch均各一次，拖动/取消/失去捕获保持原动作与迟回身份。四页状态恢复和操作错误控制为实际Chromium/明确Fake桥，不是原生Windows/UIA或物理触控验收。

根固定4225dd1e4019ba6f6d56126f860c0c43101b1f19、Node24.15.0，01:51:03Z–01:51:59Z完整Desktop799项/788通过/11跳过、type退出0；全部1116 tracked及HEAD前后相同，原完整日志SHA25603fe2ddb53e1177980c2bd5a3bc4c4334427dc59a63d8af8ccd130b2fda099c6。后续仅README记录更新。较早43e35f6完整通过与首次c12夹具失败保留，不累加计数或代验更新代码。
## 2026-10-21 对话停止、引导与排队

主面板支持随时输入与发送。输入区的「引导」会截断当前回答，并通过原 `task.cancel` 请求停止后，结合原对话上下文提交新一轮；「排队」保存待发送草稿，当前回答达到真实终态后按顺序发送。每条队列消息可「立即发送」或移回输入框编辑。队列留在当前窗口内；退出时未发送内容保存回原对话草稿，不在重启后自动重放。

停止立即冻结当前输出并释放输入占位，任务取消与语音停止独立进行，不等待慢读回或语音清理。尚未受理的旧请求如迟到返回，也会被取消，不能清理新草稿或解锁另一条请求。已落账 `cancelRequested=true` 的历史任务在重开窗口后同样不阻塞发送。

`waiting_reconciliation`、云端 inflight/unknown、原工具结果及 Evidence 继续保留为真实状态。到期或重启不能证明原操作已停止；已知缺少云端可信读回时显示原因并禁用「核实并结束」，既有原生核实与已验证失败回执入口仍保留。界面截断不声明外部副作用撤回，也不删除 checkpoint。公共 wire、Schema、依赖与数据库迁移均不变。
## Context V2 试用设置

Competition 设置的「记忆 → 会话历史」可跨会话检索本机用户对话（含归档）。
首次检索按原记录建索引，之后按已提交的会话变更刷新。结果展示前重新读回原文；
已扣留或移除的来源不会复用旧片段。索引在本机进程内重建。Wiki 仍从原笔记检索
入口读取，文件系统来源的公开投影也需要在实际发送前核查原引用版本。

2026-11-26 使用隔离的实际 Electron 主进程、预加载和设置页，从原始会话文件
检索到当前和归档会话。普通对话窗口直接调用该检索入口被拒绝。
复验入口为 `node apps/desktop/test/conversation-memory-smoke.cjs`。

历史检索中断后，下次查询会重建尚未完成的消息。结果按原消息去重，撤回或已失效的候选
会继续让位给其余可见来源，最多返回十条。回归用例位于 `test/conversation-memory-index.test.mjs`。

同页可选择启用全历史后台索引。启用后当前和归档会话会分批加密，且可暂停、恢复或清除。
首次索引期间搜索可能只返回已处理的会话。关闭后台索引后仍可按需从原件检索，
清除索引会删除派生记录。索引状态由本机管理窗口读取，详情见
[后台索引说明](../../docs/context-memory-v2/V2_BACKGROUND_INDEXER_DESIGN.md)。

Competition 的「模型 → 开发者 Harness」可分别启用结构化摘要和加密本地缓存。默认
沿用已保存的压缩设置。缓存位于用户数据目录的 `context-memory.sqlite`，原消息仍由
现有会话存储管理。缓存绑定参与摘要的原消息及其 SQLite 修订号，编辑后恢复同样的正文会产生新绑定。
Windows 加密不可用时缓存配置不可用，原始会话数据无需迁移。

受信宿主可选用 `PERSONAL_AGENT_CONTEXT_MEMORY_PROFILE` 提供当前 AgentArts 部署的 JSON
预算配置，字段为 `deploymentVersion`、`modelRef`、`contextWindowTokens`、
`maxOutputTokens`、`safetyMarginTokens`、`unmeasuredInputLimitBytes`。只有部署和模型
匹配且请求明确绑定执行模型时，才挑选相关的、有效的用户确认公开事实。此配置使用原 AgentArts 序列化后的完整
可见请求字节数，模型内部 token 仍为 `unmeasured`。默认不会把私人偏好或其他会话资料
从记忆库交给云端，子助手不读取这一记忆出口。
