import assert from 'node:assert/strict';
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {openDesktopContextMemory} from '../electron/context-memory-store.js';
import {Conversations} from '../electron/conversations.js';
import {createDesktopContextMemoryHost} from '../electron/context-memory-host.js';

test('trusted cache requires OS encryption, survives host restart and invalidates edited history',async t=>{
  const userData=mkdtempSync(join(tmpdir(),'pa-desktop-context-cache-'));
  t.after(()=>rmSync(userData,{recursive:true,force:true}));
  const key=randomBytes(32);
  const safeStorage={
    isEncryptionAvailable:()=>true,
    encryptString(text){
      const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
      return Buffer.concat([iv,cipher.update(text,'utf8'),cipher.final(),cipher.getAuthTag()]);
    },
    decryptString(bytes){
      const decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
      decipher.setAuthTag(bytes.subarray(-16));
      return Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]).toString('utf8');
    }
  };
  const options={userData,namespace:'fixture',safeStorage,assertCurrent(){},resolveOwner:scope=>scope.conversationId};
  assert.throws(()=>openDesktopContextMemory({...options,safeStorage:{isEncryptionAvailable:()=>false}}),/加密不可用/);
  const scope={conversationId:'original',deadline:'2099-01-01T00:00:00Z',signal:new AbortController().signal};
  const source={conversationId:'original',sourceDigest:'a'.repeat(64),key:{
    goalDigest:'b'.repeat(64),policyVersion:'fixture-policy',modelRef:'fixture-model'
  }};
  const segments=[{rangeDigest:'a'.repeat(64),firstMessageDigest:'a'.repeat(64),lastMessageDigest:'a'.repeat(64),
    content:'synthetic protected history'}];
  let host=openDesktopContextMemory(options);
  try{
    assert.equal(await host.persistence.read(scope,source),undefined);
    await host.persistence.save(scope,source,segments,()=>{});
    host.close();
    host=undefined;
    host=openDesktopContextMemory(options);
    assert.deepEqual(await host.persistence.read(scope,source),segments);
    await assert.rejects(host.persistence.read({...scope,conversationId:'other'},source),/对话已变化/);
    host.invalidate('original','edited');
    await assert.rejects(host.persistence.read(scope,source),/invalidated/);
  }finally{host?.close();}
});

test('Desktop original revisions distinguish A→B→A across restart and reject a stale reader',t=>{
  const directory=mkdtempSync(join(tmpdir(),'pa-history-version-'));
  const file=join(directory,'conversations.json');
  let history=new Conversations(file),other;
  t.after(()=>{history.close();other?.close();rmSync(directory,{recursive:true,force:true});});
  const owner='desktop-panel';
  const row={id:'original',sessionId:'fixture',role:'user',text:'A',createdAt:'2026-01-01T00:00:00Z',conversationId:owner};
  history.addLiveMessage(row);
  const version=()=>history.summarySourceVersion(owner,[row]);
  const first=version();
  other=new Conversations(file);
  history.addLiveMessage({...row,id:'unrelated'});
  assert.equal(version(),first);
  history.addLiveMessage({...row,text:'B'});
  const edited=version();
  history.addLiveMessage(row);
  const restored=version();
  assert.equal(new Set([first,edited,restored]).size,3);
  assert.throws(()=>other.summarySourceVersion(owner,[row]),/changed/);
  history.close();
  history=new Conversations(file);
  assert.equal(version(),restored);
  const database=new DatabaseSync(file+'.sqlite');
  try {
    database.prepare("UPDATE records SET value=json_set(value,'$.text','stale') WHERE kind='messages' AND record_id=?").run(row.id);
    assert.throws(version,/changed/);
  } finally { database.close(); }
});

test('Desktop recall requires an explicitly bound execution model and deployment',async()=>{
  let deployment='deployment-1',modelId,resolves=0;
  const runtimeModule={
    createContextFactSource:()=>({}),
    createContextMemorySource:()=>({}),
    createContextMemoryResolver:()=>({async resolve(){resolves++;return {context:'fixture'};}})
  };
  const host=createDesktopContextMemoryHost({runtimeModule,
    configuration:{deploymentVersion:deployment,modelRef:'model-1',contextWindowTokens:4096,maxOutputTokens:256,
      safetyMarginTokens:64,unmeasuredInputLimitBytes:1024},
    readDeployment:()=>deployment});
  const input={buildRequest:()=>modelId===undefined?{}:{executionModel:{modelId}}};
  assert.equal(await host.resolve(input),undefined);
  modelId='model-1';
  assert.deepEqual(await host.resolve(input),{context:'fixture'});
  deployment='deployment-2';
  assert.equal(await host.resolve(input),undefined);
  assert.equal(resolves,1);
});
