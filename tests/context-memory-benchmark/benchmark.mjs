import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {ConversationEpisodeIndex} from '@personal-agent/conversation-memory';

const scenarioLabels = [
  ['discussion','多轮讨论','conversation decisions', ['开场目标','候选方案','排除原因','下一步','回顾结论']],
  ['task_progress','长期项目','project milestone', ['立项','架构评审','实现','验收','待交接']],
  ['decision','技术决策','implementation design', ['备选','选型','接口','取舍','复核']],
  ['discussion','用户偏好','reply preference', ['语言','格式','篇幅','引用','更新']],
  ['decision','明确禁止','explicit constraint', ['期限','适用范围','例外','确认人','原文']],
  ['correction','事实更正','corrected value', ['有效版本','更正原因','新状态','生效日','复核']],
  ['decision','冲突事实','conflicting source', ['观察甲','观察乙','源一','源二','未决证据']],
  ['task_progress','工具回执','tool receipt', ['步骤','原任务','结果状态','证据号','读回']],
  ['discussion','资料引用','document evidence', ['PDF 页码','JSON 字段','代码路径','日志序号','文档日期']],
  ['correction','撤回删除','withdrawal record', ['当前来源','撤回范围','新来源','原话定位','确认记录']]
];

const sha = value => createHash('sha256').update(value).digest('hex');
const sources = new Map();
let sourceChecks = 0;
const isCurrent = (source, episode) => {
  sourceChecks++;
  const expected = sources.get(source.conversationId);
  return expected?.generation === source.generation
    && expected.sourceDigest === source.sourceDigest
    && episode.evidence.length === 1
    && episode.evidence[0].sourceDigest === sha([episode.evidence[0].sourceId, episode.content].join('\n'));
};

const timestamp = Date.parse('2026-11-25T00:00:00Z');
const index = new ConversationEpisodeIndex({isCurrent, now: () => timestamp});
const questions = [];
let documents = 0;
function add(conversationId, id, kind, content, sensitivity = 'private') {
  const source = sources.get(conversationId) ?? {
    conversationId, generation: 1, sourceDigest: sha(conversationId + ':1')
  };
  sources.set(conversationId, source);
  index.upsert({source, episode: {
    id, kind, content, sensitivity, taskId: 'task-' + conversationId, createdAtMs: timestamp - 3600000,
    evidence: [{sourceType: 'conversation', sourceId: id, sourceDigest: sha([id, content].join('\n'))}]
  }});
  documents++;
}

for (const [scenario, [kind, chinese, english, labels]] of scenarioLabels.entries()) {
  for (let sample = 0; sample < 20; sample++) {
    const n = scenario * 20 + sample;
    const key = `pa${String(n).padStart(3,'0')}x`;
    const expected = new Set();
    for (const [detail, label] of labels.entries()) {
      const id = `${key}-${detail}`;
      add(`session-${n}-${detail}`, id, kind, `${key} ${chinese} ${english} ${label} 记录 ${detail}`);
      expected.add(id);
    }
    const stale = 'invalid-' + n;
    add(stale, stale, kind, `${key} ${key} ${key} ${chinese} ${english} superseded`);
    sources.delete(stale);
    questions.push({text: n % 2 ? `${key} ${chinese} 回查细节` : `${key} ${english} summary`, expected});
  }
}

for (let n = documents; n < 10_000; n++) {
  const [kind,chinese,english] = scenarioLabels[n % scenarioLabels.length];
  add('background-' + Math.floor(n / 20), 'background-' + n, kind, `其他会话 ${chinese} ${english} 资料 ${n}`);
}

const durations = [];
let recalls = 0, precisions = 0, matched = 0;
const scope = {audience:'primary',destination:'local',deadline:'2099-01-01T00:00:00Z',signal:new AbortController().signal};
for (const {text, expected} of questions) {
  const start = performance.now();
  const hits = await index.search({text, scope, limit:5});
  durations.push(performance.now() - start);
  assert.ok(hits.every(({source,episode}) => isCurrent(source,episode)));
  assert.ok(hits.every(({episode}) => !episode.id.startsWith('invalid-')));
  const relevant = hits.filter(({episode}) => expected.has(episode.id)).length;
  recalls += relevant / expected.size;
  precisions += relevant / 5;
  matched += relevant;
}
assert.deepEqual(await index.search({text:questions[0].text,scope:{...scope,destination:'cloud'},limit:5}),[]);
assert.deepEqual(await index.search({text:questions[0].text,scope:{...scope,audience:'subagent'},limit:5}),[]);
durations.sort((a,b)=>a-b);
const metrics = {
  documents, questions:questions.length, matched, sourceChecks,
  recallAt5:recalls/questions.length, precisionAt5:precisions/questions.length,
  p95Ms:Math.round(durations[Math.ceil(0.95 * durations.length)-1]*100)/100
};
console.log(JSON.stringify(metrics, null, 2));
assert.ok(metrics.recallAt5 >= 0.9);
assert.ok(metrics.precisionAt5 >= 0.8);
assert.ok(metrics.p95Ms < 150);
