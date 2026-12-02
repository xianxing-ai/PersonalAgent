import assert from 'node:assert/strict';
import test from 'node:test';
import {createConversationMemoryIndex} from '../electron/conversation-memory-index.js';

const stamp='2026-01-01T00:00:00Z';
const message=(id,content,flags={})=>({id,role:'user',content,createdAt:stamp,...flags});
const scope=()=>({deadline:new Date(Date.now()+30000).toISOString(),signal:new AbortController().signal});

test('local index rebuilds after restart, incrementally refreshes edits, and filters withheld originals',async()=>{
  const history=new Map([
    ['old',{title:'归档研发',messages:[message('old-1','SQLite 核对结果'),message('secret','secret forbidden phrase',{withheld:true})]}],
    ['new',{title:'新对话',messages:[message('new-1','SQLite 迁移计划'),message('withheld-answer','secret withheld result',{answerWithheld:true})]}]
  ]);
  const reads=[];
  const open=()=>createConversationMemoryIndex({
    listConversations:()=>[...history].map(([id,{title}])=>({id,title})),
    readMessages:id=>{reads.push(id);return history.get(id).messages;}
  });
  const index=open();
  assert.deepEqual((await index.search('SQLite',scope())).map(row=>row.title).sort(),['归档研发','新对话']);
  assert.deepEqual(await index.search('secret',scope()),[]);
  reads.length=0;
  history.get('old').messages[0]=message('old-1','PostgreSQL 复核');
  index.markDirty('old');
  assert.deepEqual((await index.search('PostgreSQL',scope())).map(row=>row.title),['归档研发']);
  assert.ok(!reads.includes('new'));
  assert.equal((await index.search('SQLite',scope())).length,1);
  const reopened=open();
  assert.equal((await reopened.search('PostgreSQL',scope())).length,1);
  history.delete('old');
  assert.deepEqual(await reopened.search('PostgreSQL',scope()),[]);
});

test('fresh authoritative history vetoes a hit withdrawn while search is in flight',async()=>{
  let messages=[message('one','source material to revoke')];
  const index=createConversationMemoryIndex({listConversations:()=>[{id:'one',title:'first'}],readMessages:()=>messages});
  const pending=index.search('revoke',scope());
  messages=[];
  assert.deepEqual(await pending,[]);
  assert.deepEqual(await index.search('revoke',scope()),[]);
});

test('an interrupted chunk build can immediately be retried for the whole message',async()=>{
  const rows=[message('long','start'+' '.repeat(3995)+'recoverytail')];
  const index=createConversationMemoryIndex({listConversations:()=>[{id:'a',title:'history'}],readMessages:()=>rows});
  let checks=0;
  await assert.rejects(index.search('recoverytail',{...scope(),signal:{throwIfAborted(){
    if(++checks===4)throw Error('interrupted');
  }}}),/interrupted/);
  assert.equal((await index.search('recoverytail',scope())).length,1);
});

test('revoked top candidates and repeated chunks cannot hide another current message',async()=>{
  const rows=new Map([['a',Array.from({length:35},(_,i)=>message('old'+i,'needle needle '+i))],
    ['b',[message('kept','needle '+'background '.repeat(120))]]]);
  const index=createConversationMemoryIndex({listConversations:()=>[...rows.keys()].map(id=>({id,title:id})),readMessages:id=>rows.get(id)});
  await index.search('needle',scope());
  rows.set('a',[]);
  assert.deepEqual((await index.search('needle',scope())).map(x=>x.title),['b']);
  rows.set('a',[message('many',('needle '+' '.repeat(3993)).repeat(35))]);
  index.markDirty('a');
  assert.deepEqual((await index.search('needle',scope())).map(x=>x.title).sort(),['a','b']);
});
