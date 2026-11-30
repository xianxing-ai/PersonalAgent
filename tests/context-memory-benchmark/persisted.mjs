import assert from 'node:assert/strict';
import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {ConversationEpisodeIndex,openConversationMemory} from '@personal-agent/conversation-memory';

const directory=mkdtempSync(join(tmpdir(),'pa-context-benchmark-'));
const secret=randomBytes(32);
const digest=text=>createHash('sha256').update(text).digest('hex');
const timing={read:[],decrypt:[],index:[],rank:[],verify:[],assemble:[],total:[]};
let decryptMs=0;
const cipher={
  async encrypt({purpose,plaintext}){
    const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',secret,iv);
    c.setAAD(Buffer.from(purpose));
    return Buffer.concat([iv,c.update(plaintext),c.final(),c.getAuthTag()]);
  },
  async decrypt({purpose,ciphertext}){
    const start=performance.now(),bytes=Buffer.from(ciphertext);
    const d=createDecipheriv('aes-256-gcm',secret,bytes.subarray(0,12));
    d.setAAD(Buffer.from(purpose));
    d.setAuthTag(bytes.subarray(-16));
    const plaintext=Buffer.concat([d.update(bytes.subarray(12,-16)),d.final()]);
    decryptMs+=performance.now()-start;
    return plaintext;
  }
};
const store=openConversationMemory({path:join(directory,'memory.sqlite'),namespace:'benchmark',cipher});
const nowMs=Date.now();
const originals=new Map();
const isCurrent=(source,episode)=>store.reader.isCurrent(source)
  && originals.get(episode.id)===episode.evidence[0]?.sourceDigest
  && originals.get(episode.id)===digest(episode.content);
try{
  const sources=[];
  const seed=performance.now();
  for(let conversation=0;conversation<100;conversation++){
    const conversationId='session-'+conversation;
    const source=store.writer.bindSource({conversationId,sourceDigest:digest(conversationId),expectedGeneration:0,indexedAtMs:nowMs});
    sources.push(source);
    for(let i=0;i<100;i++){
      const id=conversationId+'-message-'+i;
      const content='合成会话主题 记录 benchmarkitem'+i+' 已确认处理';
      const sourceDigest=digest(content);
      originals.set(id,sourceDigest);
      await store.writer.saveEpisode(source,{id,kind:'discussion',content,sensitivity:'private',createdAtMs:nowMs-1,
        evidence:[{sourceType:'conversation',sourceId:id,sourceDigest}]});
    }
  }
  const seedMs=Math.round(performance.now()-seed);
  const scope={audience:'primary',destination:'local',deadline:'2099-01-01T00:00:00Z',signal:new AbortController().signal};
  for(let query=0;query<200;query++){
    const source=sources[query%sources.length];
    const start=performance.now();
    decryptMs=0;
    const rows=await store.reader.readEpisodes(source,{nowMs,limit:100});
    const loaded=performance.now();
    timing.decrypt.push(decryptMs);
    timing.read.push(Math.max(0,loaded-start-decryptMs));
    const index=new ConversationEpisodeIndex({isCurrent});
    for(const episode of rows)index.upsert({source,episode});
    const indexed=performance.now();
    const hits=await index.search({text:'benchmarkitem'+(query%100),scope,limit:5});
    const ranked=performance.now();
    const current=hits.filter(hit=>isCurrent(hit.source,hit.episode));
    const verified=performance.now();
    const assembled=JSON.stringify(current.map(hit=>({id:hit.episode.id,excerpt:hit.episode.content})));
    const finished=performance.now();
    assert.equal(JSON.parse(assembled)[0].id,source.conversationId+'-message-'+(query%100));
    timing.index.push(indexed-loaded);
    timing.rank.push(ranked-indexed);
    timing.verify.push(verified-ranked);
    timing.assemble.push(finished-verified);
    timing.total.push(finished-start);
  }
  const metrics=Object.fromEntries(Object.entries(timing).map(([stage,series])=>{
    series.sort((a,b)=>a-b);
    const at=q=>Math.round(series[Math.ceil(q*series.length)-1]*100)/100;
    return [stage,{p50:at(.5),p95:at(.95),p99:at(.99)}];
  }));
  console.log(JSON.stringify({path:'SQLite to serialized result',documents:originals.size,queries:200,rowsPerQuery:100,seedMs,metrics},null,2));
} finally {
  store.close();
  rmSync(directory,{recursive:true,force:true});
}
