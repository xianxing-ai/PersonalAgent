import {createHash,randomUUID} from 'node:crypto';
import {ProtocolError} from '@personal-agent/contracts';

export const AUTHORIZATION_INTENT_TOOL='desktop.authorization.intent';
export const AUTHORIZATION_INTENT_ACTIONS=Object.freeze([
  'memory.save','memory.erase','memory.withdraw','memory.consume','experience.activate',
  'skill.install','skill.enable','skill.uninstall','skill.run','plugin.install','plugin.enable','plugin.uninstall','reference.catalog','reference.source',
  'knowledge.session','knowledge.configure','knowledge.read','knowledge.catalog','workflow.enable','workflow.delete','facts.erase','feeds.classify',
  'mail.review.configure','computer.observation.configure','computer.observation.export','browser.source','model.egress','model.egress.secret','model.egress.pii',
  'remoteMcp.configure','knowledge.pair','voice.capture','developer.export','harness.export','workflow.export','goal.plan.execute',
]);
export const REVERSIBLE_UI_CONFIG_ACTIONS=Object.freeze([
  'memory.save','experience.activate','skill.enable','plugin.enable','reference.catalog',
  'knowledge.configure','knowledge.pair','knowledge.catalog','workflow.enable','feeds.classify',
  'mail.review.configure','computer.observation.configure','remoteMcp.configure',
]);
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const denied=()=>{throw new ProtocolError('UNAUTHORIZED','原授权操作已失效');};

/** Compatibility adapter for existing trusted callbacks without a business task.
 * Its Runtime task records a decision only; never an executed save/delete/install. */
