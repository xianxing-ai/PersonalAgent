import {createHash} from 'node:crypto';
import {ProtocolError} from '@personal-agent/contracts';
import type {ContextCandidate,ContextEvidence,ContextQuery,ContextSourceKind} from '@personal-agent/context';
import type {ConversationEpisodeIndex,ConversationSourceBinding} from '@personal-agent/conversation-memory';
import type {KnowledgePort,KnowledgeSource} from '@personal-agent/knowledge';
import type {FactRef,FactVersion,MemoryQueryPort} from '@personal-agent/memory';
import type {ContextMemorySource} from './context-memory-resolver.js';

export interface ContextSourceRecord {
  readonly id:string;
  readonly kind:ContextCandidate['kind'];
  readonly content:string;
  readonly createdAt:string;
  readonly sensitivity:ContextCandidate['sensitivity'];
  readonly confirmation:ContextCandidate['confirmation'];
  readonly revision?:number;
  readonly validUntil?:string;
  readonly conflictKey?:string;
}

const hash=(record:ContextSourceRecord)=>createHash('sha256').update(JSON.stringify(record)).digest('hex');
const segmenter=new Intl.Segmenter('zh',{granularity:'word'});
const terms=(value:string)=>new Set([...segmenter.segment(value.normalize('NFKC').toLowerCase())]
  .filter(value=>value.isWordLike).map(value=>value.segment));

/** Wraps an already authorized source, using a fresh synchronous read at the transport boundary. */
export function createContextMemorySource(options:{
  kind:ContextSourceKind;
  retrieve(query:ContextQuery):Promise<readonly ContextSourceRecord[]>|readonly ContextSourceRecord[];
  readCurrent(id:string,query:ContextQuery,revision?:number):ContextSourceRecord|undefined;
}):ContextMemorySource {
  const {kind,retrieve,readCurrent}=options;
  return {kind,async retrieve(query){
    const relevant=terms(query.currentUserMessage+' '+query.goal);
    const rows=await retrieve(query);
    return rows.flatMap(record=>{
      const relevanceScore=[...terms(record.content)].filter(term=>relevant.has(term)).length;
      return relevanceScore===0?[]:[{
        id:kind+':'+record.id,kind:record.kind,sourceKind:kind,content:record.content,
        confirmation:record.confirmation,sensitivity:record.sensitivity,relevanceScore,importanceScore:0,
        createdAt:record.createdAt,...(record.validUntil===undefined?{}:{validUntil:record.validUntil}),
        ...(record.conflictKey===undefined?{}:{conflictKey:record.conflictKey}),
        evidence:[{sourceType:kind,sourceId:record.id,sourceDigest:hash(record),
          ...(record.revision===undefined?{}:{sourceRevision:record.revision})}],treatment:'untrusted_data' as const
      }];
    });
  },assertCurrent(candidate,query){
    const evidence=candidate.evidence[0];
    const current=evidence&&readCurrent(evidence.sourceId,query,evidence.sourceRevision);
    if(!current||hash(current)!==evidence?.sourceDigest)
      throw new ProtocolError('REVISION_CONFLICT','Context memory source changed');
  }};
}

export function createContextFactSource(options:{
  readMemory():MemoryQueryPort|undefined;
  readCurrent(ref:FactRef):FactVersion|undefined;
  now?:()=>number;
}):ContextMemorySource {
  const at=()=>new Date((options.now??Date.now)()).toISOString();
  function project(fact:FactVersion|undefined):ContextSourceRecord|undefined {
    if(!fact||fact.state!=='active'||fact.sensitivity!=='public'||fact.confirmation!=='user_confirmed'
      ||!(Date.parse(fact.validFrom)<=Date.parse(at())&&Date.parse(fact.validUntil)>Date.parse(at())))return undefined;
    return {id:fact.ref.id,revision:fact.ref.revision,kind:'confirmed_fact',content:fact.summary,
      confirmation:'user_confirmed',sensitivity:'public',createdAt:fact.observedAt,validUntil:fact.validUntil,
      conflictKey:'fact:'+fact.ref.id};
  }
  return createContextMemorySource({kind:'fact',async retrieve({scope}){
    const memory=options.readMemory();
    if(!memory)return [];
    const {facts}=await memory.listCurrent({at:at(),limit:50,deadline:scope.deadline,signal:scope.signal});
    return facts.flatMap(fact=>{const record=project(fact);return record?[record]:[];});
  },readCurrent(id,_query,revision){
    return revision===undefined?undefined:project(options.readCurrent({id,revision}));
  }});
}

