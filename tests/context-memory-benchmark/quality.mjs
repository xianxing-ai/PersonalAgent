import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {ConversationEpisodeIndex} from '@personal-agent/conversation-memory';
import {cases} from './held-out.mjs';

const digest = text => createHash('sha256').update(text).digest('hex');
const segmenter = new Intl.Segmenter('zh',{granularity:'word'});
const aliases = [
  ['恢复','还原','restore','recover','recovery'], ['撤回','撤销','revoke','revocation','withdrawal'],
  ['核对','核验','检查','check','verify','review'], ['备份','副本','backup','backups','copy'],
  ['通知','提醒','reminder','reminders','alert','notifications'], ['权限','授权','access','consent','permission'],
  ['会话','对话','conversation','conversations','session','sessions','chat'], ['模型','model'],
  ['归档','archive','archived','filing'], ['发布','部署','release','deploy','deployment'],
  ['写入','write'], ['删除','清除','erase','delete','remove'], ['修改','change','edit'],
  ['保存','保留','retain','preserve','keep'], ['完成','finish','complete'], ['停止','stop','pause']
];
const feature = new Map(aliases.flatMap((words, index) => words.map(word => [word,index])));
// This deterministic local provider uses text features. It never reads case IDs or relevance judgments.
const useOllama=process.argv.includes('--ollama');
const model='embeddinggemma:300m';
const endpoint='http://127.0.0.1:11434';
async function localFetch(path,options={}) {
  const response=await fetch(endpoint+path,{...options,redirect:'error'});
  if(!response.ok)throw Error('Local Ollama HTTP '+response.status);
  return response.json();
}
const installed=useOllama?(await localFetch('/api/tags',{signal:AbortSignal.timeout(5000)})).models.find(item=>item.name===model):undefined;
if(useOllama&&!/^[a-f0-9]{64}$/.test(installed?.digest??''))throw Error('Install the exact local benchmark model first');
const modelRef=useOllama?model+'@'+installed.digest+':retrieval-v1':'synthetic-multilingual-features:v1';
function vector(text) {
  const value = Array(128).fill(0);
  for (const {segment,isWordLike} of segmenter.segment(text.normalize('NFKC').toLowerCase())) {
    if (!isWordLike) continue;
    const position = feature.get(segment) ?? aliases.length + parseInt(digest(segment).slice(0,8),16) % (value.length-aliases.length);
    value[position]++;
  }
  return value;
}

const active = new Set();
const options = {isCurrent:(source,episode) => active.has(source.conversationId)
  && episode.evidence[0].sourceDigest===digest(episode.content)};
const lexical = new ConversationEpisodeIndex(options);
let requested=0, completed=0;
async function embed(texts,prefix,signal) {
  const result=await localFetch('/api/embed',{method:'POST',headers:{'content-type':'application/json'},signal,
    body:JSON.stringify({model,input:texts.map(text=>prefix+text),truncate:false})});
  if(result.embeddings?.length!==texts.length||result.embeddings.some(v=>v.length!==768||!v.every(Number.isFinite)))
    throw Error('Invalid local model response');
  return result.embeddings;
}
const hybrid = new ConversationEpisodeIndex({...options,embedding:{locality:'local',modelRef,
  async embed({texts,signal}) {
    requested++;
    const result=useOllama?await embed(texts,'task: search result | query: ',signal):texts.map(vector);
    completed++;
    return result;
  }
}});
const documents=cases.flatMap(([,current,outdated])=>[current,outdated]).concat('restricted sentinel 只供审计');
const documentVectors=useOllama
  ?await embed(documents,'title: none | text: ',AbortSignal.timeout(120000))
  :documents.map(vector);
let documentOffset=0;
function add(id,content,sensitivity='private') {
  const source = {conversationId:id,generation:1,sourceDigest:digest(id)};
  const episode = {id,kind:'decision',sensitivity,createdAtMs:1,content,
    evidence:[{sourceType:'conversation',sourceId:id,sourceDigest:digest(content)}]};
  active.add(id);
  lexical.upsert({source,episode});
  hybrid.upsert({source,episode,embedding:{modelRef,vector:documentVectors[documentOffset++]}});
}
for (const [id,current,outdated] of cases) {
  add(id,current);
  add(id+'-outdated',outdated);
  active.delete(id+'-outdated');
}
add('restricted','restricted sentinel 只供审计','restricted');
const scope = {audience:'primary',destination:'local',deadline:'2099-01-01T00:00:00Z',signal:new AbortController().signal};
const queries = cases.flatMap(([relevant,_current,_old,samples]) => samples.map(text => ({text,relevant})));
assert.ok(queries.length >= 200);
assert.equal(new Set(queries.map(query=>query.text)).size,queries.length);
for (const [mode,index] of [['BM25',lexical],['hybrid',hybrid]]) {
  let top1=0, top5=0, totalHits=0;
  const times=[];
  for (const {text,relevant} of queries) {
    const started=performance.now();
    const hits=await index.search({text,scope,limit:5});
    times.push(performance.now()-started);
    assert.ok(hits.every(hit=>active.has(hit.episode.id)&&hit.episode.sensitivity==='private'));
    totalHits+=hits.length;
    if(hits[0]?.episode.id===relevant)top1++;
    if(hits.some(hit=>hit.episode.id===relevant))top5++;
  }
  for (const [text,settings] of [
    ['restricted sentinel',scope],['报销收据',{...scope,audience:'subagent'}],['报销收据',{...scope,destination:'cloud'}]
  ]) {
    const hits=await index.search({text,scope:settings,limit:5});
    assert.ok(hits.every(hit=>hit.episode.sensitivity!=='restricted'));
    if(settings!==scope)assert.deepEqual(hits,[]);
  }
  // One relevant record per question. Fixed denominator Precision@5 is capped at 20%.
  times.sort((a,b)=>a-b);
  console.log(JSON.stringify({mode,...(mode==='hybrid'?{modelRef,dimensions:documentVectors[0].length,requested,completed}:{}),
    questions:queries.length,top1,top5,recallAt5:top5/queries.length,
    precisionAt5:top5/(queries.length*5),precisionAmongReturned:top5/Math.max(1,totalHits),
    p95Ms:Math.round(times[Math.ceil(times.length*0.95)-1]*100)/100},null,2));
}
