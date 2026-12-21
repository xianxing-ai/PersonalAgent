# Context Domain · V2-01

`@personal-agent/context` 为 `huawei_ict_agentarts` 提供与存储和网络无关的上下文规划。
包内划分固定输入、输出预留、安全余量和可选内容预算。调用方用真实的完整请求形状
提供同步计量，计量必须包含请求中的固定消息、工具定义和上下文包装。
只有与模型绑定的完整请求计量才使用 token 预算。只能测量 goal 时，调用方需要
提供完整请求的 UTF-8 字节数和该模型显式配置的保守字节上限。

当前请求、活跃任务和明确约束由受信调用方提供必选 ID。必选项缺失、冲突或超限时，
规划失败。其余候选按类别、相关性、重要性、时间及 ID 排序，并在完整请求预算内
逐项选择。具有同一来源冲突键且内容不同的候选交回调用方处理。来源有效性、版本
核验和出机授权由提供候选的宿主负责，还需在实际发送前复核。

候选正文统一作为不可信数据组装。默认范围只允许在本地主助手中使用私人候选，
受限候选始终排除。包级接口处于 provisional 阶段，现有 wire、已存任务和配置
没有迁移。此阶段产物可以单独回退，生产 Runtime 和 Desktop 继续使用现有入口。

## 验证

```powershell
npm run build --workspace=@personal-agent/context
npm run typecheck --workspace=@personal-agent/context
npm run test --workspace=@personal-agent/context
npm run check:architecture
```

使用合成计量验证完整请求、预算不足、输出预留、模型不匹配、混合语言、必选项、
去重、冲突和隐私范围。真实 AgentArts 计量与生产接线属于后续验收。
