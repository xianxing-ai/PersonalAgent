# Conversation Memory · V2-02

`@personal-agent/conversation-memory` 为 `huawei_ict_agentarts` 提供派生会话摘要和检索片段存储。
原始消息仍由 Desktop 会话存储管理，任务状态仍由 TaskRuntime 管理。
受信宿主传入独立 SQLite 路径、用户命名空间和经过审查的加密端口。连接按现有
`@personal-agent/storage` 规则启用 WAL、外键、FULL 同步、busy timeout 和带校验和的
有序迁移。摘要、正文和原消息引用都经加密后写入，SQLite 中只另存查找所需的元数据和摘要。

读取与写入端口独立。来源的摘要和世代必须一并匹配，读取在解密后再次复核。
同一记录 ID 的重试只能保存相同内容。编辑、新世代或显式撤回使旧条目立即不可读，
之后可清理失效行并检查 WAL checkpoint 结果。回滚功能时可保留独立派生数据库，
原始会话与 Runtime 数据库无需迁移。

来源摘要应覆盖原始内容以及权威来源持久保存的编辑或权限版本。内容恢复原样时，宿主应使用
新原件版本生成绑定。被撤销的旧绑定仍然不可用。重新启动后，宿主需要重新读取原来源，
核对版本和摘要后才能使用存储的绑定。此包只维护派生库内的一致性。原数据不同库时，
宿主应先让旧绑定失效，再提交原始编辑或删除。宿主还需管理备份与用户删除回执。
数据库和 WAL 清理结果不等同于所有物理副本已经清除。

## 验证

```powershell
npm run build --workspace=@personal-agent/storage
npm run build --workspace=@personal-agent/context
npm run build --workspace=@personal-agent/conversation-memory
npm run test --workspace=@personal-agent/conversation-memory
```

测试通过合成历史和测试专用加密端口覆盖迁移、重启、并发失效、版本冲突、
篡改、删除及加解密异常。接口目前处于 provisional 阶段，Desktop 装配和真实云端验收由后续阶段交付。

## 本地检索

`ConversationEpisodeIndex.search` 可接收受信宿主提供的本地 embedding 端口及带模型版本的
片段向量。混合检索融合 BM25 和余弦相似度，仅为本地主助手计算查询向量。模型版本或维度
不同的向量不参与相似度计算。每条命中交付前复核原始来源。

每个索引最多同时等待一个向量调用，查询最多等 150 ms 且受原截止时间约束。端口报错、超出
向量等待限额或仍在处理旧查询时，使用关键词结果。用户取消或查询到期立即结束本次搜索。
Desktop 当前生产设置仍使用本地关键词查询。用量与质量的复验命令见
[检索基准](../../tests/context-memory-benchmark/README.md)。
