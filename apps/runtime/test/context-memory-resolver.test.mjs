import assert from 'node:assert/strict';
import test from 'node:test';
import {Client} from '@personal-agent/client';
import {ConversationEpisodeIndex} from '@personal-agent/conversation-memory';
import {createAgentArtsRuntimeApplication,createContextEpisodeSource,createContextFactSource,createContextKnowledgeSource,
  createContextMemoryResolver,createContextMemorySource}
  from '../dist/application.js';
import {syntheticAgentArtsOptions} from '../../../tests/helpers/synthetic-agentarts.mjs';

const date='2026-11-24T00:00:00Z';
const profile={modelRef:'windows-fixture',providerRef:'fake',contextWindowTokens:4096,
  maxOutputTokens:256,safetyMarginTokens:64,unmeasuredInputLimitBytes:1024};
const measureRequest=({signal,...request})=>{
  const body=JSON.stringify(request);
  return {scope:'full_provider_request',state:'unmeasured',characterCount:body.length,utf8Bytes:Buffer.byteLength(body)};
};
const episode={id:'other-session:message-2',kind:'episode',sensitivity:'private',confirmation:'derived',
  content:'SQLite schema from the other conversation',createdAt:date};
const fact={ref:{id:'public-sqlite',revision:1},sensitivity:'public',state:'active',confirmation:'user_confirmed',
  summary:'SQLite schema has two verified migration steps',observedAt:date,validFrom:date,validUntil:'2099-01-01T00:00:00Z'};

async function settle(app,id) {
  for(let attempt=0;attempt<200;attempt++){
    const task=app.runtime.getTask(id);
    if(['succeeded','failed','cancelled','waiting_reconciliation'].includes(task.state)&&!app.activeTaskCount)return task;
    await new Promise(resolve=>setTimeout(resolve,5));
  }
  throw Error('Fixture task did not settle');
}

test('a current public fact uses the original request and memory checkpoint contains digests only',async t=>{
  for(const invalidated of [false,true])await t.test(invalidated?'withdrawn during credentials':'valid source',async t=>{
    let live=fact,body,sends=0;
    const contextMemory=createContextMemoryResolver({profile,measureRequest:request=>app.measureAgentArtsVisibleRequest(request),sources:[
      createContextFactSource({readMemory:()=>({listCurrent:async()=>({facts:[live]})}),readCurrent:()=>live}),
      createContextMemorySource({kind:'conversation',retrieve:()=>[episode],readCurrent:()=>episode})
    ]});
    const app=createAgentArtsRuntimeApplication(syntheticAgentArtsOptions({
      path:':memory:',gatewayUrl:'https://agentarts.invalid',runtimeName:'memory-test',
      contextMemory,coordinationInput:{beforeCoordinationSend(){}},
      authorizationProvider:{read:async()=>{if(invalidated)live={...fact,state:'withdrawn'};return 'Bearer Synthetic-only';}},
      fetchImpl:async(_url,request)=>{
        sends++;body=request.body;
        return Response.json([{event:'message',data:{text:'Synthetic response'}}]);
      }
    }));
    t.after(()=>app.close());
    const client=new Client(app);await client.connect();
    const task=await client.call('task.submit',{goal:'Explain the SQLite schema',conversationId:'integration'},{idempotencyKey:'context-memory'});
    assert.equal((await settle(app,task.taskId)).state,invalidated?'failed':'succeeded');
    const receipt=app.runtime.loadCheckpoint(task.taskId,'competition-context:v1');
    assert.match(receipt.resolvedMemoryDigest,/^[a-f0-9]{64}$/);
    assert.doesNotMatch(JSON.stringify(receipt),/verified migration steps|other-session:message-2/);
    if(invalidated)assert.equal(sends,0);
    else {
      assert.equal(sends,1);
      assert.match(body,/Explain the SQLite schema/);
      assert.match(body,/verified migration steps/);
      assert.doesNotMatch(body,/other conversation/);
    }
  });
});

test('only the primary local scope can recall a private episode across conversations',async()=>{
  let valid=true;
  const index=new ConversationEpisodeIndex({isCurrent:()=>valid});
  index.upsert({source:{conversationId:'other-session',generation:1,sourceDigest:'a'.repeat(64)},episode:{
    id:'message-2',kind:'discussion',content:episode.content,createdAtMs:10,sensitivity:'private',
    evidence:[{sourceId:'message-2',sourceType:'conversation',sourceDigest:'b'.repeat(64)}]
  }});
  const source=createContextEpisodeSource({index,assertOriginal(){
    if(!valid)throw new Error('Original conversation removed');
  }});
  const resolver=createContextMemoryResolver({profile,measureRequest,sources:[source]});
  const scope={taskId:'task',conversationId:'current',audience:'primary',destination:'local',
    deadline:'2099-01-01T00:00:00Z',signal:new AbortController().signal};
  const input={goal:'SQLite schema',currentUserMessage:'Recall SQLite schema',scope,
    buildRequest:context=>({taskId:scope.taskId,goal:context||'current goal',signal:scope.signal}),
    fitsTransport:()=>true};
  const selected=await resolver.resolve(input);
  assert.match(selected.context,/other conversation/);
  assert.equal(await resolver.resolve({...input,scope:{...scope,audience:'subagent'}}),undefined);
  assert.equal(await resolver.resolve({...input,scope:{...scope,destination:'cloud'}}),undefined);
  valid=false;
  assert.throws(()=>selected.assertCurrent(input.buildRequest(selected.context)),/Original conversation removed/);
  assert.equal(await resolver.resolve(input),undefined);
});

test('a private knowledge citation must still match the original source revision',async()=>{
  let revision='r1';
  const citation={vaultId:'fixture',path:'reference.md',line:1,revision};
  const source=createContextKnowledgeSource({readKnowledge:()=>({search:async()=>({
    hits:[{source:citation,excerpt:'SQLite migration checklist'}]
  })}),assertCitationCurrent({source}){if(source.revision!==revision)throw Error('Original Wiki revision changed');}});
  const resolver=createContextMemoryResolver({profile,measureRequest,sources:[source]});
  const scope={taskId:'task',conversationId:'current',audience:'primary',destination:'local',
    deadline:'2099-01-01T00:00:00Z',signal:new AbortController().signal};
  const input={goal:'Read SQLite checklist',currentUserMessage:'SQLite checklist',scope,
    buildRequest:context=>({taskId:scope.taskId,goal:context||'current goal',signal:scope.signal}),fitsTransport:()=>true};
  const result=await resolver.resolve(input);
  assert.match(result.context,/migration checklist/);
  assert.doesNotMatch(result.context,/reference.md/);
  revision='r2';
  assert.throws(()=>result.assertCurrent(input.buildRequest(result.context)),/Wiki revision changed/);
});
