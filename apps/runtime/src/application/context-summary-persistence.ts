import {ProtocolError} from '@personal-agent/contracts';
import type {ConversationMemoryStore,ConversationSourceBinding} from '@personal-agent/conversation-memory';
import type {ContextCompactionScope,ContextSummaryIdentity,ContextSummaryPersistence} from './context-compaction.js';

export function createContextSummaryPersistence(options: {
  store: Pick<ConversationMemoryStore, 'reader' | 'writer'>;
  /** Binds the live original history and authority to the requested source digest. */
  readSource(scope:ContextCompactionScope,identity:ContextSummaryIdentity):ConversationSourceBinding|undefined;
  now?:()=>number;
}): ContextSummaryPersistence {
  const now=options.now??Date.now;
  const current=(scope:ContextCompactionScope,identity:ContextSummaryIdentity)=>{
    if(scope.signal.aborted)throw new ProtocolError('CANCELLED','Conversation compaction cancelled');
    if(!(now()<Date.parse(scope.deadline)))throw new ProtocolError('TIMEOUT','Conversation compaction expired');
    const source=options.readSource(scope,identity);
    if(!source||source.conversationId!==identity.conversationId||source.sourceDigest!==identity.sourceDigest
      ||!options.store.reader.isCurrent(source))
      throw new ProtocolError('REVISION_CONFLICT','Persistent conversation summary source changed');
    return source;
  };
  return {
    async read(scope,identity) {
      const source=current(scope,identity);
      const segments=await options.store.reader.readSummary(source,identity.key);
      if(current(scope,identity).generation!==source.generation)
        throw new ProtocolError('REVISION_CONFLICT','Persistent conversation summary source changed');
      return segments;
    },
    async save(scope,identity,segments,assertOriginalSource) {
      const source=current(scope,identity);
      await options.store.writer.saveDerivedSummary(source,identity.key,segments,now(),()=>{
        assertOriginalSource();
        if(current(scope,identity).generation!==source.generation)
          throw new ProtocolError('REVISION_CONFLICT','Persistent conversation summary source changed');
      });
      if(current(scope,identity).generation!==source.generation)
        throw new ProtocolError('REVISION_CONFLICT','Persistent conversation summary source changed');
    },
    assertCurrent(scope,identity){current(scope,identity);}
  };
}
