import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {openHistoryIndexStore} from '@personal-agent/conversation-memory';
import {createConversationMemoryIndex,historyRecord} from './conversation-memory-index.js';

const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const batchSize = 40;
const batchBytes = 1024*1024;
const interval = 30000;

/** A local projection. All hits are still checked against Desktop and Runtime history. */
export function createConversationHistoryIndexer({path,namespace,safeStorage,listConversations,readMessages}) {
  const background=createConversationMemoryIndex({listConversations,readMessages});
  const onDemand=createConversationMemoryIndex({listConversations,readMessages});
  const completed=new Map();
  let store,mode='disabled',timer,queue,pending,lastCommit,nextFull=0;
  let phase='disabled',failure,closed=false,hydration=0,hydrated=false,revision=0;

  function open(requireEncryption=true) {
    if(requireEncryption&&(!safeStorage.isEncryptionAvailable()||safeStorage.getSelectedStorageBackend?.()==='basic_text'))
      throw Error('本机安全加密不可用');
    store??=openHistoryIndexStore(path,namespace);
    mode=store.mode();
  }
  function schedule(delay=20) {
    clearTimeout(timer);
    if(!closed&&!failure&&(mode==='running'||mode==='paused'&&!hydrated))timer=setTimeout(run,delay);
    timer?.unref?.();
  }
  function run() {
    timer=undefined;
    if(closed||mode==='disabled'||mode==='paused'&&hydrated)return;
    try {
      if(!hydrated) {
        phase=mode==='paused'?'paused':'restoring';
        const records=store.page(hydration,batchSize);
        for(const row of records) {
          const envelope=JSON.parse(safeStorage.decryptString(Buffer.from(row.sealed)));
          const record=historyRecord(envelope.message);
          if(envelope.namespace!==namespace||sha(envelope.conversationId)!==row.session
            ||!record||sha(record.message.id)!==row.message||record.digest!==row.digest)
            throw Error('History index integrity check failed');
          background.put(envelope.conversationId,record);
          hydration=row.rowid;
        }
        hydrated=records.length<batchSize;
        schedule();
        return;
      }
      if(!queue) {
        const sessions=listConversations();
        store.prune(sessions.map(session=>sha(session.id)));
        queue=sessions.map(session=>session.id);
        nextFull=Date.now()+interval;
        const visible=new Set(queue);
        for(const id of completed.keys())if(!visible.has(id)) {
          completed.delete(id);
          background.retain(id,()=>false);
        }
      }
      phase='scanning';
      if(!pending) {
        if(!queue.length) {
          queue=undefined;
          phase='idle';
          schedule(Math.max(20,nextFull-Date.now()));
          return;
        }
        const id=queue[0];
        const session=listConversations().find(item=>item.id===id);
        if(!session) {queue.shift();schedule();return;}
        const scope={deadline:new Date(Date.now()+30000).toISOString(),signal:AbortSignal.timeout(30000)};
        const records=new Map();
        for(const message of readMessages(id,scope)) {
          const record=historyRecord(message);
          if(record)records.set(sha(message.id),record);
        }
        const entries=[...records].sort(([left],[right])=>left<right?-1:1);
        const version=sha(entries.map(([key,item])=>[key,item.digest]));
        const key=sha(id);
        const saved=store.progress(key);
        if(saved?.revision===version&&saved.complete) {
          completed.set(id,Boolean(session.archived));
          lastCommit=Math.max(lastCommit??0,saved.updated);
          queue.shift();
          schedule();
          return;
        }
        completed.delete(id);
        const offset=saved?.revision===version?entries.findIndex(([messageId])=>messageId===saved.cursor)+1:0;
        pending={id,key,session,entries,version,records,offset};
        queue.shift(); // Pending work owns the item only after all preparatory reads succeed.
      }
      const {id,key,session,entries,records,version}=pending;
      const rows=[];
      let bytes=0;
      for(const [messageId,record] of entries.slice(pending.offset,pending.offset+batchSize)) {
        const item={id:messageId,digest:record.digest};
        if(store.digest(key,messageId)!==record.digest) {
          const plaintext=JSON.stringify({namespace,conversationId:id,message:record.message});
          bytes+=Buffer.byteLength(plaintext);
          if(rows.length&&bytes>batchBytes)break;
          item.sealed=safeStorage.encryptString(plaintext);
        }
        rows.push(item);
      }
      const offset=pending.offset+rows.length;
      const complete=offset===entries.length;
      const at=Date.now();
      store.commit({session:key,revision:version,cursor:entries[offset-1]?.[0]??'',complete,at,messages:rows});
      for(const entry of rows)background.put(id,records.get(entry.id));
      lastCommit=at;
      if(complete) {
        background.retain(id,(messageId,digest)=>records.get(sha(messageId))?.digest===digest);
        completed.set(id,Boolean(session.archived));
        pending=undefined;
      } else pending.offset=offset;
      schedule();
    } catch(error) {
      if(error?.code==='ERR_SQLITE_ERROR'&&[5,6].includes(error.errcode&255)) {
        phase='retry_wait';
        schedule(500);
        return;
      }
      failure='索引暂不可用，可重试或清除并重建。';
      phase='error';
    }
  }
  function status() {
    const archived=[...completed.values()].filter(Boolean).length;
    return {mode,phase,current:completed.size-archived,archived,total:mode==='disabled'?0:listConversations().length,
      ...(lastCommit===undefined?{}:{lastCommit}),...(failure?{message:failure}:{})};
  }
  if(existsSync(path))try {
    open();
    phase=mode==='running'?'restoring':mode;
    schedule();
  } catch {
    phase='error';
    failure='索引或本机加密暂不可用。';
  }
  return {
    status,
    configure(action) {
      if(closed)throw Error('会话索引已关闭');
      if(action==='clear'||action==='disable'||action==='pause'||action==='enable') {
        if(!store&&action!=='enable'&&!existsSync(path))return status();
        open(action==='enable');
        const next={enable:'running',pause:'paused',disable:'disabled',clear:'disabled'}[action];
        failure=undefined;
        if(action==='clear') {
          if(!store.clear())failure='索引已停用，日志清理尚未完成。';
        }
        else store.setMode(next);
        revision++;
        if(action==='pause') {
          if(pending)queue.unshift(pending.id);
          pending=undefined;
        }
        mode=next;
        phase=next==='running'?'scanning':next;
        if(action==='clear'||action==='disable') {
          background.clear();completed.clear();queue=undefined;pending=undefined;
          hydration=0;hydrated=false;lastCommit=undefined;nextFull=0;
        }
        schedule();
        return status();
      }
      throw Error('无效的会话索引操作');
    },
    markDirty(id) {
      if(!id)return;
      onDemand.markDirty(id);
      completed.delete(id);
      if(pending?.id===id)pending=undefined;
      if(queue)queue=[id,...queue.filter(item=>item!==id)];
      else if(hydrated&&nextFull>Date.now())queue=[id];
      schedule();
    },
    invalidate(id) {
      try {store?.invalidate(sha(id));}
      catch {failure='索引清理待重试，仍会核对查询来源。';phase='error';}
      background.retain(id,()=>false);
    },
    async search(text,scope) {
      const current=revision;
      const hits=await (mode==='disabled'?onDemand.search(text,scope):background.search(text,scope,{indexed:true}));
      if(closed||revision!==current||store&&store.mode()!==mode)throw Error('原历史检索范围已变化');
      return hits;
    },
    close() {
      if(closed)return;
      closed=true;
      clearTimeout(timer);
      store?.close();
      background.clear();
      onDemand.clear();
    }
  };
}