export function createContextEpisodeSource(options:{
  index:Pick<ConversationEpisodeIndex,'search'>;
  assertOriginal(source:ConversationSourceBinding,evidence:readonly ContextEvidence[],query:ContextQuery):void;
}):ContextMemorySource {
  return {kind:'conversation',async retrieve(query){
    if(query.scope.destination!=='local'||query.scope.audience!=='primary')return [];
    const hits=await options.index.search({text:query.currentUserMessage,scope:query.scope,limit:10});
    return hits.map(({source,episode,score})=>({
      id:'episode:'+JSON.stringify([source.conversationId,episode.id]),kind:'episode',sourceKind:'conversation',
      content:episode.content,sensitivity:episode.sensitivity,confirmation:'derived',relevanceScore:score,importanceScore:0,
      createdAt:new Date(episode.createdAtMs).toISOString(),
      ...(episode.validUntilMs===undefined?{}:{validUntil:new Date(episode.validUntilMs).toISOString()}),
      evidence:[{sourceType:'conversation',sourceId:source.conversationId,sourceDigest:source.sourceDigest,
        sourceRevision:source.generation},...episode.evidence],treatment:'untrusted_data'
    }));
  },assertCurrent(candidate,query){
    const [owner,...evidence]=candidate.evidence;
    if(!owner||owner.sourceRevision===undefined||!evidence.length)
      throw new ProtocolError('REVISION_CONFLICT','Original conversation evidence is missing');
    return options.assertOriginal({conversationId:owner.sourceId,sourceDigest:owner.sourceDigest,
      generation:owner.sourceRevision},evidence,query);
  }};
}

export function createContextKnowledgeSource(options:{
  readKnowledge():KnowledgePort|undefined;
  assertCitationCurrent(input:{source:KnowledgeSource;deadline:string;signal:AbortSignal}):void;
}):ContextMemorySource {
  return {kind:'knowledge',async retrieve({scope,currentUserMessage}){
    if(scope.destination!=='local'||scope.audience!=='primary')return [];
    const port=options.readKnowledge();
    if(!port)return [];
    const {hits}=await port.search({query:currentUserMessage,limit:10,deadline:scope.deadline,signal:scope.signal});
    return hits.map(({source,excerpt},index)=>{
      const sourceId=JSON.stringify(source);
      const sourceDigest=createHash('sha256').update(JSON.stringify([source,excerpt])).digest('hex');
      return {id:'knowledge:'+sourceDigest+':'+index,kind:'knowledge',sourceKind:'knowledge',
        content:excerpt,sensitivity:'private',confirmation:'source_verified',createdAt:new Date(0).toISOString(),
        relevanceScore:1/(1+index),importanceScore:0,treatment:'untrusted_data',
        evidence:[{sourceType:'knowledge',sourceId,sourceDigest}]};
    });
  },assertCurrent(candidate,{scope}){
    const ref=candidate.evidence[0];
    if(!ref)throw new ProtocolError('REVISION_CONFLICT','Original knowledge citation is missing');
    return options.assertCitationCurrent({source:JSON.parse(ref.sourceId) as KnowledgeSource,
      deadline:scope.deadline,signal:scope.signal});
  }};
}
