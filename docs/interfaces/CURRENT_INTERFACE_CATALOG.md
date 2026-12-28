# 当前接口目录与冻结登记

## 2026-11-25 Context V2 结构化压缩（provisional）

Runtime 沿现有压缩入口增加可选的 `structured-v2` 和受信缓存端口。两个模型阶段均需
原来源校验、实际发送守卫和出机授权。摘要只使用通过 JSON Schema 与原文查验的引用，
答复中的执行说法标为助手陈述。持久缓存按来源、策略、模型、目标及分段边界激活，
并在解密和实际发送前重验。原任务检查点继续保存摘要和来源的哈希。
见 [Runtime README](../../apps/runtime/README.md#结构化会话压缩)。

## 2026-11-25 Context V2 会话记忆存储（provisional）

`@personal-agent/conversation-memory` 复用共享 SQLite 迁移，在独立派生数据库保存加密的
摘要、会话片段和来源引用。读写端口分开，来源世代校验覆盖异步加解密，失效后可清理派生记录。
现有会话和任务数据库无需迁移，生产装配由后续工作包交付。见
[Context V2-02](../../packages/conversation-memory/README.md)。

## 2026-11-25 Context V2 领域与预算（provisional）

`@personal-agent/context` 提供候选来源引用、固定输入与输出预留预算、必选项保护、
候选排序和不可信正文组装。完整请求测量由受信宿主提供。仅计量 goal 的结果
不能用于完整请求预算。此增量交付离线领域包，既有 Runtime、Desktop 和 AgentArts
传输继续走原入口。接口、兼容性及验证见 [Context V2-01](../../packages/context/README.md)。

> 待办条件更新（provisional）：MOD-20 的 todo.update 与 TodoUpdateInput 接受可选正整数 expectedRevision；与当前条目 revision 不一致时返回 REVISION_CONFLICT，保留原条目及提醒。未提供时保留旧行为。该检查仅覆盖现有单进程同步存储边界，不声明跨进程事务；F11 的工作流接线与真实服务验收另行交付。

## 2026-11-11 失败自愈决策（provisional）

`@personal-agent/agentarts` 提供失败分类、指数退避、换策略、父 agent 重新规划和 `confirmF13HostRecovery`。Runtime 用可选 `onTaskFailed` 在失败提交后记录 checkpoint `repair-decision:v1`；冻结 trace replay 可以附带同一份自愈记录，回放不执行工具。失败终态不重开。没有新的 Core wire、数据库迁移或 Policy 授权。Fake 测试不提升冻结等级。见 [自愈记录](../modules/MOD-30-31-REPAIR-RETRY-20261111.md)。

## 2026-11-11 用户风险档（provisional）

`@personal-agent/autonomy` 提供保守 / 平衡 / 自主三档。Runtime 默认使用自主档；传入 `riskAutonomy: false` 时仍只按 `automaticTools`。分类表中的低风险直接做，有补偿的中风险在成功后经现有桌面通知端口投递，点击通知才执行已保存的补偿。未列入分类表的工具继续沿用 `automaticTools`。设置写入桌面加密记录，不新增 wire 或数据库迁移。设置页只有档位、两类覆盖、一个撤销按钮和最近记录。这不提升 Policy 或通知渠道的冻结状态。说明见 [MOD-28-RISK-AUTONOMY-01](../modules/MOD-28-RISK-AUTONOMY-01.md) 和 [ADR-0043](../adr/0043-user-risk-autonomy.md)。

## 2026-11-11 活动时间线（provisional）

`@personal-agent/activity` 提供 CW-05 的只追加活动记录。每条有时间、来源、动作摘要、风险、结果，以及触发原因和决策依据。摘要不收录消息正文或参数明文。撤销只在记录了补偿动作、且该来源的补偿执行器已经接入时可用；撤销另写一条结果，不改原行。当前生产接线只有插件目录的安装、启用、停用和卸载。自动执行（#630）、主动触发（#631）和失败自愈（#633）使用同包适配函数，不依赖尚未合入的实现。这不提升 Policy、Runtime、插件目录或 AgentArts 的冻结等级。说明见 [活动时间线](../modules/CW-05-ACTIVITY-TIMELINE.md)。

## 2026-11-11 来源变化触发层（provisional）

`@personal-agent/cognition` 新增可选工厂 `createProactiveSourceTrigger`。它只消费公开 `calendar.events` / `mail.inbox` 的 `ConnectorItem` 页，以及用户显式授权目录的只读枚举；首次成功读取只建基线。去重、限流和静默时段之后，把任务提案交给现有 Laya 动作选择。低风险且选择结果允许进入运行时的，调用注入的任务 `submit`；高风险只创建待审批请求，匹配的 `allowed` 决定才按原幂等键提交。`submitted` 不是任务完成。

Desktop 宿主在启动后按用户设置轮询，并把低风险提案交给现有 `task.submit`。改期和写操作使用现有 `requestToolApproval` 审批卡；批准时的 revision 与参数摘要必须和提案一致才提交。`resumeTask` 对检查点 `proactive-source-gate` 直接返回，避免审批载体被当成普通对话重跑。这是 Runtime Application 的最小钩子，Policy 核心未改。PR #630 的自主档包尚未进入 main，这里只留 `risk.decide()` 适配点，不复制其实现。设置页在「连接与提醒」，没有新导航。离线测试不提升冻结等级，也不证明真实日历、邮箱、本机目录或 Laya 模型可用。边界见 [CW-03 来源触发](../modules/CW-03-PROACTIVE-SOURCE-TRIGGER.md)。

## 2026-11-04 云待办与通知持久 feed（provisional，真实环境未验）

`cloud-persistent` v1 新增有界 `todo` / `notification` 命令和可选读回字段；旧命令兼容，旧宿主拒绝新操作。Desktop 实际卡片经原 SSH/Runtime 接入 `productivity.register`、原 HostToolTask/Policy、Scheduler/ReminderDeliveryHost 和同一 NotificationService。每责任独立待办存储、通知去重与原 connector scope，未知操作只核实原任务；配置不签 grant。队列入库不表示设备送达，物理渠道仍 `waiting_device`。新增代码和真实未验范围见 [F06/F12 接线记录](../competition/evidence/CLOUD_REMINDER_FEED_20261104.md)，不据此完成 #531 原真实验收。

## 2026-11-03 独立云持续会话宿主（provisional，真实环境未验）

公开 `cloud-persistent` v1 Schema 与 `createCloudPersistentRuntimeHost` 将新会话固定到唯一云 Runtime，复用原 TaskRuntime/SQLite/Policy/Scheduler；Desktop 经原受信 SSH 与出机检查提交、控制、审批和读回。已有本机会话不迁移，原 grant/数据库不复制，默认缺宿主资格配置仍不可用。`createRuntimeProactiveMaintenancePump` 是原 Desktop 维护实现的共享入口，不另建调度器。现服务装配原 core、AgentArts teacher、云本地公共 Memory/Goal/只读 Vault 消费与公开 feeds。来源选择和子读取审批使用同一公开 Schema，tracking 不签工具 grant；每次原 HostToolTask 仍须原 `allow_once`，确认后经共享 `createRuntimeProactiveConfirmedSourceRouter` 入原 eventSink。待办与通知持久 feed 由上文 2026-11-04 增量补齐；邮件/日历/GitHub 账号工具和实体设备没有移入云宿主；没有 Linux/SSH/持久卷或关机后真实验收结论。方案与兼容见 [云持续设计](../design/CLOUD_PERSISTENT_RUNTIME_20261103.md)，操作前提见 [云宿主说明](../../scripts/remote-runner/CLOUD_RUNTIME.md)，#531 完整验收门槛不变。

## 2026-11-02 #533 控制权接线（provisional）

Runtime 增加原检查点持久化的执行世代与最终执行检查，Desktop 接入本对话显式禁止项、完整内容确认、本机出机分类及 F02 原最终语音决定；F16/F19 的可信 Git 预览继续经原 Policy/ToolGateway 执行。普通云传输须回显版本化世代宿主包，F02 N05 的真实授权写入改变模板摘要，旧部署不得当作新能力验收。没有新增依赖、数据库或公开模型授权口；缺乏本地原音频/图像分类时明确不可用。实现、兼容性和本地/真实证据边界见 [控制权接线记录](../competition/evidence/CONTROL_GATES_IMPLEMENTATION_20261102.md)，不据此冻结接口或宣称 #531 真实验收完成。

## 2026-11-01 F21 固定参考能力的隔离验证与启用（provisional）

`createF21WorkflowWorkerPorts` / Desktop `createConfiguredDesktopF21WorkflowPorts` 将五节点接入同一 configured driver、原业务 child/Policy 与原 native command；仅支持既有固定 filesystem MCP 和 reference-summary Skill。新增 `readReadonlyMcpInstallation`、reference 配置读口及 `readOriginalF21Probe` 为只读宿主证据，不能授权或启动进程。启用另经原 `workflow.enable` 精确确认；原 probe/enable 未知以既有 SQLite CAS 固定能力身份阻止新图重放。旧 UI 启停调用保持兼容，无依赖或数据库迁移。真实本机 PSEC/协议检查已通过，固定 AgentArts 整图与真人验收仍待完成，详见 [F21 证据](../competition/evidence/F21_REFERENCE_PROBE_WIRING_20261101.md)。

## 2026-11-01 F10 原研究比较链（provisional）

`createF10WorkflowWorkerPorts` / Desktop `createConfiguredDesktopF10WorkflowPorts` 提供唯一 `workflow.research.compare@1.0.0`：原双 research 子任务及已选公开 knowledge query 经原 Policy/投影，N05 用明确身份的辅助 guarded ModelGateway 审查原引用，N06 仅汇总原回执。OpenAlex 保持 metadata_only，知识只输出原 200 字摘录，原文件版本与目的地在凭据后同步复核；未知模型请求不重发。N02/N03/N04 host 能力使模板摘要改变，旧部署须重新绑定；无数据库迁移或新依赖。生产链 Fixture 1/1 通过，Main/真实云与真人确认验收另计，见 [F10 证据](../competition/evidence/F10_RESEARCH_WIRING_20261101.md)。

## 2026-11-01 F01 原上下文与原生来源选择（provisional）

唯一 `createF01WorkflowWorkerPorts` 与 Desktop `createConfiguredDesktopF01WorkflowPorts` 已提供实际 N02/N04/N05/N06/N07/N08/N09 消费口，复用同一 configured driver、原 Policy 和业务桥；补问公开 `responsibility.clarification` / `workflow.f01.clarification.respond`，回答不代替权限。N06 仅支持至多三个独立原子任务；检索/补问后明确 awaiting_replan，不自动补造新计划。模板摘要随可选 guard/收束依赖变更；原声明目录兼容，不新增 wire/数据库迁移。Main 与真实部署验收按证据跟进。

`readF01ContextBinding` 只读原配置图/用户父任务/模型选择/目的地；Desktop `createF01ContextSelectionHost` 用原 `reference.source` 决定记录绑定单一公开 Fact 版本、精确 query 与既有责任会话，再进入原 `createF01QueryBinding`。`createF01WorkflowContextPorts` 消费原 Memory/proactive/AgentArts 目录，并提供同步来源最终检查；新 `agentarts_catalog` 保留 conditional，旧模型目录形状兼容。缺配置、撤销、过期或原决定不匹配均拒绝，不增加授权层/数据库迁移。代码工厂不作为真实整图验收；[当前证据](../competition/evidence/F01_RESPONSIBILITY_WIRING_20261101.md)。

## 2026-11-01 原生授权决定的精确只读引用（provisional）

Desktop `AuthorizationIntentHost.request` 可选 `onConfirmed` 只在原任务成功、原 `decisionRecorded` 与 Policy/started/exact args 回执全部匹配后接收冻结引用 `{taskId,runId,commandId,action,payloadDigest,scopeDigest,deadline}`；旧 bool 返回和调用兼容。`readConfirmedDecision(reference)` 重新核实同一原 Runtime，SQLite 重开和重复读回不创建任务、不消费第二次 grant；字段替换、原结果污染、过期/失效均拒绝。该引用是历史决定证据，不是新权限；消费方须单独核对当前来源/目的/部署与精确 payload，正文出口不继承来源选择许可。实际原生 Intent/Question/Runtime/Policy 加旧授权与 F04 恢复回归 19/19 通过；点击与来源为 Synthetic，无真实云或真人验收提升。

## 2026-11-01 F01 原责任生命周期（provisional）

`createRuntimeF01LifecycleHost` 与 Desktop `createF01WorkflowLifecyclePorts` 将原 N09 host 的任务、配置输入、Policy allow/started/exact args 绑定到既有 proactive lifecycle CAS；来源指令从原用户父任务派生，不由模型选取。原库新增精确 command digest 的只读 outcome 与责任快照，unknown/重复只读，不再 commit。Desktop 同原会话/部署/期限/取消/来源撤销守卫贯穿 CAS；无新责任库、wire 或迁移，旧 proactive 调用保持兼容。首包只交 N09，完整配置 worker/其余节点/Main 与真实云/真人仍待接线验收，不提升 frozen；[范围及实际验证](../competition/evidence/F01_RESPONSIBILITY_WIRING_20261101.md)。

## 2026-11-01 F05 原来源问答接线（provisional，待真实验收）

`workflow.memory.answer@1.0.0` 经 Runtime 原配置图、Policy 和 ToolGateway 接入 Desktop Main，使用原公共 Memory/Fact、受控 Knowledge 文件及其出口投影。新增 F05 answer v1 Schema 约束引用和来源版本；Knowledge 的 `assertCitationCurrent` 同步复核原文件身份、内容版本及引用范围，用于凭据读取后的最后发送门禁。未知查询不重放，来源变化或配置撤销拒绝继续。实际文件、SQLite、原图与 Main 定向已通过；模型、原生确认和云为显式 Fixture，固定 AgentArts 部署整图及来源支持真实审查尚未验证，不提升 frozen。详见 [F05 证据](../competition/evidence/F05_SOURCED_ANSWER_WIRING_20261101.md)。

## 2026-11-01 F04 原观察的精确恢复出口（provisional）

Runtime `readF04RecoveredWriteExport` 只读限定原用户任务当前 F04 pending N03 的原业务 child、已接受 observation、原参数/配置/会话/期限/父 revision/部署；不选择任意历史操作。Desktop `createF04RecoveryExportConsent().prepare` 通过既有原生 `workflow.export` 单次确认最小 `{state,changed}`，确认前后重验绑定，不恢复旧许可或再次执行写入。普通知识出口与 F24 保持原行为，无 wire/数据库迁移。实际 Runtime/Policy/原生授权宿主及本机文件恢复已定向覆盖，Main 接线、真实 UI/云出机仍由组合验收确认；模型/人类点击和负效果 journal 的 Synthetic 边界见 [F04 接线记录](../competition/evidence/F04_SCOPED_WIKI_WIRING_20261101.md)，不提升 frozen。

## 2026-11-01 原工作流业务操作身份读回（provisional）

`readWorkflowBusinessToolOrigin` 只读证明原图→原 host→原业务 child 的持久父边、intent 摘要、描述符、参数/期限、原 Policy allow 和 executionStarted，返回不可变 origin/reference/record，不返回成功 receipt。unknown 可读原身份而不能继续执行；未授权/未开始/伪造边拒绝。原 `readWorkflowBusinessToolSource` 复用此校验并继续要求 confirmed、原 tool-result 与原输出 Schema，已核实的 reconciliation observation 不冒充原 writer 结果。Runtime 构建及业务桥 35/35 通过，含 SQLite 重开、未知零重放、参数/会话/任务/期限替换与审批拒绝；真实服务与 frozen 状态不变。公开 application 出口由组合树接入。

## 2026-11-01 F04 原公开来源与作用域投影（provisional）

Competition 的 `createF04WorkflowWorkerPorts` 与 Desktop 同名组合工厂消费原 Knowledge search/write、public Fact CAS/Feed/impact。模型只分类原候选；原知识写入与 N04 投影各走既有 Policy。N04 恢复端口只核实原任务/来源/Fact 与已完成影响回执，不重做写入或自行调度。当前公开源单行路径及本地实际文件/SQLite 测试可复现；原知识 unknown 的 F04 接续、私人 scope、Main 实际消费和真实 AgentArts 验收仍待补齐，不提升 frozen。范围与证据见 [F04 接线记录](../competition/evidence/F04_SCOPED_WIKI_WIRING_20261101.md)。

N03 增量：原知识写出口独立升级 `knowledge-explicit-public-write-v2`，只将匹配原 task/input/config、已接受 reconciliation 与 verified observation 的结果投影为 `{state:applied|not_applied,changed}`；保留原 writer verified 输出及 search v1。同步 `readFinalizedKnowledgeWriteEffect` 复用原 F24 核实逻辑，只证明原已接受观察，不提供执行/出机权限。F04 工厂配置 v2 消费原 origin 与该观察，N03/N04 均有新 Node 进程零写恢复测试；Main 新进程原卡失效后重新出机确认及原父任务 UI 消费尚待接线，不能冒充真实产品恢复已通过。
## 隔离修复只读补丁范围核对（provisional）

隔离修复预览复用 `workspace.patch_scope_check` 核对授权路径和预期哈希；工具只读，`behaviorReviewed` 始终为 false。验证回执可携带本地 `artifactDigest`，它不是公共 Artifact 服务或 Evidence。真实用户工作区、Windows 独占补丁和 AgentArts 联合验收仍未完成，详见 [本地执行摘要](../modules/MOD-18-EXECUTION-ARTIFACT-20261103.md)。

## 2026-11-11 插件精选目录（provisional）

`@personal-agent/plugin-catalog` 提供 MOD-30 的离线精选目录。可一键安装的条目先下载固定 commit 或包并核对 sha256，再走现有 Skill 目录安装或 filesystem `2026.8.31` 钉死核验，默认停用。高风险启用由 Desktop 取得用户确认后交给 Policy 消费，目录不自己签发授权，也不执行插件脚本。已启用项只生成 pending 提案，并经现有 MCP/Skill 读回校验；`closedLoop` 仍为 false。管理后台「插件」页提供搜索、分类和当前状态对应的操作，没有新的 Core wire。Context7、Cloudflare 文档 MCP、GitHub MCP，以及超过 1 MiB 的 docx/pptx/xlsx 仍不可一键安装。这不提升 MCP、Skills 或 AgentArts 的冻结等级。录取与复审见 [插件目录说明](../modules/MOD-30-PLUGIN-CATALOG-ADMISSION-20261111.md)。

同一目录上的权限清单和运行时沙箱仍是 `provisional`。每个条目用 `permissionManifest` 声明网络主机、插件数据路径、连接器标识和密钥名；当前精选条目的四类清单都为空。安装沿用一次授权确认，文案列出这四项白话说明。Desktop 启动时创建的插件宿主在主进程执行沙箱：只放行安装记录与当前目录的交集，拒绝未声明的网络、文件、连接器和密钥，并把违规写入本地日志。密钥值不进入日志、快照或 preload 返回值。这不新增 Core wire，也不把沙箱通过写成插件脚本已执行或连接器已调用。见 [插件沙箱说明](../modules/MOD-30-PLUGIN-SANDBOX-20261111.md)。

## 2026-10-29 MCP 管理任务读回（provisional）

Desktop 远程 MCP 管理窗口的任务读回只显示原任务状态、工具身份、审批状态和 Evidence 引用，不向 Renderer 返回原始参数或工具结果；原 Runtime 持久记录和原对话审批卡保留。受信配置可显式允许缺少远端 outputSchema，仍固定服务/目录并用本地 Schema 校验 structuredContent；默认严格匹配不变，策略纳入任务授权绑定。真实 Context7 仅完成握手及目录读取，未发起工具调用，不证明其结果兼容；不提升接口冻结或真实验收状态。测试及缺口见 [MOD-06 工作记录](../modules/MOD-06-MCP-SAFETY-20261029.md)。

## 2026-10-27 LLM Wiki 批次导入（provisional，待验收）

新增 `knowledge.compile_wiki`、`knowledge.ask_wiki` host-only 工具与 `@personal-agent/contracts/wiki-workflow` 1 版服务协议，按来源/输出库/版本/预算绑定用户授权，复用 TaskRuntime、Policy、ToolGateway 和 AgentArts ModelGateway。来源解析、引用页、检索、进程内问答及 generation 读回已在本工作包接线；旧基线候选在隔离 AgentArts 和桌面合成数据测试中通过，证据见 [云端验收记录](../competition/evidence/wiki-cloud-acceptance-20261028.md)。最新主线集成版本的真实云验收、内容质量、长期运行与跨批次自动维护尚未确认，不提升 frozen 或生产可用状态。设计及迁移边界见 [ADR-0038](../adr/0038-llm-wiki-import.md)。

## 2026-10-26 会话私有 SQLite 移交候选（provisional，审查中）

Desktop Conversations 的同步 API/内存视图保留，候选将消息、草稿、偏好和 UI 任务链接写入独立 SQLite，不改变 TaskRuntime、Core wire 或 Runtime 数据库迁移。首次变更才迁移 v1～v4；原字节备份、v5 marker、代次/revision/row CAS 和未知提交独立核实必须同时成立。ready 后缺库不能建空库；Main 草稿提交未知先阻止清理，最终 will-quit 关闭连接。完整最新历史 v5→v4 导出仍不可用。

收到的来源回执不等于本候选实测；完整原始日志与 65 项相对 main 不同/缺失的 A12 输入未随包交付，历史快照及其中的 team broker、模型控制和 provider 守卫不能宣称已完整复原。当前候选独立根 build 已通过，构建事实与历史快照缺口分开。两项 v2 Windows GUI smoke 和公共 Evidence 仍 pending；PR376 stub 不代表 Root Main 生命周期。接口冻结等级不变，[ADR-0041](../adr/0041-desktop-conversation-incremental-persistence.md) 仍 proposed；迁移/重开/RSS/磁盘代价和恢复限制见该 ADR。

## 2026-10-26 邮件首读基线私有展示（provisional，晚于 A11）

Main 已将当前邮件 watch 的私有基线状态投影到 Admin；ready 仅证明首读基线已确认，提醒仍由本机判断和通知设置决定。旧 watch 与失效来源保守显示 unknown，不增加公共 Schema、许可或数据库迁移。[增量 Evidence](../competition/evidence/desktop-integration-20261025/mail-baseline-ui-20261026.json)按五文件源码 SHA 与定向检查分层。

Desktop typecheck exit 0、聚焦 68/68、最终文案 17/17。原 watch→Runtime/Policy/ToolGateway→Main AST 的本机结果使用 Fake QQ/Laya/审批；Edge 实际页面渲染使用合成 IPC。A11 整仓 6,145 通过早于本增量，不覆盖五文件最终字节；接口冻结等级不变。

## 2026-10-26 十一包与 Root MCP 私有组合边界（provisional）

本轮主集成树的十一项局部修复覆盖控制、Runtime、历史、语音、连接器、快照、邮件变化 epoch、视觉、通知终态、通知点击及持久邮件游标；Root MCP 产品链另按管理、Preload、页面、Main 和原 Runtime/Policy 消费链核对。组合源码到位不提升既有 frozen 范围，也不把 Fake 服务、注册、配置、页面截图或工具提案解释为真实平台能力。

`mail-triage-persisted-cursor-v1` 是可信宿主写入原 Runtime 任务的私有 checkpoint，只绑定从本地 pipeline 读取的首个持久 cursor、session/batch、原命令、参数摘要、任务与 run。Desktop 只有在原 watch 读页 confirmed、来源/配置/lease/执行输入一致且空终结页回显同一 cursor 时建立该 watch 的 UID 基线；任意合法调用者提交的非零 cursor 空页仍不代表邮箱已读完。该增量没有改变公共 `mail.inbox` Schema、Core wire 或数据库迁移；旧任务缺此 checkpoint 时保持保守行为。既有迁移 11/12 属此前性能与显示查询工作包，回退需按其原记录处理。

通知展示、点击回调、ack 与重开恢复分别以受信端口及原结果回执判定，不把展示成功当作实际点击或 OS 投递。视觉取消、过期、撤销及关闭后的迟到结果只由生产宿主配 Fake 依赖的局部回归覆盖。当前源码绑定的整仓、Runtime Application、显式 Fake 原生窗口和 Root MCP 产品链回执各为 exit 0，四份快照同为 1,720 项、SHA256 `7a25e23633e72792bdd5d40b12044c0d60b419e32257dd3f9557592044d0a4a9`，覆盖 45 项本轮必需源输入；整仓 6,174 项中 6,145 通过、29 跳过。详见[脱敏组合回执](../competition/evidence/desktop-integration-20261025/combined-verification-repair-20261026.json)。这不提升冻结等级，也不宣称真实邮箱、云平台、物理设备或 Windows OS 通知的当前验收。

## 2026-10-24 渐进执行与按需工具目录（provisional，组合验收中）

10 月 25 日桌面集成复验修复已销毁窗口的快照监听器释放、固定错误文案及现有自定义模型身份显示，不改变公共 wire、授权范围或 Local 功能边界。原生窗口实际关闭／重开、回环模型请求取消及正常退出通过；第七轮组合 6,037 pass／29 skip。邮件准备的取消、配置更新守卫与按原 watchId 的跨对话停止保持私有宿主行为，83/83 聚焦、6/6 合成 IPC 实际渲染通过；第九轮最终增量 6,059 pass／29 skip／0 fail，171 份冻结源码 hash 已核对。证据与未验证项见[复验记录](../competition/evidence/desktop-integration-20261025/README.md)，不据此提升接口冻结等级。

之后的非 Fake 首启巡检为 Vault 选择增加现有知识源宿主的准备态显示，固定错误归类为配置问题，已存记忆读取与原授权守卫保留。7 pass／2 skip、Desktop 语法及实际正常重开读回见[独立首启回执](../competition/evidence/desktop-integration-20261025/vault-first-start.json)；该四文件增量晚于第九轮冻结源码，不宣称被原全检覆盖，也不新增公共 Schema 或冻结真实知识源能力。

10 月 26 日同一首启路径补齐原本机授权 Runtime 的能力目录、任务快照及有界事件投影；升级装配前释放原事件轮询，不创建 Local Agent 或第二套任务库。授权提示仅撤下自己确定结束的旧判断，保留其他错误、原任务历史及 `RESULT_UNKNOWN`。实际生产 IPC 的 Skill 生命周期及正常重开通过，目录选择为显式合成、云调用为零；聚焦 30 pass／1 skip，证据见[首启授权回执](../competition/evidence/desktop-integration-20261025/first-start-authorization-20261026.json)。这批改动仍为 Desktop 私有装配行为，接口冻结等级不变。

Competition 可信宿主可显式启用 `competitionExecution:{mode:'progressive',windowSteps?,maxSteps?}` 与 `competitionToolDiscovery:true`；Desktop 默认组合启用。执行窗口与模型思考深度分离，新任务在原 Runtime 确认不同输入的进展后续窗；取消、期限、显式上限、未知操作和重复操作仍约束执行。旧任务不补写此策略或扩大原预算。子任务及子会话新轮沿原任务来源继承策略，使用各自的新轮期限，完整历史与原终态保留。

新增 host-only `capability.search@1.0.0` 经原 Policy/ToolGateway 只读检索任务初始可用集合。超过单次 64 项／24 KiB 时先公布发现入口，原 Runtime 确认检索回执后切换有界工具页；选择工具不授予执行权限。游标绑定原任务、目录摘要和检索词，发送前重验原 Schema 与当前 readiness。`CompetitionToolAvailability.publicDescription` 只允许可信组合显式发布有界说明，不复制任意外部根级 metadata。

出机只携带当前及至多 32 条近期回执，并按完整请求 1.1 MB 门槛缩减发送窗口；完整原回执、结果、授权及 Evidence 不删减。能力上下文根据原始候选集区分未在当前页与未配置／不可用，并披露省略和进度计数，计数不作为目标完成证据。执行策略不改变 Core wire 或镜像单次容量；组合中的查询索引迁移 11/12 另见内存实施记录。不据本地检查宣称云模型上下文、单次输出或正式平台部署已扩容。设计与当前验证见 [ADR-0040](../adr/0040-progressive-cloud-development.md) 和[实施记录](../competition/PROGRESSIVE_EXECUTION_20261024.md)。

`listSubagentConversations` 的 host-only 读取兼容增加 `parentTaskIds`，在 SQL 候选查询前限定当前可见父任务，而不是先截全局 100 条再过滤。此模式的游标绑定父任务集合；原归属／幂等键／plan 校验、最新合法续聊、游标水位与 seenTaskIds 仍保留，实际查询错误不会被空列表掩盖。该显示查询不截断执行、取消、审批、恢复或原回答来源所用的权威子任务读取。

`AgentArtsRuntimeApplicationOptions.recoverAcceptedStatus:true` 是仅用于 WSS 的显式 host-only 选项，Desktop 组合启用。已持久 accepted 的活跃请求每 30 秒最多发起一次原身份状态读，单读至多 10 秒且不越过原任务期限，重新读取当前凭据。只有匹配原四字段及服务实例的合法终态，才能进入原 parser／持久回调／Runtime 路径；unknown、身份不符和读失败继续保留原等待，不重发 invoke、不复活已结束任务。125 项相关聚焦回归通过；真实云多文件验收单独登记，未提升冻结等级。

## 2026-10-25 同对话文字结果语音输出（provisional）

ModelGateway 的可选 host-only `RealtimeSession.speakText(text)` 由用户已开启 Live 的同对话新文字任务消费；原 Runtime 成功终态触发，有界排队、task/revision 去重、切换对话/停止/打断丢弃晚到结果。未开启 Live 或 provider 缺端口明确 unavailable；无新公开 voice wire、授权、provider 或任务循环。accepted 不代表音频/播放已验证；实际 response 参数及 item 删除的云兼容性和实体设备仍未验收，不提升冻结状态。见 [接线及本地验证](../../apps/desktop/docs/text-model-voice-output-20261025.md)。

> F12 语音关联（provisional）：Qwen 本地输出事件及 speakText accepted 可携带可选 renditionId，输出可携带 responseId；旧消费者可忽略。它们只关联本次输出，不证明逐字发声、播放或用户听见。通知宿主、原回执、物理设备及真实云验收仍另行交付。

## 2026-10-23 会话自动压缩与命令（provisional）

原 `task.submit` 的用户完整输入 `/压缩` / `/compact` 在 Runtime 内执行历史压缩，不走主模型问答或子任务委派。
`ContextCompactionOptions` 增加 host-only `force`、`previous`、`remember` 和 Runtime 原委派关系解析的 `cacheConversationId`，原自动阈值链复用经同会话/来源/策略/模型绑定的进程内摘要。
Desktop 提供明确保存的推荐预算；出机确认、原数据与工具 continuation 保留。无 Core wire、Schema 或数据库迁移。
实现、失效规则与未验证边界见 [会话压缩说明](../modules/HARNESS_CONTEXT_COMPACTION_20261020.md)。

## 2026-10-24 原生电脑、受控浏览器与可选视觉（provisional，已进入主集成树）

2026-11-26 更新。Competition 工作台的地球按钮展开当前聊天的浏览器。主对话和指定助手的用户消息都可以发起网页任务，Runtime 将任务绑定到原对话的工人。各对话使用独立的浏览器资料目录。宿主经现有 Questions 和 ToolGateway 检查操作、新来源及网页观察出机权限。浏览器任务只有取得实际网页观察或下载回执后才能报告执行结果。真实网站的订单、支付和播放状态仍需分别核实。

当前聊天尚无网页时，`browser.observe` 返回固定回执 `{source:"playwright", state:"no_page", nextTool:"browser.open", goalVerified:false}`。工人随后打开任务需要的公共网址。该回执只描述会话状态，可以由 Runtime 核对后直接返回模型。真实网页观察仍须本次页面内容出口授权。对原生音视频执行 `browser.click` 的 `mediaAction` 后，回执的 `playback` 字段记录原媒体元素的 `action`、`tag`、`paused` 和 `ended`。

Synstar 专用 Chromium 在后台运行。原聊天右上角的地球按钮展开浏览器侧栏，用户在这里看网页、播放或暂停媒体、打开声音。侧栏初始静音。宿主只把当前聊天已获准媒体的本地流交给可见的侧栏播放，收起侧栏、切换聊天或把工作台转到后台会停止读取。受保护的媒体或不支持捕获的页面会显示原因。

实机验收可从「Synstar 实机验收」进入工作台，在聊天里要求播放一段可公开访问的视频，核对授权卡上的站点和媒体后允许操作。展开同一聊天的侧栏，观察连续画面、暂停与继续，并确认桌面焦点一直留在 Synstar。声音另用已知含音轨的片段解除静音试听。切到其他聊天后应看不到上一段媒体。

在对话中点名网页链接时，确认卡展示原页面的链接文字与目标地址。对购物和住宿准备，`browser.prepare` 将单步授权绑定到原用户请求和实际观察到的表单控件。支持的步骤包括选择规格、设置入住条件、查询公开房态，以及在支持的 Shopify 店铺中将指定商品加入购物袋。加购完成须读回同规格商品的数量变化。实时房态须按实际入住条件查询。付款和提交预订单需另外授权和核实。

Competition Desktop 组合提供固定 `personal-agent-desktop/1` 原生 stdio 执行器、16 个 `computer.desktop.*` 工具、原任务 `computer.request_access`、12 个常规 `browser.*` 工具及可选 `computer.vision.inspect`。接入逐操作 Questions 的宿主还注册 `browser.prepare`。默认视觉关闭、来源为 AgentArts 代理，保留自定义兼容接口；注册和配置不授予执行或图片出机权限。Main／Preload／IPC 使用原 Runtime／Policy／Questions／ToolGateway，未新增任务库或 Core wire 操作。

2026-10-27 增量（provisional）：原生 Desktop 可选注册 `computer.desktop.suggest_control@1.0.0`，接受原任务最新 `targetRef` 和简单操作类型，以同一观察中的可用控件向本机 Laya 请求有界建议。仅传任务目标、窗口标题和控件角色／名称／支持的 pattern，不传控件值或坐标；建议不执行输入、不授予权限、不证明目标完成。候选过多、观察截断、选择不确定或本机模型不可用均显式返回复核或不可用；目标、在场、取消和期限在选择前后重新核对。该工具仍经原 Runtime、Policy、ToolGateway 和观察出口规则；实际操作仍须独立授权并读回。此增量尚未取得真实设备和平台完整链路验收，不能据此声称已修复云端模型响应解析失败。

2026-10-28 增量（provisional）：`browser.connected.*` 对齐受控浏览器的公共 URL 双 DNS／origin 再校验；`click` 要求独立观察与 `fieldVerified`；新增只读 `browser.connected.wait`；设置面提供只读 `computer.control.probeConnectedBrowser` 与固定扩展引导，不自动安装扩展。本机 click 脚本与获授权整链手册见 [OpenCLI 对齐记录](../competition/COMPUTER_CONTROL_OPENCLI_PARITY_20261028.md)。不把本机 doctor／click 收据或坐标式 Computer Use API 升格为 Competition 冻结能力；云端获授权整链默认另记。

host-only `ModelRequest.images` 为显式 PNG 输入；旧无图请求兼容。视觉端口严格绑定原任务已 confirmed 的截图、SHA、大小、目标配置 revision 和一次出机决定，发送前及结果投影时重验。AgentArts 限整个编码 JSON 请求不超过 5,000,000 UTF-8 字节。`ToolNotStartedError` 仅接受本进程受信零分派证明，已分派且结果未知仍保留核实；原生内部目标变化等错误映射到既有公共错误码，不扩展公共 Schema。

实机原生、Runtime、受控 Edge、实际 Electron 设置及直接云端浏览器／视觉联合回执分别见[实施与验收记录](../COMPUTER_CONTROL_COMPLETION_20261024.md)。视觉联测真实识别独立随机 Canvas 标记并沿原任务续答，Evidence 仍为 `conditional`；本机执行已发布镜像不等于新 AgentArts 平台部署。原 `capabilityContext` 给 Desktop 已 opt-in 的环境上下文增加固定 `computer.request_access@1.0.0` 成功语义，不复制外部 Schema 描述、不授予权限。原独立树在视觉开启时观察到 65 项阻断；主集成树现以按需工具发现保留原 64 项／24 KiB 单次限制，65 项实际 Runtime／Policy 回归已通过，不静默裁剪。最终组合与真实默认对话记录见上述实施记录。保持 `provisional`，不据子集联测冻结整个电脑或模型工具链。

## 2026-10-23 缓存邮件信头云端复核（provisional）

Competition Profile 新增受信宿主专用 `mail.review@1.0.0`（`mail:review`），经原 `submitHostToolTask`、Policy 和 ToolGateway 执行；不加入云端业务工具目录。`RuntimeApplicationOptions.mailReview.readEnvelope/assertExport` 仅提供精确绑定的信头投影与同步出机校验。原提问卡分别绑定来源许可、所选模型目的地与固定投影，并在实际发送及返回时校验取消、期限、来源与撤销。

`QQMailTriageHost` 与 Inbox pipeline 新增四个仅供受信宿主调用的缓存端口：`pendingReviewAnalyses(context, filter?)`、`readReviewAnalysis(workKey, context)`、`confirmCachedAnalysisAccepted(binding, context)`、`applyCachedAnalysisReview({...binding, review}, context)`。它们复用原持久分类回执，不要求正在运行的本地 Laya 或分页批次，仍校验邮箱读取许可、原来源修订、分类器指纹、receipt、projection digest 和任务绑定；缓存可读不等于获准出机。Desktop 沿用设置 IPC 接入 `mail.review.configure` 配置动作，缓存端口不暴露给 Renderer；没有新增 Core wire API 或数据库迁移。

默认仅处理启用后首次可信观察的新模糊邮件，历史邮件须明确选择四字段绑定；`firstObservedAt` 不因重读、换分类器或重新分类刷新，旧记录缺少首次观察依据时保持未知，不自动补为当前时间。云端只接收信头及固定标签，禁止正文、业务工具和对话续轮；仅精确固定 JSON 可进入原成功任务的结果 checkpoint，再应用为独立 `cloudReview/effectiveClassification`，保留原 Laya 结论。发送前持久化 attempt，失败、未知或重启不自动重发。

正常退出通过仅供 Main 调用的 `mailConfig.releaseSession()` 释放本地读取许可、批次和 generation，保留云复核配置偏好。`reviewConfigurationRef(destination)` 绑定邮箱配置修订及 Runtime 云目标，独立于临时读取 generation；显式停用、保存配置和真实目标变化仍撤销。已发通知的 unknown 状态只通过原通知宿主 `reconcileDelivery(roundId)` 读取晚到回执，跨重启、generation 或发送期限也不重新发送。

本登记说明接口与边界，不提升冻结或整模块完成等级；离线组合及真实云端结果分别见[本轮记录](../competition/evidence/pr503-cloud-mail-20261023/README.md)，实机回执由对应验收条目确认。

另增受信缓存端口 `retryCachedAnalysis({...binding, previousTaskId}, context)`，仅由宿主在用户明确重新选择后释放旧绑定。宿主须读回原任务、工具执行与 WSS checkpoint，证明旧版本在发送前失败、尚无 dispatch context/request identity/received/unknown/result；或证明唯一一次请求已有精确匹配的 accepted/received/dispatch/request identity，远端明确以 `INVALID_ARGUMENT` 终止。两条路径均要求原失败任务与四字段来源绑定一致、没有 unknown 或结果；通用已发送失败及未知结果不适用。释放保留原终态与带原因的 retryHistory，重新创建独立任务并重新授权；不自动重发原请求。

## 2026-10-21 邮件/天气变化触发器（provisional）

新增 `connector.watch.start/list/stop@1.0.0` 工具及 Runtime Application 的本地判断/唤醒 driver，
复用原 Scheduler、ToolGateway、原确认结果和 host-state CAS。start/stop 仍需精确审批；
邮件许可不跨重启，天气绑定显式地点/查询/期限。变化经当前本机 Laya 决定是否进入原主对话和
原通知策略，未知投递不重发。可选 `QQMailTriageHostOptions.onReadTask` 仅提供实际读取任务的
宿主来源绑定，无 wire/Schema、数据库迁移或冻结等级提升。来源为 poll-only，真实账号/模型/
OS 验收与离线接线分开，见[工作包](../competition/CONNECTOR_CHANGE_TRIGGERS_20261021.md)。

实际子 worker 在显式 `continuationContext:'goal'` 下可携带初始不可扩容工具目录继续提案；
普通父对话仍汇总，最终发送前重新校验原目录、Schema、readiness、权限与原期限，
HTTPS/WSS 沿原状态绑定。owned 源码提示版本为 `owned-1.8`，旧 receipt-only 与配置 hash
兼容，无新部署发布或默认启用声明，见 [ADR-0036](../adr/0036-goal-bound-tool-continuations.md)。

## 2026-10-21 统一对话授权与审批生命周期（provisional，集成中）

Issue 474/475 复用现有 TaskRuntime/Policy/ToolGateway 与 `trusted_host_state` CAS，新增 host-only question request/decision receipt、sandbox revision/resource generation 和限定原 MailReadSessions 的分页派生；不是新的 Core wire 或独立任务/授权库。Desktop 私有 IPC 只允许 question ID/revision/decision，不能由 Renderer 提供可信 profile/任务/参数绑定。既有回调通过受信 `desktop.authorization.intent` 记录授权决定，不能冒充实际业务写入；模型猜名称与公共 `tool.invoke` 不构成可信 origin。冻结 `approval.list` enum 不变，系统过期/失效写入私有 resolution 元数据并通过原 Runtime 状态机结束或保留核实。完整集成、原生执行与实际 UI 验证尚在进行，范围与兼容边界见[工作包](../competition/UNIFIED_AUTHORIZATION_474_475_20261021.md)；不提升 frozen 或真实平台验收级别。

同一受信 Developer/Harness 操作的阶段沿原 owner/proposal/config/destination/deadline 及已 confirmed intent receipt 派生精确新 run/payload 决策；不把卡变全局许可。历史摘要的 host-only `ContextSummaryRequest.authorizationSource` 来自原 Runtime 整轮 configuration/source/tail/goal-frame 摘要和数量，结合 conversation/cutoff 绑定，不能让不同历史范围继承同一决定；同范围多个 segment 不重复问卡。PUBLIC Skill 仅在原 manifest/choice 和受信 source candidate 冻结后映射实际 mcp read run。`OwnedWorkflowHostBridge.projectReceiptResult` 是 provisional host-only 固定投影口：独立核原签名/readback，保留本地原始 receipt/result/Evidence，写原摘要→projection schema/policy/stage/lease→投影摘要审计并读回精确一致后签云投影，不改公开 receipt wire 版本或伪造原工具再执行。生产 projector 缺失/void 时明确拒绝 raw 出机。

`@personal-agent/coding-tools` 公开 `TrustedSandboxProfile/Binding/Executor`、实际 Windows PSEC helper attestation/probe 和 `command.trustedSandbox`；均为 host-only provisional，不改命令工具输出 Schema/version。应用内 Policy 权限与 OS 进程执行边界可用性分开；只有外部 spawn 才要求当前固定 helper/Node/root/config 真实检查及执行前重验，未就绪不降级裸 spawn。仅 full-access 明确 backend=none/enforced=false。本轮 OS 正负例与完整集成链分别记录，非全部 recipe/安装包验收。

## 2026-10-21：#474 每次交换的可信环境数据（provisional）

`CoordinationInputHooks.readRequestContext(scope)` 兼容增加可选同步 host-only 文本读取，通过原获准 goal 出口临时发送；每次实际 Competition 交换采样，完整实际目标受原发送 lease/预算/来源门约束，稳定历史 checkpoint 不保存正文。Desktop 仅投影当前设备 UTC/IANA/offset 及无私人内容的能力授权引导，不把 metadata 视为许可或可调用目录。无 Core wire、Schema、数据库或冻结状态变化。统一对话卡授权待 #475 正式端口消费；当前接线与验证缺项见 [#474 记录](../../apps/desktop/docs/issue-474-time-context-20261021.md)。

## 2026-10-21 Desktop 默认模型档位（provisional）

仅扩展 Desktop 私有 `conversation.model`：默认模式载荷为 `{modelId:'',modelSelection:'default',depth,fast,catalogRevision}`，校验窗口来源、当前会话与受信目录后原子保存；手动模式拒绝这些额外字段。`thinking.update` 在默认模式保存前重验实际目录。Conversations v4 增加可选偏好 `modelSelection:'default'`，不能同时保存显式 modelId/executionModel；首次启用前保留并核对原文件备份，旧客户端回退须迁移该字段。

默认档位只从配置的主/子模型及其公布的 reasoningEfforts 解析执行选择；省略未公布的原生强度。按原 conversationId 在任务受理时保存 execution-model，原 user-work 委派继承同选择，原模型网关、任务恢复与授权目的地继续消费该绑定；不读取当前活动窗口来改写其他任务，不改全局模型偏好。无 Core wire、公共 Schema、数据库或新 Provider 变更。验证与真实调用边界见[接手记录](../competition/evidence/MODEL_THINKING_PICKER_REVIEW_20261021.md)。

## 2026-10-21 research.search 混合主题与来源披露（provisional）

MOD-24 / PA-010 / #473 的工具输出契约单独修订为 `research.search@0.1.0-alpha.2`；npm 包、Connector manifest、Core wire 和数据库版本不变。
新描述器兼容接收缺少回执的旧提供商/缓存载荷，OpenAlex 新结果增加可选 `retrieval`：实际源 URL、有限双语改写及原词映射、原始/无效/过滤/返回计数、本次页面空或本机筛空的区别、逐材料词面/摘要依据。
计数仅指这次实际请求页面（不是全库命中总量）；新回执不虚构旧缓存计数。只有中文主题和指令词均被明确覆盖时才改写源查询，未知中文条件/否定/时间范围保持原文。
来源与相关性等级不提升：保留主题桥不代表语义验证，纯拉丁 `provider_rank` 也不作为语义真凭据。

旧 `alpha.1` 描述器的严格输出 Schema 会拒绝新字段，不能声称它可直接消费新输出；新组合/目录按注册的 `alpha.2` 准备。
ToolGateway 原版本核验继续拒绝旧任务请求被自动改绑新版。Desktop 公开 research 投影绑定相同工具版本及 `public-research-retrieval-v2`，透传白名单来源回执，保持账号/错误私有字段不外发。
详细实现、消费验证与公开 GET 范围见 [#473 记录](../competition/evidence/RESEARCH_MIXED_QUERY_473_20261021.md)。接口保持 `provisional`，不宣称正式 AgentArts 整图或所有主题已验收。

## 2026-10-17 Desktop 审查回归修复（provisional）

Desktop 私有 `desktop:draft-close` 仅在原窗口关闭前同步保存原 Conversations v4 草稿；Preload/主进程核验来源主 frame、窗口与对话归属，失败保留窗口。正常输入继续原异步防抖，不增加任务或凭据权限。原 `agentarts.configure` 表单补齐已有安全配置字段，没有新增 Core wire 或数据库迁移。

`RuntimeProactiveImageAdapterOptions` 兼容增加可信 `config.deploymentVersion` 与 `assertDeploymentBinding`，Desktop 原组合传入已选部署，describe/advance 保留同版 HTTP endpoint，凭据等待期间绑定改变则拒绝发送。原版本未知时不假造已固定版本；现有签名、取消、deadline 与 unknown 核实语义保留。具体接线及离线测试边界见 [修复记录](../../apps/desktop/docs/PR376_REGRESSION_FIXES_20261017.md)；不扩大冻结或真实华为/设备验收范围。

## 2026-10-20 日历写能力消费接线（provisional，离线接线已验）

> 日历窗口内容摘要（provisional）：calendar.events 仅在无 cursor 且结果完整时附带 sourceVersion；分页结果不提供完整窗口摘要。它不是账号身份、全账号修订或条件写令牌；特别是空窗口不包含账号信息，调用方须另外绑定并核验来源。真实日历及 F07 流程验收另行记录。

复用#442@3b1e6d6c已包含的#439可选CalendarProvider.writes与calendar.create/update/cancel接线，沿原Runtime/Policy/ToolGateway保留逐任务批准、配置撤销和完整metadata/result原生出机门禁。#458补充条件写入、实际资源地址校验、删除读回及额外消费验证，见[工作包](../competition/CALENDAR_CONVERSATION_WRITES_20261020.md)。依赖尚未合并主线，真实账号/平台验收未执行，不提升冻结或真实可用等级。无Core wire/数据库迁移，CalDAV响应只增加兼容的可选headers.get端口。

## 2026-10-20 已有邮件/日历工具接入（provisional）

Desktop沿原Runtime/Policy/ToolGateway接入mail.inbox普通对话、mail.accounts/mark_seen/save_draft/reconcile_send及calendar.events，原本地信头分类/单事件会议绑定保留。账号配置、逐任务审批及完整metadata/result原生出机确认分开，配置撤销和异步取消重新校验，不扩大本地分类许可。GitHub修复链接由受信配置github.repairLinks:true单独注册。Windows Host/PipeBridge及固定Windows-MCP本机目录核对已有证据，当前48项登记不代表48项真实业务均可用。账号、工作区、界面出机、语音、默认并行检查失败及152项图适配缺口见[接入记录](../competition/EXISTING_TOOL_CONNECTIONS_20261020.md)。无Core wire/数据库迁移，不冻结整个连接器或Windows接口。

## 2026-10-20 会话完整性修缮（provisional，固定1.7文字链路已验收）

Competition 按事件截面保留失败/取消/未完成任务的公开用户原文，普通对话优先保留用户信息并披露助手历史省略，Skill/私人预检保持严格预算。新增同会话只读 `conversation.read_history`，按引用、内容散列及当前许可取回原文；来源撤销贯穿旧助手回答与子任务。可选 `continuationContext:'goal'`/`priorContinuations` 为 in-process/owned JSON 增量，默认关闭，不改冻结 Core wire。历史 `owned-1.7` 在固定 `arm64-context-1-7-1020` 与显式启用进程中通过7项真实文字上下文及历史取回；不能推及默认启动。本轮 2026-10-21 隔离 Desktop 读到的配置请求 pin 为 `arm64-v5-d92a17a4-r3`/WSS，未设环境变量时沿用旧续接，且没有平台镜像摘要自省回执。合成历史范围、自动化、默认并行检查失败及未验收项见 [评估记录](../competition/CONTEXT_INTEGRITY_20261020.md)，接口仍 provisional，不能据此冻结全部记忆或新协议。

## 2026-10-20 地点补充后的答复衔接（provisional）

Desktop `subagent.dispatch` 导出策略更新为 `1.2.0`：`userRequest` 经原 `compileCoordinationGoal` 有界编译器附带同会话历史，历史从原 Desktop 上下文入口读取，保留 cutoff、withheld、Skill 过滤与出机门禁；不采信子任务自报的上下文。Weather 对中文简称的低置信度匹配新增受限完整城市名补查，不冻结全部地点解析能力。真实“今天穿什么出门→在青岛”已查到山东青岛市并给出穿衣建议；首次真实复验有模型提案 Schema 拒绝，不能据一次成功声称稳定性问题全部消除。详见 [修复记录](../competition/CHAT_CONTINUATION_REPLY_20261019.md)。

## 2026-10-19 委派聊天答复投影（provisional，文字链路真实复验通过）

稳定性增量：Provider 的可选受信 `responseFormat:'json_object'` 仅在 AgentArts 严格 JSON 角色启用，默认文本行为不变，不修改 ModelRequest 或能力冻结状态；模型代理仅记录固定格式标签。角色回执附加固定 `failureStage` 枚举，不记录模型正文或任意错误文本。`owned-1.4` 重启轮失败，`owned-1.5` 上下文通过但主桌面问候仍暴露角色身份；最终 `owned-1.6` 八项真实对话及主桌面问候通过。整仓检查未全绿，全部MOD及原生工具调用不据此冻结，详见同一修复记录。

2026-10-27 工作树增量：对 `response_json` 失败的角色回执增加受限的响应形状分类、字符数和结束原因，不记录模型原文或解析异常；这是后续诊断能力，不改变解析、自动重试、工具执行或已部署版本，也不能反查此前未记录的响应。

Desktop `subagent.dispatch` 导出策略 `1.1.0` 在现有有界 JSON result 中附加可选宿主原问题 `userRequest`，子任务正文与可信 footer 的 `resultMetadata` 分离。原问题仅来自当前任务的委派 checkpoint，不采信子任务同名字段；保留原任务/版本/导出守卫、状态与错误。云端为普通 continuation 注入用户答复提示，初始派发和修复报告路径不变。无 Core wire、公共 envelope、数据库迁移或新依赖；旧待核实任务不重绑、不重发。自动化、真实验证及限制见 [修复记录](../competition/CHAT_CONTINUATION_REPLY_20261019.md)，不扩大冻结或全部业务可用范围。

## 2026-10-18 主文字／Live 工具消费接线（provisional）

最新定向分组检查 226/226，包含远端并行整合后的重叠补测；teacher 多轮、DEV 提案隔离、首次 user-work／追加会话的自动补丁核实续接、Live 原等待期限及 Windows 夹具修复见 [增量证据](../competition/evidence/conversation-wiring-20261018/SUPPLEMENT.md)。F15 实际复用通用图驱动，F20 的 Synthetic 验证不构成其业务入口接通。

文字用户请求继续由原 parent 锚点强制交给原 `user-work` child；Live 使用同 UI conversation 和 `request_work/read_context/wait_for_task`，不创建第二业务执行器。原 Runtime 增加可信 `developerWorkflows`、`isUserPresent`、精确会话／待审批参数读回及 F15 同 worker 消费；HostTask 审批沿原输入、revision、digest、期限恢复，unknown 不重放。主对话目录保留完整公开入口 Schema，`modelExposure:'internal'` 仅为宿主目录投影，不删除内部 RegisteredTools 或授予权限；Live 完整 Schema 分页仍受 32K 上限约束。

Desktop 组合原公开开发工作流、固定命令、Git/GitHub 和测试定位；显式配置、原工作区许可、精确资料出机及逐写授权仍分别检查。通用电脑控制消费用户独立安装的 Windows-MCP 0.8.8，真实 F9 在场、原执行记录、跨引擎互斥和未知结果封闭保留，结果仅 observed。持续责任复用原 Scheduler、confirmed 来源 Evidence 和原 durable event sink，不增加调度器或任务库。

没有新增 Core wire operation、数据库迁移或 frozen 能力；新增 Desktop 直接依赖使用已有 workspace 包，Windows client 使用已锁定 MCP SDK 1.31.0。本轮 Local/Synthetic 与真实云、模型、设备验收分账。28 图、185 节点及其 adapterRequirements 仍是设计／契约目录，不能当成全部业务已接通。具体接口、缺配置及归属见 [自有消费矩阵](../competition/OWNED_CONVERSATION_WIRING_20261018.md)、[28 图矩阵](../competition/IMAGE28_CONVERSATION_WIRING_20261018.md)、[开发部署配置](../competition/DEVELOPER_DEPLOYMENT_CONFIG_20261018.md) 与 [Windows client](../../packages/windows-client/README.md)。

## 2026-10-17 F15 预览结果投影修复（provisional）

注册的 `coding.repair.preview` 与 Desktop N04 别名在原 ToolGateway 保存执行结果及签署工作流回执前，仅投影会话确认和各补丁路径、前后 SHA、变更标记；不返回完整预览正文。宿主本地预览和补丁/CAS 校验不变，实际源码导出仍需原精确原生许可。未新增 Core wire、依赖或迁移；本地回归不代表真实镜像/华为整图已复测，不提升冻结状态。

## 2026-10-17 镜像 F15 编码最小修复（provisional）

[V6 接线](../competition/CODING_MINIMAL_REPAIR_V6.md)说明原 F15 的多轮失败修复、原子任务入口 `coding.repair.workflow`、独立编码宿主与包级验证指纹。新增 `@personal-agent/contracts/coding-repair` v1 是进程/工具数据，不增加 Core wire 或数据库迁移。镜像实际消费 jsdiff 与 TypeScript Compiler API；原本机 Runtime/Policy/ToolGateway/Evidence 继续负责授权和可信执行。

主分支交付需当前 required 验证 VALID、相关用户基线 CAS 及逐文件读回；isolated 影子只产出验证 artifact、不发布主目录。固定版 AgentArts WSS/HTTPS、原生精确源码与元数据出机门禁继续保留。实现、分项测试、完整图和真实云发布分别登记，不扩大冻结范围，不据此宣称28条全部业务已验。

## 2026-10-16 远程 MCP 有界缓存与原 Runtime 回执（provisional）

`RemoteReadonlyMcpOptions.readRunReceipt` 为受信宿主同步只读查询，绑定 task/run 与原参数摘要；只回收持久 confirmed/failed 的本地缓存，unknown 保留。`TaskRuntime.isToolExecutionActive` 只观察当前进程首次 Gateway 分派的精确输入标记，不授予执行权限、不从 SQLite 恢复；Desktop 消费原执行记录、原结果 checkpoint 和该标记。无 wire、Schema、迁移或新依赖；接口继续 provisional，真实平台/真人及完整 MOD-06 验收未由合成容量回归完成。见 [修复与验证](../modules/MOD-06-CAPACITY-RECEIPTS-20261016.md)。

## 2026-10-17 审批恢复与 WSS 结果预算修复（provisional）

AgentArts Runtime 工厂增加仅可信组合可注入的非秘密 `deploymentVersion` 与同步 `assertDeploymentBinding`，复用原 `coordinationBinding` 和任务 checkpoint；HTTPS/WSS 固定版本，同版凭据可刷新。Competition 任务在批准写入前、直接恢复前及云端发送前核对原配置；缺失或失配返回 `REVISION_CONFLICT`，不重新绑定旧任务，不先消费授权。显式模型子任务也按原父派发、原选择及执行种类恢复。

`OwnedWorkflowAdvanceRequest.resultFits` 仅由可信传输组合注入，workflow JSON 白名单仍拒绝该字段。WSS 对完整事件数组执行现有 64,000 字节预算；输入摘要只还原同绑定原输入，工具结果引用保留原操作摘要和 Evidence。不可交付的新节点明确 unavailable 并保留可续检查点，unknown 不重放；HTTP 原容量与小结果形状保留。未增加 Core wire、数据库迁移、第二任务库或协议容量，也未扩大冻结范围。具体行为与验证边界见 [V5 接线](../competition/DESKTOP_AGENTARTS_MODELS_V5.md)。

## 2026-10-16 Desktop WSS／语音／模型目录增量（provisional）

Desktop 多会话、草稿、原生推理强度与音频诊断均复用私有 IPC；任务、审批及听写结果绑定原对话，不新增 Core wire 或执行循环。对话存储 v4 保留 v1–v3 历史及迁移前备份；回退不能直接用旧版读取 v4。

Huawei SIS 增加兼容的 `HuaweiSisRequestAuthPort`，由可信宿主对固定区域、项目的 ASR/TTS 请求签名，与原 `HuaweiSisTokenPort` 二选一。Desktop 长期访问密钥以独立 safeStorage 密文保存；不向 Renderer 返回密钥或签名头。此端口仍 provisional；配置、鉴权探针、实体设备及 AgentArts 转发分别验收，长期凭据不证明已有 AgentArts→SIS 接口。

[V5 接线说明](../competition/DESKTOP_AGENTARTS_MODELS_V5.md)记录固定版本 WSS 主通道、同版原生语音转发、受信模型目录与加密默认选择。
原 query 增加可选 `executionModel`，原 `subagent.dispatch` 增加可选 `reasoningEffort`；旧输入兼容，原 Core wire、WS 帧和数据库迁移不变。
主／子模型选择绑定目录 revision 并持久化在原 checkpoint；未知结果不换模型重试。`readSubagentTasks()` 只投影原任务。
目录可见不等于模型授权或真实推理通过；原 API 配置保留。新增接线保持 provisional，真实云端、设备与模型能力分别验收，不扩大冻结范围。

本机 `task.reconcile.finish` 是私有 Desktop IPC，只能由原面板/工作区对已取消或过期的 confirmed subagent export-withheld 任务发起。原回执、所有子任务绑定及完整读集 CAS 通过后，原任务才进入 cancelled/failed；已收到的历史失败回执在同事务留下失败消费审计，不重发云请求或工具。未来 WSS 明确终态错误与应用解析失败分别处理，unknown 仍保留 hold。没有新增 Core wire 或数据库迁移；实现与真实验证分开见 V5 说明。

## 2026-10-16 V4 生产消费接口（provisional）

[V4 接线](../competition/WORKFLOW_WIRING_V4.md)新增 Runtime Application 的主动 host/原任务生命周期、
真实 HTTP/SSE 镜像签名适配、原决策工具组合、公开 Memory/当前上下文校验和 OwnedWorkflowHostBridge 工厂。
同次影子意图经原 ToolGateway 回执、可信资源/用户比较设置及 checkpoint 进入 Engine；F23_N04 为写、N05 只读原 operation。
Desktop 通知/语音当前参数确认及旧 Todo 策略复用同一 NotificationService/原 CAS。
这些是进程内及现有镜像协议增量；没有新增 Core wire operation、替代数据库、静默模型回退或冻结能力。
实际模型/账号/设备/平台验收和本轮构建、PR、发布分别记录；旧 V3 云版本不代表本轮已部署。

## 2026-10-15 当前真实证据与各MOD消费责任（不扩冻结）

[完整实测汇总](../competition/evidence/test-image-v3-20261015/full-workflow-results.json) 与 [发布回执](../competition/evidence/test-image-v3-20261015/owned-release.json) 证明新ARM64 SWR/云精确版本目录、真实AgentArts新代理及同版镜像本机Docker+本机Runtime/Laya两条公共编码主影子/CAS，共41条Evidence。两条全链不在远端Runtime跑；各分支父succeeded，协调锚点created。Laya全链输入182–618ms未达150ms，未校准站点真实升级DeepSeek。首轮鹈鹕partial失败保留。

所有新增工作流、签名host、平台服务和主动接口保持provisional；缺真实provider/账号/授权的具体能力仍unavailable。28图185节点保留且串行，不能当全部真实业务完成；日常影子收益机会开关尚未验。本节覆盖后续下文“未发布/主影子未通过”等早期时间状态，但不覆盖原始失败，也不新增wire冻结。

每个MOD负责人自己接实际调用方、跑必要消费测试并交Evidence/文档，具体唯一责任与公开依赖见 [十项接线包](../competition/COLLABORATOR_WIRING_PACKAGE.md)、[全MOD交接](../modules/CURRENT_MOD_WIRING_HANDOFF.md)。平台MCP、原生知识、trace与效果评估应逐面绑定受信adapter并独立读回；本机Wiki/本地MCP或模型代理均不能代替相应平台验收。


## 2026-10-15 V3 主动责任与通知接线（provisional）

新增接口复用原 Runtime SQLite、ConnectorHost、Policy/ToolGateway、Evidence 和 Scheduler：
`createRuntimeProactiveConnectorHost`、`createRuntimeNotificationHost`、`createProactiveWorkflowSession`
由 `@personal-agent/runtime/application` 导出，`createRuntimeAtomicStatePort` 由 Runtime 公开入口导出。
镜像 `proactiveVersion:1` describe/advance 继续走原 `/invocations`，输入与结果签名绑定原
task/session/controlRevision/deadline；签名不授予工具权限。主动来源先持久化事件批次再推进 cursor，
未知操作读回原执行；无人值守/归来不续期限、不重发通知。静默 feed、用户打扰配额和多渠道同轮计数
使用同一原子状态，旧通道预占在实际发送前按最新策略复查。
完整形状、端口所有权和缺口见 [协作者接口](../competition/PROACTIVE_COLLABORATOR_INTERFACES.md)，
实现与验证记录见 [V3 测试说明](../competition/TEST_IMAGE_V3.md)。这些增量没有冻结新的 Core wire
operation，没有新增数据库迁移；离线真实 HTTP/SQLite 集成和容器目录检查不等于账号、设备、平台部署
或全部 28 条业务链验收。下节是早期全图增量的历史状态，不覆盖后续独立回执。

## 2026-10-15 本机 Laya／镜像全图增量（provisional）

Owner 指定本机 Laya，28 项工作流及 185 节点仍由自有镜像编排，单图串行推进。
`decision.choose_candidate` 与逐节点 `workflow.host.*` / `workflow.guard.*` 复用现有 Runtime、Policy、
ToolGateway 和签名 HostBridge 回执。catalog 新增 designCoverage 和 adapterRequirements；模板 `2026.10.15.2`
保留原图决策要点、模型分工、汇合及验收语义，提供逐图摘要。没有新增本地 wire 字段、数据库迁移或冻结能力。
旧模板或嵌入式 checkpoint 不在新配置下重放；未知写入继续在原版本核实。
本机 ARM64 目录验证通过，但 Laya 正反质量和鹈鹕主／影子完整修复仍未通过，镜像未发布。
接口、148 个绑定及真实失败证据见 [接线说明](../competition/LOCAL_LAYA_WORKFLOW_WIRING.md)。
## 2026-10-15 main 已合入增量（逐项保持原验证边界）

合入基线 `origin/main@8c395f5f` 已包含以下三个工作包；下文历史的“待评审/未集成”是当时记录，不能覆盖本节已合入事实。这里登记公开实现与主线状态，不新增 Core wire capability、数据库或冻结范围。

- **#350 原生 thinking**（`2009d4c1`）：沿现有 ModelGateway、Runtime 辅助子任务工厂及 Desktop 加密配置提供 host-only `nativeReasoning`，开关、支持列表、固定强度、输出预算和恢复身份绑定仍按原契约消费。已合入不证明所有真实模型端点支持；模型/工具链继续 provisional。
- **#361 请求级观测**（`fef57f61`）：公开 `@personal-agent/agentarts/observability` 的 `validateInvocationIdentity`、`projectTraceObservation`、`projectRunLogObservation`、`buildRunLogPath`，以及现有手工 reader 的 `readAgentArtsTraceObservation`/`readAgentArtsRunLogs`。读取有绝对 deadline、取消、大小上限、单次 GET、禁重定向和脱敏约束；实际 invocation 身份来自受信调用记录。平台日志关联回执不等于完整 trace、命中版本、成本、效果评估或原生知识已验证，缺字段/权限/adapter 仍明确 unknown/unavailable。见 [MOD-32](../modules/MOD-32-AGENTARTS-OBSERVABILITY.md)。
- **#359 取消后的补丁核实收口**（`8c395f5f`）：现有 `WorkspacePatchReconciliationAdapter.reconcile` 与 `TaskRuntime.reconcileToolExecution` 在 Competition 已申请取消时仍先保存原 applied 结果、普通工具结果与 marker 确认；仅无 started/unknown 工具和云端 inflight/unknown 后确认取消。未知写不重做，已发生副作用保留，补丁成功不等于任务成功；取消受理仍不等于执行已停止。见 [补丁恢复验收](../../packages/coding-tools/ACCEPTANCE-20261013.md)。
## 2026-10-15 最终可见请求格式（provisional）

可信 Competition 宿主显式选择的 requestFormat 在 Provider 序列化/计量之前完成既有 MaaS 思考开关转换，并参与模型、预算与子任务恢复绑定；镜像 fetch 不再改写正文。无新 wire operation、迁移或冻结项。完整官方模板、生产真实计量与 MaaS 匹配仍未验收，见 [工作包](../modules/MOD-04A-FINAL-REQUEST-BUDGET-20261015.md)。

## 2026-10-15 Competition 预算展示（provisional）

[预算展示工作包](../modules/MOD-04A-BUDGET-DISPLAY-20261014.md) 沿既有 modelApi.state / Admin snapshot 展示经过宿主校验的 Provider 计量元数据，保持原 IPC 和 wire Schema；不持久化新增采样、正文或凭据。默认 meter 未配置则未计量，隐藏上下文未知。固定官方词表的 Windows 原始文本核验不等于完整模板/MaaS 验收，生产不自动启用实验 meter。无新增 capability、迁移、产品依赖或冻结范围变化；原生 Electron/IPC 烟测通过，云调用 0。

## 2026-10-14 Competition 可见模型请求预算（provisional）

[F27 Provider 工作包](../modules/MOD-04A-VISIBLE-REQUEST-BUDGET-20261014.md) 增加 host-only `VisibleRequestTokenBudget`、`ModelCapabilities.requestTokenBudget` 和 `ModelResult.requestBudget`，沿 OpenAI compatible 序列化与 Competition 子任务工厂接线。明确模型/tokenizer/configuration 版本及显式窗口，计量工具提示包装之后的完整 Provider 请求；输出预留映射实际输出字段，凭据前/后校验，SQLite 恢复绑定预算描述。无计量器明确 unmeasured；hiddenContext 为 unknown，不能据此保证平台完整上下文窗。无新 wire capability、Schema、迁移、依赖或 frozen 范围变化；真实模型/tokenizer、自有镜像及 Desktop 展示仍待验收。见 [ADR-0026](../adr/0026-visible-model-request-budget.md)。

## 2026-10-14 Competition 编译上下文增量（provisional）

[F27 上下文工作包](../modules/MOD-09-CONTEXT-BINDING-20261014.md) 沿原 `coordinationInput` 与 TaskRuntime 增加 `competition-context:v1` 摘要绑定和 host-only `CoordinationGoalTokenBudget`。可信同步计数只覆盖最终编译 goal，加宿主输出预留；Desktop 未配置已验证 tokenizer 时记为 unmeasured。字符上限仍为 16000 UTF-16 units；发送、凭据等待与恢复比较版本，新检查点由原逐事实父/子任务删除链路清理。无 wire capability、Schema、迁移或冻结范围变更。真实云调用 0，非作者评审及集成待完成；见 [ADR-0025](../adr/0025-competition-context-binding.md)。
以上三个上下文/预算工作包随 `origin/main@18ec9efe` 合入本分支；原日期、作者记录和验证边界保留。“评审及集成待完成”为当时状态，不覆盖后续 Git 合入事实；不据此增加 frozen 范围或真实服务验收。

## 2026-10-13 Competition 辅助模型原生思考配置（provisional）

[MOD-04A 首批架构落地](../modules/MOD-04A-NATIVE-REASONING-20261013.md) 沿现有 Runtime 工厂、ModelGateway 和 Desktop 加密配置增加 host-only `nativeReasoning`（开关、支持列表、固定强度、输出预算字段）。原生配置与步骤预算独立，恢复绑定配置版本与声明；参数拒绝先于凭据/网络。无新增 wire capability、Schema、数据库迁移或依赖，Core Runtime Profile 1 冻结范围不变。该原始交付阶段真实云调用 0，配置和离线测试不证明真实端点支持；后续已由 #350 合入 main，见上节。边界见 [ADR-0024](../adr/0024-competition-native-reasoning.md)。

## 2026-10-12 新版真实云场景登记（不提升冻结范围）

自有 ARM64 镜像源码 `194799c6979ed47d20dfd2d3ea17bbfd16f63fd6` 的未合并分支已取得真实 Huawei WSS → MaaS → 本地 Policy / 生产 workspace.read_text → Evidence → 云端续答证据，任务 succeeded，执行 1 次，Evidence 1 条，HTTPS 应用调用 0。重开 Runtime Application 后仅持久读回通过，不重放工具；真实云端 `/invocations/bindings?endpoint=Latest` 发现 8 Workflow / 3 Controller。详见 [验收记录](../modules/AGENTARTS-HUAWEI-LIVE-COMPATIBILITY-20261012.md)。

仅固定公开合成文件读取场景可记为真实验证，接口继续 provisional，Core Runtime Profile 1 冻结集合、wire 1.0.0 和候选 1.0 均不变；不能据此公布未注册能力或提升所有连接器/绑定的 verification。main 集成、完整自主修复、真实 Wiki、写入及平台 trace/评估仍待独立验收。下文旧日期 unavailable / 未验收条目是当时状态，不覆盖本增量，也不由本增量整体转为可用。

## 2026-10-12 镜像可执行绑定登记

`getOwnedBindings`、`OwnedAgentOrchestrator.invokeWorkflow/invokeController` 与受保护 `/bindings`
是 MOD-29/30/31 的镜像专用 provisional 增量，固定 8 Workflow/3 Controller；
绑定1.0.0信封通过现有 HTTP/WS query 消费，World/Plan报告与旧可执行结果隔离。
不进入 Core Runtime Profile 1 冻结集合，无数据库迁移，不扩 candidateVersion1.0。
目录和调用实现不等于真实 Provider、平台 Controller、账号工具或部署可用。
接口与验证边界见 [绑定接口](../competition/OWNED_IMAGE_BINDINGS.md)、[ADR-0015](../adr/0015-owned-workflow-controller-bindings.md)。

## 2026-10-09 自有镜像与 Wiki 状态补充

自有镜像实现 HTTP `/ping`、`/invocations`、WS `/ws` 和受保护 `/invocation-status`，复用 ModelGateway、Coordination 动态工具目录/继续轮次/修复候选；精确接口见 [镜像接口](../competition/OWNED_IMAGE_INTERFACES.md)。传输0.1.0为独立provisional契约，不扩展本地wire冻结集合。本地check与合成容器证据不能提升真实云状态，真实AgentArts仍unavailable。

WSS主通道、显式HTTPS备用、同会话复用、发送前持久身份与未知防重发已在本分支接线；公开网关路径、真实调用及自动status恢复消费者尚未验收/交付，不能公布生产capability。Wiki自动同步仍是设计：来源适配/Memory投影由goo122在MOD-08/09发布，复用既有公开端口；真实Wiki/云端出机与端到端失效传播另验收。

知识受控写入和固定 MCP/Skills已有受限增量，以当前公开源码/README为准；本文较旧历史矩阵不能抹去这些增量，也不能据存在代码冻结整个模块。合并确认是开发规则，不成为产品运行时授权或接口冻结证据。

<!-- current-design-20261009 -->
> 当前协作规则（2026-10-17）：[接线交付总包](../competition/COLLABORATOR_WIRING_PACKAGE.md) · [模块分工](../MODULE_ASSIGNMENTS.md) · [当前设计](../design/CURRENT_DESIGN_20261015.md)。各 MOD 负责人自行闭环实现、公开契约、实际调用方接线、必要测试与 Evidence/文档。常规 PR 首轮须有合资格非作者有效批准，后续仅修复 CI 的提交保留批准；Owner zemeng5208 对具体 PR 的审核例外须在该 PR 明确记录，不视为独立批准。拥有合并权限者（包括作者）可在必需技术 CI 通过、严格同步 main、无冲突且阻断意见已处理后正常合并；四位协作者跨 PR 均衡承担审查与合并，禁止强推、直接推 main 或绕过技术检查。历史正文、作者与验收按原日期保留，旧流程不作为现行门槛。

2026-10-11 [MOD-08O](../modules/MOD-08O-PAIRED-CITATION-MEMORY-01.md) 在 PR #322 上继续：
peer 可选 readCitation、桥接版本 2（PA2，旧 PA1 仅检索）与 Runtime `wikiSource.acquireWiki`。
TrustedKnowledgeSource 的读取租约可选提供既有 ReadOnlyPageVaultPort.readPage；缺少稳定页
身份或引用能力时记忆来源 unavailable。接入原 WikiSource/逐条确认，不增加 task wire
capability、迁移或依赖。接口保持 provisional，未完成真实用户/云端或主线集成验收；
方案见 [ADR-0021](../adr/0021-paired-citation-memory.md)。

2026-10-11 [PR #322](https://github.com/zemeng5208/PersonalAgent/pull/322) 已交付、待非作者评审/集成：[MOD-08M](../modules/MOD-08M-UNICODE-PAIRING-01.md)
新增 `@personal-agent/knowledge/pairing` 与 Runtime Application `createObsidianPairingHost`。
它们是 **host-only provisional** 组合端口，复用既有 KnowledgePort 和工具/Policy 链，
不新增 task wire operation、数据库迁移或云 capability。后续本地增量
[MOD-08N](../modules/MOD-08N-AUTHENTICATED-BRIDGE-01.md) 增加公开
`@personal-agent/knowledge/bridge` 的版本 1 回环 TLS 指纹/一次性密钥消息协议及原生配对窗口，
仅私人只读检索，仍 **provisional**；下方知识模块的完整可用性不提升为 frozen。方案见
[ADR-0020](../adr/0020-obsidian-authenticated-bridge.md) 与
[ADR-0019](../adr/0019-obsidian-runtime-pairing.md)。

版本：1.3 · 日期：2026-09-27 · 基线提交：`9c40a0853b8db9e05e91c978e35d8e1a40788b39`

协议负责人：`goo122` · 核心认知与 AgentArts 消费负责人：`zemeng` · 连接器消费负责人：`Potatos498`（2026-10-07 三人独立交付重置）

2026-10-07 协作规则修订：接口变更由实施者提供契约、兼容说明、自审和消费验证；不以指定协作者的 PR 批准为冻结或交付门槛。本文历史的非作者评审记录保留为事实，不再构成新工作的人员等待条件。

## 1. 目的

2026-10-08 自有云端镜像工作包（[记录](../modules/AGENTARTS-OWNED-IMAGE-MIGRATION.md)）：
新编排包复用既有 ModelPort/Coordination 应用 JSON；HTTP 受信可选头 `X-PA-Deadline` 传递原期限，旧平台可忽略。
普通 confirmed 续答仅在含 repairContext 时进入修复提示；Schema 和冻结集合未改变。
本地 HTTP/Fake/文件验证不提升 AgentArts 真实 deployment、trace、评估或整链冻结状态。

本文是当前跨模块接口的唯一状态登记。它回答四个不同问题：

1. 接口形状是否已经冻结；
2. 本地生产实现是否存在并在握手中公布；
3. Fake、单元测试或真实外部服务分别验证了什么；
4. 尚未提供的能力应如何被消费者处理。

**冻结只承诺列出的接口形状和语义保持兼容，不代表盘古、AgentArts、第三方账号、语音或 Windows 执行已经可用。** Schema 中出现但生产 Runtime 未公布的 operation 一律按 `unavailable` 处理。

当前产品部署优先级由[华为 ICT AgentArts Competition Profile](../competition/HUAWEI_ICT_AGENTARTS_PROFILE.md)定义：只实施 `huawei_ict_agentarts` 比赛主路径，`local` 作为可选保留。这里的 **Core Runtime Profile 1 是接口冻结集合**，不是部署 profile；两者不能混同。Competition 架构已接受不代表 AgentArts 能力已可用或接口已冻结。

### 1.1 部署 profile 状态

| 部署 profile | 优先级 | 当前能力 | 接口规则 |
| --- | --- | --- | --- |
| `huawei_ict_agentarts` | 当前唯一优先实现与比赛验收路径 | 架构 accepted；接口 `provisional`；main 已合入 #317 的受限 WSS 读取与审批实现；2026-10-12 真实读取/Evidence 回执绑定独立固定版本镜像，并非 main HEAD 实测；其余业务场景和实体设备仍分别验收 | 只在明确已部署配置中使用已验证场景；不静默回退，不扩大冻结集合 |
| `local` | 可选保留 | 现有 Agent/Model 部分实现为 `provisional` | 不删除既有代码；新增 Local 能力不阻塞 Competition，也不计入比赛验收 |

## 2. 状态定义与冻结门槛

### DEV-WORKFLOWS 开发增量（2026-10-03）

> 测试失败定位（provisional）：已有定位器可识别完整的 Node 语法检查诊断，结果 reporter 增加 node-check。Desktop 公开解析入口继续去除源码片段；日志解析不提供执行或额外读取权限。F17 图及真实仓库验收另行交付。

历史上 PR #276 的 MOD-33/34/36/38 Local Profile 增量由 zemeng 启动；2026-10-07 最新分工为 goo122 负责 MOD-33/36/37，Potatos498 负责 MOD-34/35/38，接口范围和历史证据不因交接改变。
公开 `@personal-agent/github`、`@personal-agent/coding-tools` 的开发修复与受控 Git 工厂、
`@personal-agent/cognition` 的 Review/Issue 工厂以及 `@personal-agent/runtime/dev-workflows`
新组合入口。精确输入输出以各包公开 exports 为单一来源，状态 **provisional / 待真实宿主闭环验证**；
不新增 wire operation，不更改 Competition 默认组合或冻结矩阵。

所有 GitHub/工作区/Git 工具经既有 Runtime / Policy / ToolGateway，缺宿主注册或配置返回
不支持；未知写入等待原执行核实，模型不能生成授权或验证回执。Windows Foundation 验证构建和
类型，Fake 测试覆盖受控工具路径；真实 GitHub 写入读回和普通 Windows 主机上的完整修复闭环仍未验收，
因此保持 provisional。模块与文件所有权、集中验证交接见
[本轮交接](../modules/DEV-WORKFLOWS-HANDOFF-20261003.md)。

### MOD-30-WORKFLOW-INPUT-01 开发增量

`AgentArtsRuntimeConfig` 和可信 Runtime 工厂新增可选 `workflowGoalInput`，将适配器构造的
请求文本映射为一个 Workflow 开始变量的 `inputs`；未配置继续使用智能体 `query`。此选项是
provisional 进程内配置，不是 wire operation、完整多输入映射或云端可用性证明。适配器与
工厂合成验证不冻结 CloudAgentPort，也不证明工具提案/恢复或真实 Workflow 接通。详见
[工作包与官方依据](../modules/MOD-30-WORKFLOW-INPUT-01.md)。

### 事实变化消费开发增量

2026-10-06 管理补修：SQLite host-only `listUserFactHeads` 通过现有受信私人管理入口
列出当前 user-confirmed/private 头，包含撤回及过期记录，以便重启后仍能精确删除历史。
复用已有有界快照分页，和消费查询 token 隔离；不扩展 `MemoryQueryPort` 或 wire capability，
不授予消费/出机权限，无迁移。增量待非作者评审，状态仍为 provisional。

PR #89～#91 已合入 provisional 的 `MemoryQueryPort`、`FactChangeFeedPort`、批次解析、
Fake、SQLite 提供者与可恢复投影。它区分 query snapshot、feed 水位、消费 checkpoint
和 graphRevision；读者不能任意 ack 序号。离线持久实现不证明真实事实来源或生产自动消费，
不得新增 wire capability 或宣称 frozen。详见
[MOD-28-FACT-CHANGE-FEED-01](../modules/MOD-28-FACT-CHANGE-FEED-01.md)。

| 状态 | 含义 | 消费者规则 |
| --- | --- | --- |
| `frozen` | 单一来源、实现、Fake/失败夹具、消费端验证、负责人自审和 CI 均有证据；外部行为会改变语义时还需真实目标验证 | 可以并行开发；同一主版本内只做向后兼容扩展 |
| `provisional` | 已有部分类型或实现，但仍缺消费验证、完整语义、真实关键路径或稳定注入边界 | 只用于受控开发；不得据此形成不可逆依赖 |
| `unavailable` | 没有生产提供者、没有能力公布，或关键接口尚未定义 | UI 显示不可用；调用返回 `UNSUPPORTED_CAPABILITY`；不得静默回退 Fake |
| `deprecated` | 已有替代接口并处于迁移期 | 只维持登记的兼容窗口，不新增消费者 |

冻结检查表：

- [x] JSON Schema 或公开 TypeScript 类型有单一来源；生成产物一致。
- [x] 对应生产实现存在并只公布实际支持的 capability。
- [x] Fake 和关键错误/取消/冲突路径可重复运行。
- [x] 至少一个真实消费端通过公开入口使用，没有读取私有数据库或 checkpoint。
- [x] 非作者评审与 CI 已通过，冻结基线可定位到提交。
- [ ] 对依赖外部平台且外部行为会影响接口语义的能力，完成真实目标系统闭环。

最后一项只适用于盘古工具调用、AgentArts、真实连接器、语音、Windows 操作等外部能力。它目前没有满足，因此这些能力不进入冻结集合。

## 3. 已冻结：Core Runtime Profile 1

冻结基线由 PR #1 的公共协议实现和 PR #34 的查询/恢复接口共同形成。PR #34 的精确实现提交为 `e5e20cad16566c6bdf821b7880efad96f0513ef1`，已由 `zemeng` 非作者批准，Foundation CI 通过并合并。PR #31 的 Runtime-owned 模型上下文也已合并，但它是内部编排策略，不属于本 profile 的冻结承诺。

### 3.1 消息与错误

| 接口 | 单一来源 | 冻结内容 | 运行时状态 |
| --- | --- | --- | --- |
| `Request` / `Response` / `Event` 信封 | `packages/contracts/schema/protocol.json` | `protocolVersion`、关联 ID、deadline、operation、结构化 data/error、`evidenceRefs` | `frozen` / 可用 |
| wire 主版本 | `PROTOCOL_VERSION = "1.0.0"` | 主版本不兼容拒绝；新增 operation 必须经能力发现 | `frozen` / 可用 |
| JSONL 帧 | `encodeFrame` / `FrameDecoder` | UTF-8、LF 分帧、最大 1 MiB、残帧拒绝 | `frozen` / 可用；不代表 Named Pipe 已实现 |
| 公共错误码 | contracts `Error.code` | 输入、版本、授权、范围、缺失、不支持、冲突、限流、超时、外部失败、结果未知、游标失效和取消的区分 | `frozen` / 可用 |

这里只冻结三类信封的公共字段和本 profile 所列 operation 的 payload/result；不把九类 Event 的所有业务 payload 或任何未公布 operation 一并冻结。错误码登记被冻结，但某个 capability 是否会产生特定错误仍由该 capability 的状态决定。

### 3.2 任务、会话和审批只读面

| operation | 冻结请求/结果 | 提供证据 | 可用性 |
| --- | --- | --- | --- |
| `system.handshake` | `supportedMajor`、客户端能力 → 协议版本、实际 capabilities、sessionRef | Runtime、Client、Fake、桌面 | 可用 |
| `task.submit` | goal、conversationId、附件引用、幂等键 → taskId/state/revision | Runtime 持久实现、Client/Fake | 可用 |
| `task.get` | taskId → TaskSnapshot | Runtime、Client/Fake | 可用 |
| `task.list` | conversationId/states/分页/固定水位 → 任务页 | PR #34 Runtime、Fake、Desktop 恢复 | 可用 |
| `conversation.list` | conversationId/分页/固定水位 → 会话及完整任务历史 | PR #34 Runtime、Fake、Desktop 恢复 | 可用 |
| `approval.list` | approvalId/taskId/state/分页 → 脱敏审批快照 | PR #34 Runtime、Fake、Desktop；不返回原始参数 | 可用；无工具审批时为空 |
| `task.cancel` | taskId/reason → cancelAccepted 与当前状态 | Runtime、Client/Fake | 可用；受理不等于已停止 |

冻结的 `TaskSnapshot` 基础字段为 taskId、state、revision、updatedAt、steps、evidenceRefs，以及当前可选的 goal、conversationId、attachmentRefs、resultSummary、error、cancelRequested。后续增加结构化结果只能作为兼容扩展；在新字段可用前，消费者不得解析 `resultSummary` 中的模型元数据尾缀形成新协议。

`task.list` 和 `conversation.list` 首次读取取得 `snapshotSequence`，续页保持同一水位，快照完成后从该水位读取任务事件。审批参数只暴露摘要哈希和固定的 `argumentSummary: "redacted"`。

### 3.3 全部 17 个 operation 状态矩阵

| operation | 契约状态 | 基础 Runtime 公布 | 条件公布 / 当前处理 |
| --- | --- | --- | --- |
| `system.handshake` | `frozen` | 是 | 返回实际 capability，不按 Schema 推测 |
| `task.submit` | `frozen` | 是 | 成功仅表示受理，自动分派由 Runtime Application 管理 |
| `task.get` | `frozen` | 是 | 返回持久 TaskSnapshot |
| `task.list` | `frozen` | 是 | 固定水位分页 |
| `conversation.list` | `frozen` | 是 | 固定水位分页；不是模型上下文策略 |
| `approval.list` | `frozen` | 是 | 返回持久脱敏记录；是否配置 ToolGateway 不改变只读查询能力 |
| `task.cancel` | `frozen` | 是 | `cancelAccepted` 不等于执行已停止 |
| `event.subscribe` | `provisional` | 是 | 需配合进程内 `readEvents`；完整生命周期未冻结 |
| `capability.list` | `provisional` | 否 | 仅配置 ToolGateway 时公布 |
| `authorization.respond` | `provisional` | 否 | 仅配置 ToolGateway 时公布 |
| `tool.invoke` | `provisional` | 否 | 仅配置 ToolGateway 时公布；真实模型工具链未验收 |
| `settings.get` | `unavailable` | 否 | Schema/Fake 已有；生产返回 `UNSUPPORTED_CAPABILITY` |
| `settings.update` | `unavailable` | 否 | Schema/Fake 已有；生产返回 `UNSUPPORTED_CAPABILITY` |
| `connector.connect` | `unavailable` | 否 | ConnectorHost 存在但未接 wire 路由 |
| `connector.disconnect` | `unavailable` | 否 | ConnectorHost 内部参数与 wire 账号语义尚未统一 |
| `voice.start` | `unavailable` | 否 | 该 Core wire operation 未公布；既有 Desktop 私有语音及 Realtime 端口不等于此 operation 可用 |
| `voice.stop` | `unavailable` | 否 | 该 Core wire operation 未公布；本机停止播报仍不能替代 `task.cancel` |

### 3.4 九类事件状态矩阵

| event type | payload / 生产者状态 | 传输状态 |
| --- | --- | --- |
| `task.created` | Core Runtime payload `frozen` / 可产生 | `event.subscribe` 与 `readEvents` 仍为 `provisional` |
| `task.state_changed` | Core Runtime payload `frozen` / 可产生 | 同上 |
| `task.progress` | Core Runtime payload `frozen` / 可产生 | 同上 |
| `task.completed` | Core Runtime payload `frozen` / 可产生 | 同上 |
| `task.failed` | Core Runtime payload `frozen` / 可产生 | 同上 |
| `task.cancelled` | Core Runtime payload `frozen` / 可产生 | 同上 |
| `approval.requested` | `provisional` / 仅工具装配路径 | 同上 |
| `tool.completed` | `provisional` / 仅工具装配路径 | 同上 |
| `notification.created` | `unavailable` / 此 Core wire 事件未公布 | 同上；不能因 Schema 或 Desktop 私有通知存在显示为公开 wire 已接通 |

### 3.5 冻结范围之外

Core Runtime Profile 1 **不包含**模型工具调用、工具执行、持续授权、Evidence 内容、Artifact、设置管理、连接器账号、语音、MCP、Skills、知识/记忆、Windows Host、AgentArts 或打包生命周期。它们不得借用 wire 1.0.0 的版本号宣称已经冻结。

## 4. 已实现但尚未冻结

下表保留各接口的早期登记与证据；其中较旧的“尚未接线”或“尚未验证”描述须结合本页顶部按日期登记的后续有限增量阅读。后续增量不自动证明整项能力已完成或冻结。

| 接口或实现 | 当前证据 | 未满足门槛 | 状态 |
| --- | --- | --- | --- |
| `event.subscribe`、`RuntimeApplication.readEvents`、Client `EventCursor` | 本地顺序、去重、缺口检测和桌面恢复测试 | 无 unsubscribe；服务端不裁剪事件，尚不产生真实 `CURSOR_EXPIRED`；未来跨进程通道未冻结 | `provisional` |
| `RuntimeApplicationTransport.send`、`activeTaskCount`、`close`、模型配置入口 | 进程内 Runtime Application 与 Desktop smoke | Host 健康/关闭/升级/未结束等待任务语义不完整 | `provisional` |
| `RuntimeApplication.submitHostToolTask`、`readHostToolTask` | DEP01 可信宿主单工具任务、SQLite checkpoint、既有审批/Policy/ToolGateway 恢复及定向测试；后续具体工具/桌面消费者见本页日期增量 | 仅限宿主注入；各具体工具的当前生产消费、真实写入读回和恢复分别验收；不公布新 wire capability | `provisional` |
| `authorization.respond` | SQLite 审批、revision、一次性授权、恢复测试；固定版本云端审批续答已有有限历史证据 | 不代表当前版本、任意模型或业务的真实闭环及跨任务授权已验收；授权与撤销边界按当前宿主实现逐项核对 | `provisional` |
| `capability.list`、`tool.invoke` | ToolGateway、Policy、Runtime、Fake 工具闭环 | 真实盘古工具提案与真实工具读回未执行；核实入口不完整 | `provisional` |
| `RuntimeApplication.prepareCompetitionToolCatalog`、`assertCompetitionToolCatalogAllowed` | DEP05 按任务选择已注册 ToolDescriptor、显式结果出口和宿主动态可用性，持久绑定精简 Schema 并在提案前复核；写工具仍走本地 Policy 审批与结果核实 | AgentArts 初始目录载荷由 MOD-04B/30 另行接线与真实发布验收；目录本身不授予执行或外发结果权限 | `provisional` |
| `workspace.stage_text_patch`、`workspace.apply_text_patch` | PR #133/#147 已合入；Policy/ToolGateway 授权和合成工作区测试有历史证据；Desktop 产品工具组合按宿主就绪条件注册 | 实际注册与执行受配置和恢复宿主可用性约束；恢复目录 ACL、写中崩溃对账、真实用户工作区及当前版本 AgentArts 工具闭环分别验收，历史检查不代表当前源码已验证 | `provisional` |
| `ToolDescriptor`、`RegisteredTool`、`ToolContext`、`ToolHost` | contracts 类型、FakeToolHost、生产 ToolGateway；Windows/MCP/Skill 已有受限消费者，具体接线见本页日期增量 | 各消费者的真实服务、写工具及设备场景分别验收，不能据局部接线冻结整个接口 | `provisional` |
| Windows Host 内部 Pipe 帧 `0.1.0` 与 Runtime Notepad adapter | [独立 Schema 与关联校验](WINDOWS_HOST_CONTRACT.md)，受信 `RegisteredTool` 通过 ToolGateway/Policy 接入，运行身份先写入 Runtime create-only checkpoint，断线只查询状态；原生桥核对 Pipe 服务端 PID，Host `verified` 源自同一目标的 UIA 写后读回，Runtime 关联回执并记录执行 Evidence | MOD16 独立短链已真实核验 PID 与 hello；Node/Bridge 组合、正式 Desktop、bind/observe、真实记事本 UIA 与完成状态读回仍待验收；未改公共 wire 1.0.0 | `provisional` 契约；执行能力 `unavailable` |
| `PolicyPort`、`AuthorizationPolicy` | 参数摘要、任务/工具/scope/期限/次数绑定及 SQLite 事务测试；受信宿主已有范围内授权与撤销接线 | 不能将已有策略或局部消费推广为全部跨任务授权和真实宿主场景已验收；公开管理端口见下节 | `provisional` |
| `ModelProvider`、`ModelGateway`、Agent 执行循环 | Fake Provider、Mock fetch、离线 Agent/工具测试 | Agent 依赖具体 `ModelGateway`；真实盘古工具调用未通过 | `provisional` |
| `StructuredToolProvider` | 严格 JSON 解析、工具名/版本/参数校验单测 | 只是文字 JSON 提案适配器；没有真实盘古闭环，不是原生 function calling | `provisional` |
| `ConnectorPort`、`ConnectorHost`、`SecretStorePort.read` | 类型、FakeConnector、宿主单测 | 账号会话未持久化；wire connect/disconnect 未接 Runtime；无真实账号 | `provisional` |
| `StoragePort` | contracts 类型、FakeStorage | 只有同步 get/set/delete；没有 revision、事务、容量和失败语义 | `provisional` |
| `CoordinationPort`、`CloudAgentPort`、Competition Runtime/工具循环 | PR #36、#49：Fake、审批恢复和 continuation 离线循环 | #72/#80 已进入 main；固定版本 WSS 文件读取/审批续答、有限 Desktop 主子委派与公开 F15 整图已有独立证据。完整平台 Trace、原生知识/MCP、全部业务及实体设备仍分别验收，不扩大冻结范围 | `provisional` |
| `createSqliteFactProjectionHost`、`RuntimeApplication.createCompetitionFactHost`、`SqliteMemoryHost.withdrawPublicSource` | DEP02 将固定 public feed/query/确认和 Runtime 持久投影组合；PR #177 已将 Application 宿主工厂合入 main，管理独立 Memory SQLite，来源修订/撤回以 CAS 写入幂等 Fact 变化事件 | 受信来源读回、生产触发/生命周期、真实来源撤回证明和完整目标系统读回仍待 Desktop 接线验证；不作为 Runtime wire capability | `provisional` |
| NotificationService | PR #27、#81：持久批次、ack、DST、摘要与毫秒窗口测试 | 现有 Runtime/桌面私有通知消费不等于 Core wire 事件或查询已公布；真实来源、设备渠道与恢复闭环仍逐项验收 | `provisional` |

这些接口可以继续迭代，但消费者必须固定精确包版本或提交，并准备迁移；不能称为“冻结接口”。

## 5. 尚未交付或未验收的接口与能力

本节旧条目的接线状态以本页较新的日期增量为准：例如 Windows 受控能力及工作区 patch/command 已有有限接线，仍须逐场景验证，Artifact 公共端口仍未提供。

下表登记具体缺口，不将整个 MOD 统一判为 unavailable。尚无实现或未公布的 operation 仍 unavailable；已有实现但对应真实验收未完成者保持 provisional／未验证。有限案例不新增 wire 能力或冻结承诺。

| 分组 | 具体范围／缺口 | 缺口 / 解锁条件 | 负责人 |
| --- | --- | --- | --- |
| 模型 | 盘古原生 function calling | Pangu Provider 明确声明 `toolCalling=false`；需真实部署能力探测和闭环验收 | MOD-04A `goo122` |
| 模型 | 盘古文字 JSON 工具提案的真实闭环 | 手动脚本默认 SKIPPED；需真实盘古→提案→审批→工具→读回→回答证据 | MOD-04A/04B |
| 模型 | 流式、视觉、稳定结构化输出 | 当前 Pangu Provider 均声明不支持 | MOD-04A `goo122` |
| Agent | 全域多 Agent 与完整独立 Trace | 固定版本有限真实主子委派已有证据；完整角色路由、预算/质量/恢复与平台独立 Trace 仍分别验收 | MOD-29～32 `zemeng` |
| 结果 | 结构化 `TaskResult` | 当前仅 `resultSummary` 字符串；需正文、模型、usage、verification、plan/evidence 分离 | MOD-02/03 `goo122` |
| 会话 | 显式创建、重命名、归档、删除、重试关联 | 当前只有 `task.submit` 携带 conversationId 和只读列表 | MOD-02/03 `goo122` |
| 调度 | 循环规则、唤醒计时器、睡眠恢复公共 API | Runtime 只有内部一次性调度，没有 wire operation | MOD-03 `goo122` |
| Evidence / 授权撤销 | 公开 list/get/content、提交与 revoke 端口 | 新增 provisional 宿主 `ScopedEvidenceReader` 元数据 list/get 与 `revokeHostAuthorization`，逐次要求宿主鉴权、核对持久审批并读回 grant 删除；Runtime 仍无主体 ACL、wire operation、内容读取或提交端口，生产宿主鉴权来源未接入 | MOD-03/05 `goo122` |
| Artifact | 创建、读取、过期、释放、分片和背压 | 仅有 attachment/artifact 引用原则，没有服务和 Fake | MOD-01/02/05 `goo122` |
| 设置 | 生产 `settings.get` / `settings.update` | Schema 和 Fake 存在；生产 Runtime 不公布也不处理 | MOD-02/03 `goo122` |
| 连接器 | 生产 `connector.connect` / `connector.disconnect` wire 路由 | Schema 与 ConnectorHost 存在，但 Runtime 未公布/分派，账号语义不一致 | MOD-05 `goo122` |
| 凭据 | SecretStore save/replace/delete/status 与迁移 | ConnectorHost 公共消费面仅 read；Desktop 有具体配置的本机安全存储适配，不等于统一 SecretStore 公共管理面已交付 | MOD-05 `goo122`、MOD-16 `zemeng` |
| 通知 | 公开 Runtime wire 查询/事件、真实渠道 ack 与设备恢复 | NotificationService、Runtime host、Desktop 通知及策略消费已有 provisional 接线；公开 wire 查询/事件未公布，真实来源、渠道 ack 与设备恢复仍逐项验收 | MOD-23 `Potatos498`、MOD-13 `zemeng` |
| 语音 | 公开 `voice.start` / `voice.stop` wire 与实体设备闭环 | main 已有 SIS/Live、共享 PCM、Wake 与 Desktop 私有宿主消费；公开 voice.start/voice.stop wire 仍未公布。固定版本公开合成 PCM 实时语音、直连 SIS ASR/TTS 的有限证据见 V5；实体麦克风、扬声器、唤醒/回声及设备恢复仍需验收 | MOD-14/15 `zemeng` |
| 知识 | 完整 LLM Wiki、跨库派生副本与真实云知识消费 | KnowledgePort、只读 Vault/Obsidian、Wiki 来源版本/重验/受控写回恢复、来源监视、备份协调、临时全文索引、插件及受信配对已随 [#320](https://github.com/zemeng5208/PersonalAgent/pull/320) 组合进入 main；接口仍 provisional。真人原生流程、跨库派生副本、真实云知识与完整 LLM Wiki 仍逐项验收，整篇笔记备份 pending 边界保留 | MOD-08/09 `goo122` |
| 记忆 | `MemoryQueryPort` / `FactChangeFeed` 提供者、确认消费、修正/删除 | 公开端口、SQLite 恢复、确认投影及受信宿主消费已有局部实现；不等于公开 Runtime wire capability。实际来源、撤回、跨库删除及真实云消费需各自验收 | MOD-09 `goo122` |
| MCP | 任意服务自动注册、OAuth、写工具及真实平台/真人完整验收 | main 已有固定官方只读 stdio、固定远程绑定、safeStorage、独立管理/生产注册和 Runtime 审批读回；#369 长驻 run 身份上限 64、重连不重置已进入 main。[独立 TLS 验收](../modules/MOD-06-TLS-20261016.md) 以原 SDK 默认 fetch、进程专属 CA、实际 loopback HTTPS/SQLite 通过 5/5；[#374 Desktop/TLS 组合](../modules/MOD-06-PRODUCT-TLS-20261016.md) 已进入 main，用实际 Electron 管理窗口/安全存储、默认 fetch 和 loopback HTTPS 验证审批前零工具调用、批准后一次调用、断连、拒绝、两次正常重启读回、旧审批拒绝及撤销；不受信 CA、主机名不符、目录摘要不符和 307 重定向均零工具调用。服务/凭据及确认响应仍为合成，第三方服务身份、OAuth/云出口、真人确认、任意写工具和完整恢复未验收；接口仍 provisional，不增加 Core wire capability | MOD-06 `goo122` |
| Skills | 任意脚本引擎及真实云端使用 | main 已有 packages/skills 固定参考摘要；本机 SKILL.md 安装、资源本地预览、启停/使用/卸载已随 [#320](https://github.com/zemeng5208/PersonalAgent/pull/320) 组合进入 main；[#318](https://github.com/zemeng5208/PersonalAgent/pull/318) 的原始交付和关闭记录保留为历史。真人原生完整安装流程、任意脚本与真实云验收仍未提供；接口不冻结 | MOD-07 `goo122` |
| 决策 | 目标/事实/决策图谱的生产集成 | 已有版本图、SQLite/Fake 原子 `appendBatch` 和受限事实投影消费；真实事实来源与完整生产消费仍须验收 | MOD-27 `zemeng`，存储 `goo122` |
| 认知 | 事件驱动的完整计划修复 | 已有离线影响分析、显式修复预览/提交及受限事实变化投影；通用目标依赖重规划暂停，真实来源和 Evidence 闭环分别验收 | MOD-28 `zemeng` |
| AgentArts | 平台原生知识、MCP/Skill 及未验真实业务 | main 已有 provisional CloudAgentPort、Workflow 输入及 HTTPS/WSS 工具提案循环；固定版本文件读取/审批续答和有限主子模型委派已取得独立证据。平台原生知识、MCP/Skill、全域多 Agent 质量和其余业务场景仍未由这些证据验收 | MOD-29～31 `zemeng` |
| AgentArts | 完整平台 Trace、评估、成本、回滚和比赛端到端证据 | 已有 SWR/部署/精确版本目录、有限平台关联日志、公开文件读取及特定 F15 主图/隔离图的本地 Policy/ToolGateway/Evidence 闭环；只证明对应版本与公开场景，不代表完整 Trace/成本/平台评估、回滚、全部 28 图或比赛验收完成；禁止静默 Local 回退 | MOD-32 `zemeng` |
| Windows | Named Pipe、DesktopActionPort、资源锁、用户接管 | 内部帧及受限 Host/Client 有 provisional 接线；统一 DesktopActionPort、全部真实应用与用户接管验收仍未完成，见本页 2026-10-24 原生电脑增量 | MOD-16 `zemeng` |
| 编程 | 正文读取、patch、command、artifact 端口 | 受限读取、patch 和固定命令已有条件接线，保持 provisional；验证回执的本地 `artifactDigest` 不是公共 Artifact 服务或 Evidence。`workspace.patch_scope_check` 只读校验，`behaviorReviewed` 固定为 false。包内 `assembleArtifactServiceTools` 可选包含 create/get/list/read/expire/release，默认不注册 ToolHost，公共 Runtime Artifact 端口仍未公布；真实用户工作区、Windows 独占补丁、完整隔离及恢复逐项验收 | MOD-18 `zemeng` |
| 分发 | 生产装配、安装、升级、卸载生命周期契约 | 无安装包与隔离安装证据 | MOD-19 `zemeng`、根装配 `goo122` |

生产 Runtime 对 Schema 已知但未公布的 operation 必须返回 `UNSUPPORTED_CAPABILITY`。管理界面可以展示规划项，但必须显示“不可用”，不能通过读取配置文件、私有数据库或启用 Fake 来伪装能力。

## 6. 已集成增量与下一冻结包

以下各小节保留对应阶段的增量和当时限制；旧工作包中的“尚未接线/验收”按其日期理解，后续能力和验证范围以本页较新日期增量及当前源码为准，不由历史快照覆盖。

### 6.1 Competition 执行面（provisional）

PR #36、#49、#72、#80 与 #317 的相关实现已进入 main：文字 Coordination/CloudAgent、Workflow 输入、总载荷边界与 Runtime 审批工具循环已有源码/测试。2026-10-12 独立固定版本镜像源码 `194799c6979ed47d20dfd2d3ea17bbfd16f63fd6` 的真实 Huawei 主 WSS 一次文件读取、一次性审批续答、Evidence 及 deployment/version 读回已有记录；该源码不是当前 main 的祖先，回执不构成 main HEAD 实测，也不等于全部 11 个绑定逐项调用、平台 trace/评估、原生知识/MCP/Skill、真实写入或实体设备均已验收。

### 6.2 世界状态与认知面（provisional）

main 已包含版本化 CoordinationStore、SQLite/Fake `AtomicCoordinationStorePort.appendBatch`、事务 revision 校验与 rollback，以及通过该原子端口执行的显式修复预览/提交；PR #89～#91 已合并 provisional Memory 端口/Fake、SQLite 查询与 delivery checkpoint、Goal 侧未生效暂存及确认后原子激活投影。生产自动消费、真实事实来源、删除和 AgentArts/Evidence 闭环仍未交付。

堆叠 PR #203 的 MOD-09G 增加受信宿主的删除发起、预检和恢复路径；`MemoryQueryErrorCode`
增补 `STORAGE_UNAVAILABLE` 表示 WAL 截断未完成。无 wire operation/capability，
Goal 稀疏 revision 仍需公开语义说明与消费契约验证，Memory/Goal/Runtime 均不因此冻结。

MOD-09H 继续在可信 `SqliteMemoryHost` 增加 `reviseUserFact` 与迁移 4：用户确认的更正或
撤回通过精确头版本和操作 ID 在同一事务写入事实、feed 事件及无正文回执；重试幂等，
来源拥有权冲突及待删除事实拒绝。它未注册 Desktop/wire capability，也不承担用户认证与
授权校验；真实私人来源和用户侧验收仍 `unavailable`。

MOD-09I 新增 `@personal-agent/learning` 的受信 SQLite 宿主：描述性候选版本、注入式验证、
验证通过后启用、旧已验证版本回退及工作流历史删除。该 API 为 `provisional`，
验证器和授权入口尚无生产装配；不暴露执行工具或 wire capability，也不等同 AgentArts Workflow。

MOD-09J 在受信宿主增加单条私人 Vault 引文的确认写入桥接，以及 Memory 迁移 5 的首次事实
创建回执。拒绝确认不写入；确认后只写 `private`、`user_confirmed` 事实，更正仍走精确头版本。
接口保持 `provisional`：正式 Competition 装配已有逐条原生确认、精确事实版本、逐任务许可与
最终发送检查；真实用户确认持久写入、生产身份及真实私人数据出机仍未完成验收。
真实 Vault 的只读检索不等于已确认持久写入。

MOD-09K 为 Desktop Competition 管理后台增加本机会话 Vault 选择和只读搜索；
原生确认及独立私人 Memory SQLite 写入由实际副本清单和删除准备状态控制；
清单未知、未接通副本或维护失败时拒绝写入。此本机管理入口为 `provisional`，并非 Runtime
wire capability；私人事实不进入当前仅公开敏感级别的 Goal 投影。AgentArts 消费另需精确任务、
事实版本和原生出机许可，保存本身不授予发送权限。真实 Vault 已验证只读检索、引文读回与
版本匹配；真实用户确认持久写入、原生完整生命周期及真实云消费仍未验收。

MOD-09L 为独立 Desktop 私人库增加分页列出已保存当前事实和原生逐条确认删除。
受信宿主按当前 revision 清除全部历史与受影响快照，WAL 截断后读回；合成数据验证旧
版本、旧快照不可读且无关事实保留。该入口不接入 Runtime 公共事实或 Vault 原文件删除；
私人写入仍受实际副本及删除准备门禁限制；关联 Runtime 副本通过原绑定、精确清除收据及
pending 重启恢复接线。#284 的同步门禁修复及实际 Runtime/Memory SQLite 父/子副本删除、无关事实
保留与恢复不重复发送的合成回归已通过 #285 非作者评审进入 main；真人全链路仍未验收。
私人 Memory 源库尚无生产 backup/restore 调用路径；外部独立副本与已发送正文不在本机清除保证内。

后续本地验收包 `memory-learning-mcp.test.mjs` 使用实际官方 filesystem stdio、Client 与 SQLite
Runtime 审批验证固定 Skill 学习、版本回滚、重启及流程删除；原生启用/删除回调为显式 Fake。
内部学习错误通过现有任务快照 Schema 校验后记录；契约未登记的码映射为 `EXTERNAL_FAILURE`，
不扩展公共错误码、权限或接口冻结范围，真实私人来源及云端验收仍未完成。

MOD-09M 在 Memory 受信 SQLite 宿主增加已提交删除回执的重启维护：若目标行仍存则拒绝，
否则重试 WAL 截断。Desktop 私人控制器在首次读取及提交后失败的后续操作前执行该检查。
合成旧读者测试验证恢复前拒绝、释放后完成且无关事实保留；不处理应用管理备份或
Runtime 公共事实的 `pending` 跨库对账。

### MOD-20B-CALENDAR-P5-PROJECTION-01 登记契约（2026-09-30）

P1 日历连接器与 P5 认知之间的投影消费契约固定为
[P1-CALENDAR-P5-PROJECTION.md](P1-CALENDAR-P5-PROJECTION.md)：P1 只提供版本化条目
（`dedupeKey` 携带 `sequence` 即 sourceRevision）与单条读回；**取消必须走单条
`getEventItem`**（列表路径过滤 cancelled）；`MeetingRescheduleEvent` 的生成是 P5 的投影职责。
含对 Issue #212 答复的更正：CalDAV 记录的 `timeZone` 是事件原始 TZID（订阅源才是恒 UTC）。
该契约为 `provisional`，升格冻结需 P1/P5 双侧消费契约验证、兼容说明、自审及 CI 证据。

### MOD-22B-MAIL-P5-PAGINATION-01 登记契约（2026-09-30）

P1 邮件连接器与 P5 邮件分类之间的分页与身份映射契约固定为
[P1-MAIL-P5-PAGINATION.md](P1-MAIL-P5-PAGINATION.md)：P5 分类输入
`{source, messageId, sourceRevision, text}` 分别映射 `accountRef`、`externalId`（`folder:uid`，
与 RFC `Message-ID`、裸 IMAP UID 三种身份不混用）、`String(uidValidity)`（epoch 修订）与
`contentRef` 信头投影（不含私人正文，4000 字符上限）。游标 `"{uidValidity}:{lastUid}"` 双向映射；
epoch 轮换抛 `CURSOR_EXPIRED` 且消费侧必须从头重建，不复用旧断点；`send` 为外部副作用
（unknown 先核对、同幂等键不盲重发）。2026-09-30 新授权码下 IMAP 只读读回复跑 23 项、22 过、1 跳过（SMTP 发送门控未开启）；
SMTP 尚未用新凭据复验，`verification` 仍为 `conditional`。该契约为 `provisional`，升格冻结需 P1/P5 双侧消费契约验证、兼容说明、自审及 CI 证据。

### 6.3 桌面、语音、工具与通知增量（provisional）

PR #54、#77、#81 已进入 main，分别补充取消受理、过期审批展示和通知时间精度；PR #83 已集成受限 `workspace.list` 与 `workspace.read_text`。旧 #63、#65 已关闭且未直接进入 main；语音/唤醒、转写消费和合成语音记录仍只存在于 #61 及其堆叠分支。

### 6.4 下一冻结候选

PR #84 已将这条离线 Competition 消费链合入 main：Runtime → Fake AgentArts → `workspace.read_text` proposal → waiting_approval → allow_once → ToolGateway → continuation → 最终回答/Evidence。该链仍保持 provisional/mock；只有真实 AgentArts 部署/API/trace 与目标系统读回完成，才重新评估相关外部语义。

| 待交付接口 | 语义提出方 | 公共类型/宿主提供方 | 下一验收 |
| --- | --- | --- | --- |
| Competition 工具消费链 | `zemeng` | `goo122` 维护 Runtime/Policy/Tool 边界 | PR #84 与 #86 已进入 main；离线 Fake 链保持 provisional，真实 AgentArts 验收按当前安排暂缓 |
| `EvidencePort` / `ArtifactPort` | 双方共同给出用例 | `goo122` | 越权、过期、超限、乱序、取消、敏感内容不入日志 |
| 真实 AgentArts adapter 验收 | `zemeng` | `zemeng`，`goo122` 复核本地终态边界 | deployment/version/trace、成功 API、失败读回、无静默 Local 回退 |
| 事实流投影与确认 | `zemeng` 提供消费语义 | `goo122` | 精确 FactRef 映射、事务 Inbox、待重检记录、崩溃重放和提交后 provider 确认 |
| `ModelPort` 最小稳定面 | 可选 Local Agent 提供消费场景 | `goo122` | 可选后续；不阻塞 Competition Profile |

## 7. 兼容与变更规则

### MOD-09B-MEMORY-PORTS-01 开发登记（2026-09-22）

`@personal-agent/memory` 公开 provisional `MemoryQueryPort`：`listCurrent`、`listHistory`、
`getVersion`，并由 `/testing` 提供显式 `FakeMemoryHost`。可信宿主预绑定 namespace 和允许的
sensitivity 集合；消费者无 namespace 选择、写入或出机许可入口。固定水位与不透明分页 token
仅存在于 Fake 内存，精确版本隐藏/不存在统一拒绝，返回副本隔离；详见
[工作包记录](../modules/MOD-09B-MEMORY-PORTS-01.md)。
同一包还公开 provisional `FactChangeFeedPort`、批次边界解析与 host-bound Fake 确认语义。
这些类型和离线 Fake 本身不代表生产事实库可用。PR #90 后，独立 SQLite 提供者、
持久确认和重启恢复已进入 main；Runtime 注入、Goal/认知投影、真实来源、删除及私人数据
验收仍未交付，运行能力继续 unavailable。无新增 wire Schema 或 capability；完整消费验收前不得冻结。

### MOD-09C-MEMORY-SQLITE-01 开发登记（2026-09-22）

PR #90 已由非作者批准并合并为 `f56059a`。`@personal-agent/memory/sqlite` 增加专用 SQLite 适配器：事实版本与变化事件
同事务追加，query snapshot/cursor、未确认批次、checkpoint 和幂等回执可跨重启恢复。
它复用 `@personal-agent/storage` 的有序迁移与 WAL，数据库文件不得与其他独立迁移序列共用。

本片仍不公布 Runtime capability，也不把端口升级为 frozen。delivery checkpoint 的持久 CAS
不等于 MOD-27/28 的 graph/impact 投影与确认同事务；真实 ingest、物理删除、保留/备份策略、
自动认知投影和私人数据验收继续 unavailable。详见
[MOD-09C 工作包](../modules/MOD-09C-MEMORY-SQLITE-01.md)。

### MOD-09D-MEMORY-GOAL-PROJECTION-01 开发登记（2026-09-22）

PR #91 已经非作者评审、Foundation CI 通过并合并；采用未生效暂存 → Memory provider
确认 → 本地原子激活：事实节点、精确 FactRef → NodeRef 映射、event/batch 去重、待重检
记录和本地回执同事务提交。确认拒绝不暴露旧 scope 事实；确认后、激活前中断从暂存恢复。
它不宣称跨数据库原子。修复后的 Runtime 68/68、架构门禁 3/3 与根 `npm run check`
已通过；本记录只覆盖离线与合成数据。
该入口仍为 provisional，未注册生产 composition、自动调度或 capability；详见
[MOD-09D 工作包](../modules/MOD-09D-MEMORY-GOAL-PROJECTION-01.md)。

1. `frozen` 项删除字段、改变字段含义、收窄原有合法输入或新增消费者无法处理的必需状态，必须升级不兼容版本。
2. 新增可选字段和新 operation 可以在 wire 1.x 中交付，但必须先通过 handshake/capability 公布；旧消费者可以忽略。
3. `provisional` 项仍需记录精确提交、迁移说明和消费影响，不能无提示破坏。
4. `unavailable` 项不得占用生产 capability；实现完成后按冻结检查表重新评估，不能直接从文档规划跳到 `frozen`。
5. Fake 只证明接口和状态分支。真实盘古、AgentArts、账号、Windows 或外部写入能力必须保留独立的 `conditional`/`verified` 证据。

## 8. 当前结论

### MOD-16-SYSTEM-OBSERVATION-01 开发登记（2026-09-17）

`@personal-agent/windows-client` 本机聚合状态只读工具正在独立工作包中实现，消费基线
`72cc76b` 的 `RegisteredTool`/`ToolContext`，不新增 wire operation，也不自动公布生产 capability。
范围仅 CPU、内存和 uptime 等必要聚合观测；不依赖独立 TraceGuard 项目，不读取身份、
进程命令行、文件或网络内容。PA-018 治理/恢复按用户修订排除。
提供者、Fake 与实际本机读取验收按 [模块记录](../modules/MOD-16-SYSTEM-OBSERVATION-01.md) 分别登记；
Competition 工具提案/Runtime Application/Desktop 装配仍未由此项交付，运行能力保持 unavailable。
本包接口保持 provisional，须按更新后的冻结证据门槛验收；不以另一位协作者签字作为前置。

截至 2026-09-27，**冻结范围仍只有 Core Runtime Profile 1 的消息、任务、会话与审批只读查询子集；不冻结整套协议、外部模型工具调用或 AgentArts 编排。** main 中已有 Competition 的离线 Coordination/审批工具循环、版本图、原子存储、显式修复预览/提交、受限工作区读取、公开演示知识检索，以及 provisional 的 SQLite 事实查询/变化流、可恢复投影和受信 Fact host 工厂；编码工具的补丁候选与独占 apply 也已合入 package，但尚未生产注册。生产事实自动消费、Runtime Memory capability、真实工作区写入与语音消费仍未完成验收。

在上述 2026-09-27 历史快照中，真实 AgentArts deployment/API/trace、目标系统工具读回、完整 Evidence、真实语音设备和外部事实提供者仍 `unavailable`。Fake、合成评估、HTTP 200、配置成功或平台截图都不能提升这些状态；正式比赛路径不得静默回退 Local。该历史状态不覆盖本页后续登记的固定版本有限真实云调用、工具闭环与语音端口证据；未验的完整 Trace、实体设备和全业务范围仍按各自缺口登记。
## 2026-10-31 F11 原提醒条件更新（provisional）

公开 `TodoUpdateInput` 与 `todo.update` 描述符增加可选 `expectedRevision` 正整数；现有同步服务在修改前核对，冲突返回 `REVISION_CONFLICT`，不清除当前原/新提醒。省略参数的旧请求保持原行为，无 Core wire 或数据库迁移；Schema/类型源位于 productivity workspace，使用原 TypeScript build 生成声明。F11 只按原 revision 清除，并要求完整原条目/trigger/pending schedule、精确清除后 revision+1、原 Policy 子任务结果和原 schedule cancelled 的读回。详见 [F11 原提醒保护](../competition/evidence/F11_REMINDER_REVISION_20261031.md)。此处不表示 F11 条件补问、整图或真实日历服务已完成验收。

## 2026-10-31 F06 未来提醒原调度读回（provisional）

`workflow.business.f06` 的本机配置版本 `business-20261031-f06-v2` 使用原 `todo.create` 子任务和 Scheduler，输入仍为 `todoTitle`、显式 `remindUtc` 与可选 `due`。完成结果为 `{todoId, reminderState: "scheduled" | "delivered", delivered: boolean}`：未来原条目与 pending schedule 的精确读回返回 `scheduled/false`；只有原持久设备投递证据返回 `delivered/true`。两者不可互换。

公开 `createRuntimeF06ReminderGuard` 适配 `workflow.guard.f06_n05`，仅受信原图条件读取决定跳过/执行；模型候选不能直接选择该分支。N03 checkpoint 兼容增加完整 reminderTrigger；旧配置/模板不自动迁移，摘要或版本变化拒绝原图恢复，不换 ID 重发。无 wire 或数据库迁移，原调度仍可独立恢复未来提醒。实际 Engine/Runtime/SQLite/审批/Todo/Scheduler 本地验证与显式候选/设备 Fixture 分列于 [F06 增量记录](../competition/evidence/F06_FUTURE_REMINDER_20261031.md)，不据此声称云部署或实际 Windows 通知验收完成。

## 2026-11-01 F11 原天气来源消费（provisional）

公开 `createRuntimeF11WeatherSourceHost` 将既有 N01 装配为受信入口，保持 185 节点；N03 保留 N02 并直接依赖 N01。旧完整显式计划请求兼容，新增可选 `weather:{eventId,query}`，query 显式 location/date/units；独立原 `weather.forecast` 子任务与出口投影供 N03 消费，raw 记录仅在本机验证 cache 时效、原事件覆盖与写前版本，不进入图/模型。固定天气动作允许消费原非等值公开投影，其他业务动作仍保留原等值出口约束。F11 配置版本为 `business-20261101-f11-v2`，旧摘要不可复用，无 wire 或迁移。北京公开地点的真实 OpenMeteo 只读探针通过，但日历/模型/云整图及警报、交通、补问分支仍独立未验，见 [F11 天气来源记录](../competition/evidence/F11_WEATHER_SOURCE_20261101.md)。

## 2026-11-01 F08 原知识出口投影（provisional）

公开 `createRuntimeF08KnowledgeSourceHost` 将原 N09 接为受信来源 host，内部仍用独立 `knowledge.search` child/Policy。仅固定 `f08.knowledge.source/send-check/receipt-check` 消费原 prepare/project/final accepts，完整 raw 留本机，N09 仅返回原公开投影；私有/撤销仍拒绝，未扩大原知识出口。F08 配置为 `business-20261101-f08-v2`，原明确公开的 sourceId/configRevision/query enum 才可公布，目录仍为 185 节点。原邮件写入和 source 版本边界保留，无 wire 或迁移；实际知识出口与 Fixture 来源分层记录见 [F08 知识投影](../competition/evidence/F08_KNOWLEDGE_PROJECTION_20261101.md)。

## 2026-10-31 F12 原通知 configured worker（provisional）

2026-11-01 增量：`createF12ExplicitReturnSource` 在 Main 原显式归来 control 成功后记录原 task/session/sourceTask/command/controlRevision checkpoint 标记，F12 复核原已 ack 控制与当前 revision；模型 return、focus/resume、裸摘要调用均不构成该来源。注入同 provider 才公布 on_return + 条件必填 returnSource，配置 `business-20261101-f12-v3`；仅原 N05 Policy 读取有效未读 return digest，不发送、ack 或预占额度，无 wire/迁移。当前主装配与真实 UI 验收由根集成继续，来源与两种实际本地 Engine/Fixture 边界见 [显式归来记录](../competition/evidence/F12_EXPLICIT_RETURN_20261101.md)。

`workflow.business.f12` 绑定原有效未读 feed、层级/legacy 策略与原子轮次，只接 `event` / `on_demand`；公开 `createRuntimeF12ConfiguredReadHosts` 提供原策略、条件与有效摘要读取。N05 capability 与当前设计对齐为 `notification.current_feed_digest`、副作用 read；原投递工厂兼容增加确证 suppressed 的 false 结果及可选结果复核。2026-11-01 保留 `{itemId,trigger}`，增加互斥 `{itemIds,trigger}`；原 N02/N04/N05 同步支持精确多项选择，原 ready batches 完整并集须等于已批准 ID 集，原 CAS 一个轮次投递一条本机摘要，逐项核对来源/已读/撤回/期限。配置版本为 `business-20261101-f12-v2`，无 wire、迁移或新调度，旧配置摘要拒绝恢复。真实用户归来来源、voice 与实际 F12 设备/云整图验收仍缺；本机实际组件和 Fixture 边界见 [F12 接线记录](../competition/evidence/F12_CONFIGURED_NOTIFICATION_20261031.md) 与 [显式多项批次](../competition/evidence/F12_EXPLICIT_BATCH_20261101.md)。

## 2026-10-31 F08 原邮件显式方案（provisional）

`workflow.business.f08` 绑定原完整 inbox、UID epoch/Message-ID、显式回复与知识 source revision，archive/send 独立 child Policy，reconcile 只读原发送。新公开 `createRuntimeF08PreparedPlanHosts` 的 N10 返回 planReady/requiresDecision，不能充当未来 send 的授权；N06/N07 条件、N10 capability 与本机 guards 同步澄清。原 N12 兼容增加 messageId+idempotencyKey 成对身份，旧 sendOperationId 仍接受，混用/替换拒绝；模板/configuration 摘要变化拒绝旧图恢复，无 wire 或迁移。缺 F02 决定来源、F03 修订方、真实邮箱/知识源/云验收仍 unavailable 或未验证，见 [F08 实际组件与 Fixture 证据](../competition/evidence/F08_CONFIGURED_MAIL_20261031.md)。

## 2026-10-22 对话输入预算扩容（provisional）

按用户选择将 Competition 任务与历史合并输入扩大为 128,000 UTF-16 单元；contracts 公布统一字符预算及 1,100,000 字节初始查询预算，Runtime、Coordination、自有 AgentArts 输入和 Desktop 预检同步消费。不新增 wire 字段或数据库迁移；输出/工具结果/业务投影/帧预算、权限及已配置的模型 token 计量不变。旧检查点预算漂移继续拒绝恢复。远端旧镜像、原生模型窗口和真实长上下文验收不因本机修改自动通过。见 [ADR-0037](../adr/0037-conversation-context-128k.md)。

同日另经用户授权，将当前绑定运行时发布为 `arm64-context-128k-1022` 并更新本机固定 WSS。真实公开合成历史验收 3/3 主任务完成，实际最大编译输入 125739/128000 字符，首中尾取回、更正及重启恢复通过；20～24 条历史全部纳入。桌面汇总的宿主 `userRequest` 同步扩大，子任务输出投影仍单独限 64 KiB。精确 128000 字符边界为本地/禁网容器证据，不将此次有限真实验收扩大为原生模型 128k token 窗口或全接口冻结；详见[完整记录](../competition/CONTEXT_LIMIT_128K_20261022.md)。

## 2026-10-23 工具说明、能力状态与安全诊断（provisional）

Competition 既有工具目录兼容保留有界参数级 `description`（每项最多160个 Unicode 字符，过滤控制字符）；根元数据与隐藏工具仍不公开。目录继续遵守 `MAX_AVAILABLE_TOOLS=64` 与24KiB限制，说明使目录超限时仅去除说明，字段、required、enum及范围不删减，结构仍超限则拒绝。保存的目录选择在发送与提案时继续对照当前结构及完整本地 Schema 复核，说明不成为授权。

Runtime 在原 `goal` / `readRequestContext` 文本内临时附加有界 `capabilityStatus`，不是新增 wire 顶层字段。数据来自当前任务作用域的既有公开目录、当轮 readiness 与当前任务白名单错误码；明确区分注册、就绪、未确认就绪、尚未检查和目录读取失败，不从缺项猜配置或权限原因。注册、配置或就绪都不代替原 Policy 批准与实际执行，隐藏工具不披露；typed teacher 输入保持原格式。状态正文不进入稳定上下文 checkpoint，可选诊断预算不足时让位原任务与历史；原字符、结构、工具数与模型 token 预算及权限检查不变。Desktop 邮件卡仅恢复历史分类数量的非实时展示，不恢复读取 grant，不以历史未读数冒充当前状态。

`@personal-agent/coordination` 兼容导出 `formatAgentArtsFailureDetail`，可选输出从可信错误类型及白名单字段生成的安全原因；HTTP/WSS 诊断不透传任意外部 reason、响应正文或凭据。原 `ProtocolError.code`、未发送/终态/结果未知分类及 unknown 不盲重放语义不变，不新增公开错误码或恢复执行入口。

本轮无 Core wire/Schema 版本或数据库迁移，不提升冻结等级。ARM64 本地容器协议验证与本机夹具/consumer验证分别记录，不等于真实 AgentArts 云部署或 Windows 实体验收；本轮未执行后两项，历史云验收仍只覆盖其原版本范围。逐项命令、结果与未验证边界见[本轮总矩阵](../competition/evidence/IMAGE_RELIABILITY_MATRIX_20261023.md)，不据源码或本地通过宣称镜像已发布、部署已完成或全功能可用。

## 2026-11-01 F12 原 Live 语音通知关联（provisional）

Realtime `speakText` 兼容新增可选 renditionId；原 audio、assistant final transcript、turn_complete 带原 response/rendition 关联。Desktop 原 F12_N04 独立 Policy 执行消费原 NotificationService round 与固定提示，通过已有 Live 会话保存分级回执到原 Runtime checkpoint。Renderer 完成排空仍为 `playbackVerified:false`，voice attempt 保持 unknown，不重播、不标记 feed 已读、不报告硬件已送达。原普通聊天、Question 和 banner 兼容；F12 工厂配置版本为 `business-20261101-f12-v4`，旧配置摘要不可恢复为新图，无新节点、wire 或数据库迁移。Main 惰性注入原 getVoiceHost；实际百炼和物理播放、云整图尚未验证，详见 [F12 语音关联边界与证据](../competition/evidence/F12_VOICE_RENDITION_20261101.md)。

## 2026-11-01 F11 原任务地点补问（provisional）

Desktop `createF11LocationQuestionHost` 在原 N01 TaskRuntime 生命周期中等同一对话的明确文字地点；`readQuestion` 按原 root/graph/host 关系发现，Main 的 `submitReply` 绑定原用户任务上下文、消息 commandId、原参数摘要/期限/revision，以原 checkpoint 原子单次保存。答复不是批准，原天气及写入 child 仍独立 Policy，取消/撤销/过期/来源擦除/替换拒绝，unknown 不重提。F11 配置为 `business-20261101-f11-v3`，完整显式输入兼容，无新节点、wire 或迁移。Main 文字入口与真实语音/云验收尚需分别完成；缺其他决定仍不可用。见 [方案、接口及证据](../competition/evidence/F11_LOCATION_CLARIFICATION_20261101.md)。

## 2026-11-01 F11 原方案明确采用或拒绝（provisional）

新增 Desktop `createF11DecisionQuestionHost` / 注入 `f11DecisionQuestion`，复用原问题检查点和单次文字事件绑定；地点 API 兼容。Runtime `createRuntimeF11DecisionQuestionHost` 在原 N04 等同一对话对完整原方案的 `accept/decline`，图只收到 `{decision}`。采用仍由 N05 分别请求原日历/提醒 Policy；拒绝跳过写入，completion 新增明确 `decision:'declined'` 分支。原答案在子工具执行前重新核对，卡待批时撤销/擦除阻止后续写入，已发生的效果保留。F11 配置为 `business-20261101-f11-v4`，无新节点、wire、数据库迁移或授权层。真实 UI/语音/云及日历整图未由本地 Fixture 证明；见 [接口与行为证据](../competition/evidence/F11_PLAN_DECISION_20261101.md)。

## 2026-11-01 F08 原草稿明确采用或拒绝（provisional）

Desktop `createF08DecisionQuestionHost` / 注入 `f08DecisionQuestion` 消费原 N06 问题生命周期，固定 `mail.decision`、完整原 draft/references 和 `accept/decline`；共用检查只覆盖原任务绑定与单次回答，F11 导出兼容。Runtime 新公开 `createRuntimeF08DecisionQuestionHost`；原 N10 校验端口兼容 boolean 并可返回 `{requiresDecision:boolean}`。采用另经独立 mail.send Policy，拒绝完成明确未发送分支且保留已确认归档；执行前重核原来源，unknown 不重放。配置 `business-20261101-f08-v3`，节点数不变，无新 wire/迁移。文字 Fixture 不代表 F02 真实语音、实际邮箱/AgentArts 或 F03 重规划验收，见 [接口及行为证据](../competition/evidence/F08_EXPLICIT_DECISION_20261101.md)。
