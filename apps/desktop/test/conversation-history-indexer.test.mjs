import assert from 'node:assert/strict';
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import test from 'node:test';
import {openHistoryIndexStore} from '@personal-agent/conversation-memory';
import {createConversationHistoryIndexer} from '../electron/conversation-history-indexer.js';

async function waitFor(condition) {
  const until=Date.now()+5000;
  while(Date.now()<until) {
    if(condition())return;
    await sleep(10);
  }
  assert.fail('History index did not reach the expected state');
}
const scope=()=>({deadline:new Date(Date.now()+5000).toISOString(),signal:AbortSignal.timeout(5000)});
const message=(id,content,flags={})=>({id,role:'user',content,createdAt:'2026-01-01T00:00:00Z',...flags});

test('opt-in batches recover a checkpoint and never return a withdrawn original',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'pa-background-history-'));
  const path=join(directory,'history.sqlite');
  const secret=randomBytes(32);
  let encryptionCalls=0,reads=0;
  const safeStorage={
    isEncryptionAvailable:()=>true,
    encryptString(text){
      encryptionCalls++;
      const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',secret,iv);
      return Buffer.concat([iv,cipher.update(text,'utf8'),cipher.final(),cipher.getAuthTag()]);
    },
    decryptString(bytes){
      const cipher=createDecipheriv('aes-256-gcm',secret,bytes.subarray(0,12));
      cipher.setAuthTag(bytes.subarray(-16));
      return Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString('utf8');
    }
  };
  const history=new Map([
    ['archived',{archived:true,messages:Array.from({length:85},(_,i)=>message('archive-'+i,'Synthetic archival phrase item'+i+(i===0?' cohort':'')))}],
    ['visible',{messages:[message('private','private retired detail and cohort'),message('withheld','restricted marker',{answerWithheld:true})]}]
  ]);
  const open=()=>createConversationHistoryIndexer({path,namespace:'fixture',safeStorage,
    listConversations:()=>[...history].map(([id,{archived}])=>({id,title:id,archived})),
    readMessages:id=>{reads++;return history.get(id)?.messages??[];}
  });
  let index=open();
  t.after(()=>{index.close();rmSync(directory,{recursive:true,force:true});});
  assert.equal(index.status().phase,'disabled');
  assert.equal(existsSync(path),false);
  assert.equal(reads,0);
  index.configure('enable');
  await waitFor(()=>encryptionCalls>=40);
  index.configure('pause');
  const pauseCount=encryptionCalls;
  assert.ok(pauseCount>=40&&pauseCount<85);
  await sleep(80);
  assert.equal(encryptionCalls,pauseCount);
  index.close();
  index=open();
  assert.equal(index.status().phase,'paused');
  index.configure('enable');
  await waitFor(()=>index.status().phase==='idle');
  assert.equal(encryptionCalls,86);
  assert.equal(index.status().archived,1);
  assert.equal(index.status().current,1);
  assert.deepEqual((await index.search('cohort',scope())).map(hit=>hit.title).sort(),['archived','visible']);
  assert.equal((await index.search('item84',scope())).length,1);
  assert.deepEqual(await index.search('restricted marker',scope()),[]);
  assert.ok(!readFileSync(path).includes(Buffer.from('Synthetic archival phrase')));
  assert.ok(!readFileSync(path+'-wal').includes(Buffer.from('private retired detail')));
  assert.equal((await index.search('retired',scope())).length,1);
  index.close();
  index=open();
  assert.equal(index.status().mode,'running');
  await waitFor(()=>index.status().phase==='idle');
  assert.equal(encryptionCalls,86);
  assert.equal((await index.search('item84',scope())).length,1);
  index.configure('pause');
  history.get('visible').messages=[];
  assert.deepEqual(await index.search('retired',scope()),[]);
  index.invalidate('visible');
  assert.equal(index.configure('clear').mode,'disabled');
  index.close();
  const store=openHistoryIndexStore(path,'fixture');
  try {assert.equal(store.mode(),'disabled');store.setMode('running');assert.deepEqual(store.page(0,100),[]);store.setMode('disabled');}
  finally {store.close();}
  index=open();
  assert.equal((await index.search('item84',scope())).length,1,'original history survives clearing the projection');
});

test('SQLite fences a stale owner and commits a whole batch with its checkpoint',t=>{
  const directory=mkdtempSync(join(tmpdir(),'pa-index-storage-'));
  const path=join(directory,'history.sqlite');
  const first=openHistoryIndexStore(path,'fixture');
  first.setMode('running');
  const second=openHistoryIndexStore(path,'fixture');
  t.after(()=>{first.close();second.close();rmSync(directory,{recursive:true,force:true});});
  const batch={session:'a',revision:'version1',cursor:'one',complete:false,at:1,
    messages:[{id:'one',digest:'hash1',sealed:Buffer.from('test ciphertext')}]};
  assert.throws(()=>first.commit(batch),/owner changed/);
  assert.throws(()=>second.commit({...batch,messages:[...batch.messages,{id:'missing',digest:'hash2'}]}),/row changed/);
  assert.equal(second.progress('a'),undefined);
  assert.deepEqual(second.page(0,5),[]);
  second.commit(batch);
  assert.equal(second.progress('a').cursor,'one');
  assert.equal(second.page(0,5).length,1);
  second.commit({session:'a',revision:'version2',cursor:'',complete:true,at:2,messages:[]});
  assert.deepEqual(second.page(0,5),[]);
});

test('resuming after a transient original-read failure retries the same session before going idle',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'pa-history-read-retry-'));
  let attempts=0;
  const index=createConversationHistoryIndexer({
    path:join(directory,'history.sqlite'),namespace:'retry-fixture',
    safeStorage:{isEncryptionAvailable:()=>true,encryptString:text=>Buffer.from(text)},
    listConversations:()=>[{id:'session',title:'session'}],
    readMessages:()=>{
      if(++attempts===1)throw Error('transient original read failure');
      return [message('one','recoverable history phrase')];
    }
  });
  t.after(()=>{index.close();rmSync(directory,{recursive:true,force:true});});
  index.configure('enable');
  await waitFor(()=>index.status().phase==='error');
  index.configure('enable');
  await waitFor(()=>index.status().phase==='idle');
  assert.equal(attempts,2);
  assert.equal(index.status().current,1);
  assert.deepEqual((await index.search('recoverable',scope())).map(hit=>hit.title),['session']);
});
