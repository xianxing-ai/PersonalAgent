import path from 'node:path';
import {openConversationMemory} from '@personal-agent/conversation-memory';
import {createContextSummaryPersistence} from '@personal-agent/runtime/application';

/** Opens only on an explicit Harness setting in the trusted Desktop process. */
export function openDesktopContextMemory({userData,namespace,safeStorage,assertCurrent,resolveOwner,readSourceVersion,now=Date.now}) {
  if(!safeStorage.isEncryptionAvailable()||safeStorage.getSelectedStorageBackend?.()==='basic_text')
    throw Error('本机加密不可用，无法启用摘要持久缓存');
  const cipher={
    async encrypt({namespace,purpose,plaintext}){
      return safeStorage.encryptString(JSON.stringify({namespace,purpose,content:Buffer.from(plaintext).toString('base64')}));
    },
    async decrypt({namespace,purpose,ciphertext}){
      const envelope=JSON.parse(safeStorage.decryptString(Buffer.from(ciphertext)));
      if(envelope.namespace!==namespace||envelope.purpose!==purpose||typeof envelope.content!=='string')
        throw Error('摘要缓存加密范围不一致');
      return Buffer.from(envelope.content,'base64');
    }
  };
  const store=openConversationMemory({path:path.join(userData,'context-memory.sqlite'),namespace,cipher});
  function assertOwner(scope,identity) {
    assertCurrent(scope);
    if(resolveOwner(scope)!==identity.conversationId)throw Error('摘要缓存原对话已变化');
  }
  function readSource(scope,identity) {
    assertOwner(scope,identity);
    const state=store.reader.readSourceState(identity.conversationId);
    if(state.sourceDigest===identity.sourceDigest)
      return {conversationId:identity.conversationId,sourceDigest:identity.sourceDigest,generation:state.generation};
  }
  const port=createContextSummaryPersistence({store,readSource,now});
  return {
    persistence:{...port,sourceVersion(scope,conversationId,messages){
      assertOwner(scope,{conversationId});
      return readSourceVersion(conversationId,messages);
    },async read(scope,identity){
      assertOwner(scope,identity);
      if(!readSource(scope,identity)) {
        const {generation}=store.reader.readSourceState(identity.conversationId);
        store.writer.bindSource({...identity,expectedGeneration:generation,indexedAtMs:now()});
        if(generation>0&&!store.writer.purgeInvalidated(identity.conversationId).walCheckpointed)
          throw Error('旧摘要已失效，缓存日志仍需清理');
      }
      return port.read(scope,identity);
    }},
    invalidate(conversationId,reason){
      const {generation,sourceDigest}=store.reader.readSourceState(conversationId);
      if(sourceDigest)store.writer.invalidateSource({conversationId,sourceDigest,generation},reason,now());
      if(!store.writer.purgeInvalidated(conversationId).walCheckpointed)
        throw Error('旧摘要已失效，缓存日志仍需清理');
    },
    close:()=>store.close()
  };
}