export function createDesktopAuthorizationIntentHost({getApplication,question,openConversation,now=Date.now}) {
  const pending=new Map();let closed=false;
  const descriptor={name:AUTHORIZATION_INTENT_TOOL,version:'1.0.0',sideEffect:'read',requiredScopes:['desktop:authorization'],
    idempotencySupport:false,recoverySupport:false,requiresPresence:false,
    inputSchema:{type:'object',additionalProperties:false,required:['action','payloadDigest','scopeDigest'],properties:{
      action:{enum:[...AUTHORIZATION_INTENT_ACTIONS]},payloadDigest:{type:'string',pattern:'^[a-f0-9]{64}$'},scopeDigest:{type:'string',pattern:'^[a-f0-9]{64}$'}}},
    outputSchema:{type:'object',additionalProperties:false,required:['decisionRecorded'],properties:{decisionRecorded:{const:true}}}};
  function original(scope){
    const application=getApplication(),readback=application?.readHostToolTask(scope.taskId),entry=pending.get(readback?.commandId);
    // submitHostToolTask may enter its worker before returning the task to this adapter.
    // The persisted command ID, not an untrusted caller, binds that first observation.
    if(entry&&entry.taskId===undefined)entry.taskId=scope.taskId;
    if(closed||!entry||entry.application!==application||entry.taskId!==scope.taskId||entry.deadline!==scope.deadline
      ||entry.signal.aborted||scope.signal.aborted||now()>=Date.parse(entry.deadline)||!entry.current())denied();
    const saved=application.readAuthorizationQuestionInvocation(scope.taskId,scope.runId);
    if(!saved||saved.toolName!==AUTHORIZATION_INTENT_TOOL||digest(saved.arguments)!==digest(entry.arguments))denied();
    if(entry.operation)application.runtime.saveCheckpointOnce(scope.taskId,'desktop-authorization-operation',
      {ownerTaskId:entry.operation.taskId,operationDigest:entry.operation.digest,deadline:entry.deadline});
    return entry;
  }
  /** A confirmed decision reference is evidence only, never a fresh permission. */
  function readConfirmedDecision(reference){
    try{
      if(closed||!reference||Object.keys(reference).sort().join(',')!=='action,commandId,deadline,payloadDigest,runId,scopeDigest,taskId')return;
      const application=getApplication(),read=application?.readHostToolTask(reference.taskId);
      const invocation=application?.readAuthorizationQuestionInvocation(reference.taskId,reference.runId,true);
      if(!read||read.commandId!==reference.commandId||read.toolName!==descriptor.name||read.toolVersion!==descriptor.version
        ||read.task.state!=='succeeded'||read.confirmed?.runId!==reference.runId
        ||digest(read.confirmed.result)!==digest({decisionRecorded:true})||!read.confirmed.evidenceRefs.includes(reference.runId)
        ||!invocation||invocation.toolName!==descriptor.name||invocation.toolVersion!==descriptor.version||invocation.deadline!==reference.deadline
        ||digest(invocation.arguments)!==digest({action:reference.action,payloadDigest:reference.payloadDigest,scopeDigest:reference.scopeDigest}))return;
      return Object.freeze(structuredClone(reference));
    }catch{return undefined;}
  }
  return {
    readConfirmedDecision,
    readEgressReview(taskId){
      const entry=[...pending.values()].find(item=>item.taskId===taskId&&item.egressReview);
      if(closed||!entry||entry.application!==getApplication()||entry.signal.aborted||now()>=Date.parse(entry.deadline))return;
      return entry.egressReview;
    },
    readIntentConversation(taskId){
      const entry=[...pending.values()].find(item=>item.taskId===taskId);
      if(closed||!entry||entry.application!==getApplication()||entry.signal.aborted||now()>=Date.parse(entry.deadline))return;
      return entry.egressReview?.conversationId??entry.assistantConversation??entry.conversationId;
    },
    tool:{descriptor,async execute(input,context){
      const entry=original(context);
      if(digest(input)!==digest(entry.arguments)||entry.executed)denied();
      question.currentRequirement(context,'intent');entry.executed=true;
      return {decisionRecorded:true};
    }},
    prepareQuestion(scope){
      if(scope.toolName!==AUTHORIZATION_INTENT_TOOL)return;
      const entry=original(scope);
      const reuseTask=!entry.forceAsk&&entry.egressReview?.allowTaskReuse===true
        &&typeof entry.egressReview.ownerTaskId==='string'&&entry.egressReview.ownerTaskId.length>0
        &&typeof entry.egressReview.destination==='string'&&entry.egressReview.destination.length>0;
      question.prepare(scope,{requirements:[{requirementId:'intent',kind:entry.egressReview?'export':'tool',scopes:[entry.action],
        bindingDigest:digest({taskId:scope.taskId,runId:scope.runId,argumentsDigest:scope.argumentsDigest,scopeDigest:entry.arguments.scopeDigest}),
        ruleBindingDigest:digest({action:entry.action,scopeDigest:entry.arguments.scopeDigest}),summary:entry.summary}],
        ...(entry.forceAsk?{forceAsk:true}:{}),
        ...(!entry.forceAsk&&!entry.egressReview&&REVERSIBLE_UI_CONFIG_ACTIONS.includes(entry.action)?{trustedLocalConfig:true}:{}),
        ...(!entry.egressReview&&!entry.assistantConversation?{onPending:info=>openConversation(info)}:{}),
        ...(entry.forceAsk?{}
          :reuseTask
            ?{taskConsent:{taskId:entry.egressReview.ownerTaskId,bindingDigest:digest({action:entry.action,taskId:entry.egressReview.ownerTaskId,destination:entry.egressReview.destination,...(entry.egressReview.consentScope?{consentScope:entry.egressReview.consentScope}:{})}),summary:entry.summary,mode:'read-only'}}
            :entry.egressReview?{contentConfirmation:{digest:digest(entry.summary),text:entry.summary}}:{}),
        ...(entry.decisionDeadline?{decisionDeadline:entry.decisionDeadline}:{}),assertCurrent:()=>entry.current()});
      if(entry.parent)question.deriveHostIntent(entry.parent,scope,{operationDigest:entry.operation.digest,assertCurrent:()=>entry.current()});
    },
    async request({action,payload,scope,summary,conversationId,forceAsk=false,deadline=new Date(now()+180000).toISOString(),signal=new AbortController().signal,isCurrent,operation,onError,onConfirmed,egressReview}){
      if(closed||!AUTHORIZATION_INTENT_ACTIONS.includes(action)||typeof isCurrent!=='function'||!isCurrent()
        ||conversationId!==undefined&&(typeof conversationId!=='string'||!conversationId.trim())
        ||signal.aborted||!Number.isFinite(Date.parse(deadline))||now()>=Date.parse(deadline)||typeof summary!=='string'||summary.length>512)return false;
      const application=getApplication();if(!application?.submitHostToolTask)return false;
      const isEgressAction=action==='model.egress'||action==='model.egress.secret'||action==='model.egress.pii';
      if(isEgressAction&&(!egressReview?.conversationId||typeof egressReview.payload!=='string'||!egressReview.payload))return false;
      const payloadDigest=digest(payload),scopeDigest=digest(scope),args={action,payloadDigest,scopeDigest};
      if(operation&&(!['developer.export','harness.export'].includes(action)||typeof operation.taskId!=='string'
        ||!/^[a-f0-9]{64}$/u.test(operation.digest)))return false;
      const operationKey=operation?'authorization-export-decision:'+digest([action,scopeDigest,operation.digest]):undefined;
      const parent=operationKey?application.runtime.loadCheckpoint(operation.taskId,operationKey):undefined;
      const commandId='desktop-authorization-'+randomUUID();
      const current=()=>getApplication()===application&&!signal.aborted&&now()<Date.parse(deadline)
        &&isCurrent()&&digest(payload)===payloadDigest&&digest(scope)===scopeDigest;
      const entry={application,action,arguments:args,summary,...(conversationId?{conversationId}:{}),forceAsk:forceAsk===true,deadline,signal,current,executed:false,taskId:undefined,operation,parent,
        egressReview:isEgressAction?Object.freeze({...egressReview}):undefined,
        assistantConversation:action==='browser.source'&&typeof scope?.taskId==='string'?application.readAssistantToolConversation?.(scope.taskId):undefined};
      if(action==='harness.export')entry.decisionDeadline=new Date(Math.min(Date.parse(deadline),now()+180000)).toISOString();
      pending.set(commandId,entry);
      try{
        const prepared=application.submitHostToolTask({commandId,toolName:descriptor.name,toolVersion:descriptor.version,arguments:args,deadline});
        entry.taskId=prepared.task.taskId;
        const abort=()=>{try{application.runtime.requestCancel(entry.taskId,'原授权操作已取消');}catch{}};
        signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
        try{await application.waitForHostToolTask(entry.taskId);}finally{signal.removeEventListener('abort',abort);}
        const result=application.readHostToolTask(entry.taskId);
        const allowed=current()&&entry.executed&&result.task.state==='succeeded'&&result.confirmed?.result?.decisionRecorded===true;
        if(!allowed&&result.task.error)onError?.(result.task.error);
        if(allowed&&operationKey)application.runtime.saveCheckpoint(operation.taskId,operationKey,
          {taskId:entry.taskId,runId:'host-tool-'+entry.taskId,deadline,signal:undefined});
        if(allowed&&onConfirmed){
          const reference={taskId:entry.taskId,runId:'host-tool-'+entry.taskId,commandId,action,payloadDigest,scopeDigest,deadline};
          const confirmed=readConfirmedDecision(reference);if(!confirmed)return false;
          await onConfirmed(confirmed);
          if(!current()||!readConfirmedDecision(reference))return false;
        }
        return allowed;
      }catch(error){onError?.(error);return false;}finally{pending.delete(commandId);}
    },
    close(){closed=true;pending.clear();},
  };
}
