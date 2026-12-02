# Context Memory 检索基准

以下夹具均使用合成数据。执行 `npm run build` 后运行。

```powershell
node tests/context-memory-benchmark/benchmark.mjs
node tests/context-memory-benchmark/quality.mjs
node tests/context-memory-benchmark/persisted.mjs
$env:PA_CONTEXT_MEMORY_BENCHMARK = '1'
node apps/desktop/test/conversation-memory-smoke.cjs
Remove-Item Env:PA_CONTEXT_MEMORY_BENCHMARK
```

| 夹具 | 计量范围 |
| --- | --- |
| `benchmark.mjs` | 10,000 个内存片段与 200 题，保留旧基准作为词法回归。题目与语料共享关键词，Recall@5 和 Precision@5 用于核查退化。p95 计入排序和内存来源复核。 |
| `quality.mjs` | 20 个独立主题、每个主题 10 条固定的中英文问法。每题一条有效标注，另有与主题相近但已撤回的原记录。BM25 与混合路径使用同一批查询。合成向量由文本分词、通用同义词和哈希生成，不读取主题 ID 或标注。 |
| `persisted.mjs` | 真实临时 SQLite 库写入 10,000 条加密派生片段，200 次查询分别读取一个会话的最多 100 条。分开记录数据库与反序列化、AES-GCM 解密、建索引、检索排序、来源核对及组装耗时。原件用独立合成指纹核对。 |
| Desktop | 用既有导入入口准备 10,003 条原会话记录。计时始于设置页表单提交，经过主进程 IPC 和原件复核，结束于浏览器完成结果 DOM 更新。包含一次冷查询和 200 次预热查询，其中 40 次高频词搜索。 |

独立题集每条只有一个正确结果。固定分母的 Precision@5 上限为 20%，同时报告实际返回条目中的
准确率和首位命中。主题、旧版本和问法都固定保存，量测用于比较夹具表现。合成向量没有训练步骤。
真实本地模型的质量、实际模型开销和 100k 规模仍需后续验收。Desktop 的计时覆盖当前生产
关键词路径。分阶段的 SQLite 基准同时覆盖加密派生库，两组数据分别记录。

## 2026-11-30 本机结果

Windows x64，Intel Core i7-14650HX，Node.js 24.15.0。10,000 条内存词法夹具命中
1,000/1,000 个标注片段，p95 为 4.59 ms。

| 200 条独立问法 | 首位命中 | Recall@5 | Precision@5 | 返回条目准确率 |
| --- | ---: | ---: | ---: | ---: |
| BM25 | 82/200 | 47.0% | 9.4% | 33.2% |
| 合成混合检索 | 93/200 | 70.5% | 14.1% | 14.4% |

合成混合检索召回更多相关记录，也返回了更多无关记录。两种路径均没有返回被撤回或未获授权的记录。
真实本地模型的召回和准确率门槛仍待验证。

在 10,000 条派生片段中，每次读取一个会话的 100 条。SQLite 到结果序列化的 p50/p95/p99
分别为 5.22/7.81/10.03 ms。数据库及反序列化 p95 为 3.47 ms，解密 0.78 ms，
重建当前会话的内存索引 4.23 ms，检索和复核/组装各低于 0.1 ms。

Desktop 在包含 10,003 条记录的本地会话库中，首次查询为 455.3 ms。200 次预热查询到界面结果
更新的 p50/p95/p99 为 1.6/6.9/10.0 ms，达到本机 10k 预热门槛。首次查询只测了一次。
默认冒烟和万条数据冒烟均验证了归档结果、普通窗口拒绝直接检索及 HTML 转义。

## 2026-12-01 真实本地模型复验

安装 `embeddinggemma:300m` 后运行 `node tests/context-memory-benchmark/quality.mjs --ollama`。
测试将同一套合成中英文数据提交给固定回环地址的 Ollama。程序从本机模型列表取得模型摘要，
按模型卡的检索提示生成文档和查询向量。Desktop 管理界面的查询仍走关键词路径。
[模型版本](https://ollama.com/library/embeddinggemma%3A300m) · [检索提示](https://ai.google.dev/gemma/docs/embeddinggemma/model_card)

Ollama 0.34.0，模型摘要 `85462619ee721b466c5927d109d4cb765861907d5417b9109caebc4e614679f1`，
维度 768。200 条固定查询的首位命中为 183/200，Recall@5 为 99.0%，返回条目准确率为 19.8%，
混合检索 p95 为 75.12 ms。查询与隐私边界核对合计触发 201 次本地向量调用，全部在等待限额内完成。
这套题每题只标注一条正确记录。实际用户数据的准确率与 100k 规模尚未验收。
