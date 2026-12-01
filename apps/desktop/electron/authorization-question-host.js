import {createHash,randomUUID} from 'node:crypto';
import {ProtocolError,validateToolValue} from '@personal-agent/contracts';
import {detectSecretsInArguments,detectSecretsInText,operationContentConfirmation,operationSummary,requiresContentConfirmation,taskOperationBinding} from './authorization-operation-policy.js';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const UUID_V4=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu;
const denied=()=>{throw new ProtocolError('UNAUTHORIZED','原操作的精确授权已失效，未执行或发送新的资料');};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const key=scope=>JSON.stringify([scope.taskId,scope.runId]);
const requestFields=scope=>({taskId:scope.taskId,proposalId:scope.proposalId,runId:scope.runId,toolName:scope.toolName,
  toolVersion:scope.toolVersion,argumentsDigest:scope.argumentsDigest,deadline:scope.deadline,signal:scope.signal,
  ...(scope.sideEffect!==undefined?{sideEffect:scope.sideEffect}:{})});
const questionFailureReasons=Object.freeze({
  'Host state must be bounded lossless JSON':'state_not_lossless_json',
  'Host state must be lossless JSON':'state_not_lossless_json',
  'Host state must be JSON':'state_not_json',
  'Invalid host state size':'state_size_invalid',
  'Authorization state changed':'state_cas_conflict',
  'Invalid authorization question binding':'invalid_question_binding',
  'Invalid authorization requirement':'invalid_requirement',
  'Invalid trusted task consent scope':'invalid_task_consent',
  '当前对话授权卡不可用，操作未获允许':'question_unavailable',
  '原任务或权限策略已变化，操作未获允许':'question_current_changed',
  'Original question binding is unavailable':'original_binding_unavailable',
  '原授权请求已失效，未执行操作':'question_invalidated',
  '原操作的精确授权已失效，未执行或发送新的资料':'original_scope_changed',
  '不允许自动扩大为完全访问':'sandbox_escalation_denied',
  '授权决定期限已过':'decision_deadline_expired',
  '检测到操作参数中包含疑似密钥、口令或凭据信息，已阻止执行':'credential_in_arguments',
  '检测到操作内容中包含疑似密钥或凭据信息，已阻止自动放行':'secret_in_prepared_content',
  '无法安全校验本次操作参数，未获允许':'unsafe_arguments',
});

/** Enforce declared fields recursively even when an old descriptor permits arbitrary keys. */
function boundedProjection(schema,value,depth=0) {
  if(depth>24)denied();
  const alternatives=schema?.anyOf??schema?.oneOf;
  if(Array.isArray(alternatives)){
    let matched=false;
    for(const alternative of alternatives){try{validateToolValue(alternative,value);boundedProjection(alternative,value,depth+1);matched=true;break;}catch{}}
    if(!matched)denied();return;
  }
  if(schema?.$ref)denied();
  if(value===null||typeof value!=='object')return;
  if(Array.isArray(value)){
    if(!schema?.items||Array.isArray(schema.items))denied();
    for(const item of value)boundedProjection(schema.items,item,depth+1);
    return;
  }
  if(!schema?.properties||Object.keys(value).some(name=>!Object.hasOwn(schema.properties,name)))denied();
  for(const [name,item] of Object.entries(value))boundedProjection(schema.properties[name],item,depth+1);
}

/** Trusted Main adapter. Never receives a profile, task binding or requirement from Renderer. */
export function createDesktopAuthorizationQuestionHost({createQuestions,getApplication,namespace,resolveConversation,
  available,deferWhenUnavailable=false,onUpdate=()=>{},profiles,defaultProfileRef,resolveProfile,describeExecution,describeBrowserClick,canAutoApprove,now=Date.now}) {
  const preparations=new Map(),operations=new Map(),owners=new Map(),batchDerivations=new Map(),projections=new Map();let application,questions,closed=false;
  function stateStore(){
    const current=getApplication();if(closed||!current?.runtime)denied();
    return current.runtime.bindTrustedHostState('desktop-authorization:'+digest(namespace));
  }
  function readResourceGeneration(resourceDigest){
    if(typeof resourceDigest!=='string'||!/^[a-f0-9]{64}$/u.test(resourceDigest))denied();
    const store=stateStore(),stateKey='resource:'+resourceDigest,existing=store.get(stateKey);
    if(existing!==undefined){if(typeof existing?.generation!=='string'||!Number.isSafeInteger(existing.revision))denied();return existing.generation;}
    const generation=randomUUID();
    if(!store.compareAndSet?.(stateKey,undefined,{generation,revision:1}))denied();
    return generation;
  }
  function rotateResourceGeneration(resourceDigest,expectedGeneration){
    if(readResourceGeneration(resourceDigest)!==expectedGeneration)denied();
    const store=stateStore(),stateKey='resource:'+resourceDigest,existing=store.get(stateKey),generation=randomUUID();
    if(existing?.generation!==expectedGeneration||!store.compareAndSet?.(stateKey,existing,{generation,revision:existing.revision+1}))denied();
    questions?.refresh();onUpdate();
    return generation;
  }
  function wrapStateStore(rawStore){
    let cachedState,hasCachedState=false;
    return {
      get(k){
        if(k==='state'&&hasCachedState)return cachedState;
        const value=rawStore.get(k);
        if(k==='state'){cachedState=value;hasCachedState=true;}
        return value;
      },
      ...(typeof rawStore.set==='function'?{
        set(k,value){
          rawStore.set(k,value);
          if(k==='state'){cachedState=value;hasCachedState=true;}
        },
      }:{}),
      ...(typeof rawStore.delete==='function'?{
        delete(k){
          if(k==='state'){hasCachedState=false;cachedState=undefined;}
          return rawStore.delete(k);
        },
      }:{}),
      ...(typeof rawStore.compareAndSet==='function'?{
        compareAndSet(k,expected,next){
          const ok=rawStore.compareAndSet(k,expected,next);
          if(k==='state'){
            if(ok){cachedState=next;hasCachedState=true;}
            else{hasCachedState=false;cachedState=undefined;}
          }
          return ok;
        },
      }:{}),
    };
  }
  function service() {
    const current=getApplication();
    if(closed||!current?.runtime)denied();
    if(current!==application){
      questions?.close();application=current;
      const store=wrapStateStore(current.runtime.bindTrustedHostState('desktop-authorization:'+digest(namespace)));
      questions=createQuestions({store,profiles,
        defaultProfileRef,now,available,deferWhenUnavailable,onChange:onUpdate,resolveProfile,describeExecution,canAutoApprove,
        onPending:info=>{try{preparations.get(key(info))?.onPending?.(info);}catch{}},
        readBinding:request=>{
          const original=current.readAuthorizationQuestionBinding(request);
          if(!original||getApplication()!==current)return undefined;
          if(!owners.has(request.taskId))owners.set(request.taskId,resolveConversation(request.taskId)??original.conversationId);
          return {...original,conversationId:owners.get(request.taskId)};
        },
        readReceiptBinding:request=>{
          const binding=current.readAuthorizationQuestionReceiptBinding(request);
          return binding&&getApplication()===current?{...binding,conversationId:owners.get(request.taskId)??binding.conversationId}:undefined;
        },
        canExecute:request=>{
          try {const task=current.runtime.getTask(request.taskId);
            return getApplication()===current&&task.state==='running'&&!task.cancelRequested;
          }catch{return false;}
        },
        onInvalidated:(binding,state)=>{
          try {if(state==='expired')current.runtime.expirePendingApprovals();
            else current.runtime.invalidatePendingApproval(binding.runId,state==='cancelled'?'cancelled':'stale');
          }catch{/* No approval exists for a metadata-only preparation. No grant is issued. */}
        }});
    }
    return questions;
  }
  function original(scope) {
    const value=getApplication()?.readAuthorizationQuestionInvocation(scope.taskId,scope.runId);
    if(!value||scope.signal?.aborted||Date.parse(scope.deadline)<=now()
      ||['runId','toolName','toolVersion','argumentsDigest'].some(name=>scope[name]!==undefined&&scope[name]!==value[name])
      ||value.deadline!==scope.deadline)denied();
    return {...value,signal:scope.signal};
  }
  function prepare(scope,{requirements=[],assertCurrent=()=>true,taskConsent,decisionDeadline,contentConfirmation,forceAsk,desktopOrdinaryEdit,trustedLocalConfig,onPending}={}) {
    const source=original(scope),identity=key(source),prior=preparations.get(identity);
    if(operations.has(identity))denied();
    const requested=structuredClone(requirements);
    if(prior&&prior.argumentsDigest!==source.argumentsDigest)denied();
    if(prior?.taskConsent&&taskConsent&&!same(prior.taskConsent,taskConsent))denied();
    if(forceAsk!==undefined&&typeof forceAsk!=='boolean')denied();
    if(prior?.forceAsk!==undefined&&forceAsk!==undefined&&prior.forceAsk!==forceAsk)denied();
    if(trustedLocalConfig!==undefined&&typeof trustedLocalConfig!=='boolean')denied();
    if(prior?.trustedLocalConfig!==undefined&&trustedLocalConfig!==undefined&&prior.trustedLocalConfig!==trustedLocalConfig)denied();
    if(onPending!==undefined&&typeof onPending!=='function')denied();
    if(desktopOrdinaryEdit!==undefined&&(!desktopOrdinaryEdit||typeof desktopOrdinaryEdit!=='object'||Array.isArray(desktopOrdinaryEdit)
      ||Object.keys(desktopOrdinaryEdit).some(k=>k!=='windowRef')||!UUID_V4.test(desktopOrdinaryEdit.windowRef)))denied();
    if(prior?.desktopOrdinaryEdit&&desktopOrdinaryEdit&&!same(prior.desktopOrdinaryEdit,desktopOrdinaryEdit))denied();
    if(contentConfirmation&&(typeof contentConfirmation.text!=='string'||!contentConfirmation.text||contentConfirmation.text.length>950_000
      ||contentConfirmation.digest!==digest(contentConfirmation.text)||prior?.contentConfirmation&&!same(prior.contentConfirmation,contentConfirmation)))denied();
    if(decisionDeadline!==undefined&&(!Number.isFinite(Date.parse(decisionDeadline))||Date.parse(decisionDeadline)>Date.parse(source.deadline)))denied();
    const merged=new Map((prior?.requirements??[]).map(item=>[item.requirementId,item]));
    for(const requirement of requested){const old=merged.get(requirement.requirementId);if(old&&!same(old,requirement))denied();merged.set(requirement.requirementId,requirement);}
    const mergedForceAsk=forceAsk??prior?.forceAsk;
    const mergedTrustedLocalConfig=trustedLocalConfig??prior?.trustedLocalConfig;
    const mergedOnPending=prior?.onPending&&onPending?(info=>{prior.onPending(info);onPending(info);}):(onPending??prior?.onPending);
    preparations.set(identity,{...requestFields(source),requirements:[...merged.values()],
      ...((taskConsent??prior?.taskConsent)?{taskConsent:structuredClone(taskConsent??prior.taskConsent)}:{}),
      ...((contentConfirmation??prior?.contentConfirmation)?{contentConfirmation:structuredClone(contentConfirmation??prior.contentConfirmation)}:{}),
      ...((desktopOrdinaryEdit??prior?.desktopOrdinaryEdit)?{desktopOrdinaryEdit:structuredClone(desktopOrdinaryEdit??prior.desktopOrdinaryEdit)}:{}),
      ...(mergedForceAsk===true?{forceAsk:true}:{}),
      ...(mergedTrustedLocalConfig===true?{trustedLocalConfig:true}:{}),
      ...(mergedOnPending?{onPending:mergedOnPending}:{}),
      decisionDeadline:new Date(Math.min(Date.parse(source.deadline),Date.parse(decisionDeadline??source.deadline),
        Date.parse(prior?.decisionDeadline??source.deadline))).toISOString(),
      assertCurrent:()=>assertCurrent()&&(prior?.assertCurrent?.()??true)});
  }
  function isFullAccessAutoContent() {
    const selected=service().sandboxSnapshot().selected;
    return selected.mode==='full-access'
      &&profiles?.some(profile=>(selected.ref?profile.ref===selected.ref:profile.label===selected.label)&&profile.fullAccessAutoContent===true)===true;
  }
  function collectSecretDetection(source,prepared,requireValidArgs) {
    const categories=new Set(),fingerprints=new Set();
    const fromArgs=detectSecretsInArguments(source,{requireValidArgs});
    if(fromArgs){
      for(const item of fromArgs.categories)categories.add(item);
      for(const fp of fromArgs.fingerprints)fingerprints.add(fp);
    }
    const fromPrepared=prepared?.contentConfirmation?detectSecretsInText(prepared.contentConfirmation.text):undefined;
    if(fromPrepared){
      for(const item of fromPrepared.categories)categories.add(item);
      for(const fp of fromPrepared.fingerprints)fingerprints.add(fp);
    }
    return fingerprints.size?{categories:[...categories],fingerprints:[...fingerprints].sort()}:undefined;
  }
  function buildRequest(source,prepared){
    const autoFullContent=isFullAccessAutoContent();
    const secrets=collectSecretDetection(source,prepared,autoFullContent);
    const forceAsk=Boolean(secrets)||prepared?.forceAsk===true;
    const ordinaryEdit=Boolean(prepared?.desktopOrdinaryEdit);
    let contentConfirmation;
    if(!forceAsk&&!autoFullContent&&!ordinaryEdit)contentConfirmation=operationContentConfirmation(source);
    // The main host describes the actual observed element. The model proposal
    // supplies only references and the original exact parameters remain visible.
    const click=!secrets&&['browser.click','browser.prepare'].includes(source.toolName)?describeBrowserClick?.(source):undefined;
    if(click&&contentConfirmation){
      const text=click.detail+'\n\n'+contentConfirmation.text;
      contentConfirmation={text,digest:digest(text)};
    }
    const extraRequirements=prepared?.requirements??[];
    const hasReusableExtra=extraRequirements.some(item=>item.requirementId!=='tool'&&item.ruleBindingDigest);
    const hasNonReusableExtra=extraRequirements.some(item=>item.requirementId!=='tool'&&!item.ruleBindingDigest);
    const canBindRule=!contentConfirmation&&!ordinaryEdit&&!hasNonReusableExtra&&(Boolean(secrets)||hasReusableExtra||source.sideEffect!=='external_write');
    const summary=secrets
      ?`检测到疑似凭据信息（${secrets.categories.join('、')}）：${source.toolName==='computer.desktop.launch_app'||source.toolName.startsWith('browser.')?'此次设备操作包含敏感内容':operationSummary(source)}（确认后可加入白名单）`
      :click?.summary??operationSummary(source);
    const tool={requirementId:'tool',kind:'tool',scopes:[...source.scopes],bindingDigest:digest({taskId:source.taskId,runId:source.runId,
      toolName:source.toolName,toolVersion:source.toolVersion,argumentsDigest:source.argumentsDigest,deadline:source.deadline}),
      ...(canBindRule
        ?{ruleBindingDigest:digest({toolName:source.toolName,toolVersion:source.toolVersion,scopes:[...source.scopes].sort(),
            ...(secrets?{secretFingerprints:secrets.fingerprints}:{})}),
          ...(!secrets&&!forceAsk?{taskBindingDigest:taskOperationBinding(source)}:{})}:{}),
      summary};
    return {...requestFields(source),...(contentConfirmation?{contentConfirmation}:{}),
      ...(forceAsk?{forceAsk:true}:{}),
      ...(prepared?.trustedLocalConfig===true&&!forceAsk?{trustedLocalConfig:true}:{}),
      ...(prepared?.taskConsent&&!forceAsk?{taskConsent:structuredClone(prepared.taskConsent)}:{}),
      requirements:[tool,...extraRequirements.filter(item=>item.requirementId!=='tool')]};
  }
  function withPreparedContent(request,prepared){
    if(!prepared?.contentConfirmation)return request;
    if(request.forceAsk||isFullAccessAutoContent()||prepared?.desktopOrdinaryEdit)return request;
    const text=[request.contentConfirmation?.text,prepared.contentConfirmation.text].filter(Boolean).join('\n\n');
    if(text.length>1_000_000)denied();
    return {...request,contentConfirmation:{digest:digest(text),text}};
  }
  async function requestToolAuthorization(scope) {
    const owner=getApplication(),source=original(scope);let stage='question-service';
    try{
      const identity=key(source),prepared=preparations.get(identity),request=withPreparedContent(buildRequest(source,prepared),prepared);
      const current=()=>getApplication()===application&&(prepared?.assertCurrent?.()??true);
      const api=service();
      stage='original-binding';
      getApplication().bindAuthorizationQuestion(request);
      const expiry=getApplication().runtime.getApproval(source.runId).expiresAt;
      const derived=batchDerivations.get(identity);
      let receipt;
      stage='question-open';
      if(derived&&!request.contentConfirmation){
        if(derived.kind==='intent')getApplication().assertHostIntentQuestionDerivative(derived.parent.request.taskId,source.taskId,derived.operationDigest);
        else getApplication().assertMailReadQuestionPage(derived.parent.request.taskId,source.taskId,derived.batchId);
        const parentConsumer=derived.parent.request.runId+':'+derived.requirementId;
        receipt=api.deriveConsumedResult(derived.parent.receipt,derived.parent.request,derived.requirementId,parentConsumer,request,
          ()=>current()&&derived.assertCurrent());
        getApplication().runtime.saveCheckpoint(source.taskId,'authorization-question-derived:'+source.runId,
          {questionId:receipt.questionId,parentQuestionId:derived.parent.receipt.questionId,requirementId:derived.requirementId,
            ...(derived.kind==='intent'?{operationDigest:derived.operationDigest}:{batchId:derived.batchId}),argumentsDigest:source.argumentsDigest,deadline:source.deadline});
        batchDerivations.delete(identity);
      }else receipt=await api.request(request,current,new Date(Math.min(Date.parse(expiry),
        Date.parse(prepared?.decisionDeadline??expiry))).toISOString());
      if(receipt.decision==='deny')return 'deny';
      stage='tool-requirement';
      api.consume(receipt,request,'tool',source.runId+':tool');
      operations.set(identity,{request,receipt,consumers:new Map([['tool',source.runId+':tool']]),outputSchema:source.outputSchema,
        ...(prepared?.desktopOrdinaryEdit?.windowRef?{desktopOrdinaryEditWindow:prepared.desktopOrdinaryEdit.windowRef}:{})});
      return 'allow_once';
    }catch(error){
      // Runtime may subsequently invalidate the pending approval and report a
      // generic revision conflict. Preserve only the first fixed local cause.
      try{owner.runtime.saveCheckpointOnce(source.taskId,'authorization-question-diagnostic:v1:'+source.runId,{
        version:1,authority:'diagnostic_no_tool_grant',taskId:source.taskId,runId:source.runId,
        toolName:source.toolName,toolVersion:source.toolVersion,argumentsDigest:source.argumentsDigest,deadline:source.deadline,stage,
        code:['INVALID_ARGUMENT','UNAUTHORIZED','REVISION_CONFLICT','UNSUPPORTED_CAPABILITY','NOT_FOUND','TIMEOUT','CANCELLED','RESULT_UNKNOWN','EXTERNAL_FAILURE']
          .includes(error?.code)?error.code:'EXTERNAL_FAILURE',
        reason:error instanceof Error&&Object.hasOwn(questionFailureReasons,error.message)?questionFailureReasons[error.message]:'unclassified_local_failure',
      });}catch{/* Diagnostic storage never replaces the original failure or issues authority. */}
      throw error;
    }
  }
  function operation(scope) {
    const source=original(scope),entry=operations.get(key(source));
    if(!entry||entry.request.argumentsDigest!==source.argumentsDigest||entry.request.deadline!==source.deadline)denied();
    return {source,entry};
  }
  function currentRequirement(scope,requirementId) {
    const existing=operations.get(key(scope)),consumerId=scope.runId+':'+requirementId;
    // A saved continuation has already consumed this exact export. Its final send
    // guard reads the original confirmed result; it must not reopen tool execution.
    if(existing?.consumers.has(requirementId)&&existing.request.requirements.some(item=>item.requirementId===requirementId&&item.kind==='export')
      &&getApplication().runtime.getTask(scope.taskId).state!=='running'
      &&scope.deadline===existing.request.deadline&&!scope.signal?.aborted){
      service().assertConsumedResult(existing.receipt,existing.request,requirementId,consumerId);return true;
    }
    const {source,entry}=operation(scope);
    const task=getApplication().runtime.getTask(source.taskId);
    if(task.state!=='running'||task.cancelRequested)denied();
    if(!entry.consumers.has(requirementId)){
      service().consume(entry.receipt,entry.request,requirementId,consumerId);entry.consumers.set(requirementId,consumerId);
    }
    service().assertRequirement(entry.receipt,entry.request,requirementId,consumerId);return true;
  }
  function prepareExport(scope,{summary,scopes=['model:export'],bindingDigest,ruleBindingDigest,requirementId='export',projectionSchema,assertCurrent=()=>true}={}) {
    const source=original(scope),schema=projectionSchema??source.outputSchema;
    const projectionDigest=digest(schema);
    const destination=getApplication().readAuthorizationQuestionDestination?.(source.taskId);
    if(typeof destination!=='string')denied();
    const projectionKey=key(source)+':'+requirementId,prior=projections.get(projectionKey);
    if(prior&&digest(prior)!==projectionDigest)denied();
    projections.set(projectionKey,structuredClone(schema));
    prepare(source,{requirements:[{requirementId,kind:'export',scopes,
      bindingDigest:bindingDigest??digest({taskId:source.taskId,runId:source.runId,argumentsDigest:source.argumentsDigest,projectionDigest}),
      ...(ruleBindingDigest?{ruleBindingDigest:digest({ruleBindingDigest,destination,projectionDigest})}:{}),
      summary:summary??`向本任务选定的 AgentArts 模型发送 ${source.toolName} 已声明字段的结果（最多 960 KiB），不含额外字段或凭据`} ],
      assertCurrent:()=>assertCurrent()&&getApplication().readAuthorizationQuestionDestination(source.taskId)===destination});
  }
  function authorizeExport(scope,result,requirementId='export') {
    const {source,entry}=operation(scope);
    const schema=projections.get(key(source)+':'+requirementId)??entry.outputSchema;
    validateToolValue(schema,result);boundedProjection(schema,result);
    if(Buffer.byteLength(JSON.stringify(result),'utf8')>960*1024)denied();
    currentRequirement(source,requirementId);
    const resultDigest=digest(result);
    const prior=entry.resultDigests??new Map();
    if(prior.has(requirementId)&&prior.get(requirementId)!==resultDigest)denied();prior.set(requirementId,resultDigest);entry.resultDigests=prior;
    saveExportLease(source,entry,schema,resultDigest,requirementId);
    // A precise result hash supplements the bounded preflight rule. It grants no tool use.
    return {taskId:source.taskId,runId:source.runId,argumentsDigest:source.argumentsDigest,resultDigest,deadline:source.deadline};
  }
  function saveExportLease(scope,entry,schema,resultDigest,requirementId){
    const runtime=getApplication().runtime,name='authorization-question-export:'+scope.runId+':'+requirementId;
    const lease={questionId:entry.receipt.questionId,revision:entry.receipt.revision,leaseRef:entry.receipt.receiptRef,resultDigest,
      schemaDigest:digest(schema),policyVersion:'desktop-declared-fields-v1',stage:requirementId,deadline:scope.deadline};
    if(runtime.saveCheckpointOnce(scope.taskId,name,lease)===false&&!same(runtime.loadCheckpoint(scope.taskId,name),lease))denied();
  }
  function readExecutionPolicy(scope){
    const {entry}=operation(scope);return service().executionProfile(entry.receipt,entry.request);
  }
  function assertConsumedResult(scope,requirementId){
    const entry=operations.get(key(scope)),consumerId=scope.runId+':'+requirementId;
    if(!entry||entry.request.taskId!==scope.taskId||entry.request.deadline!==scope.deadline)denied();
    service().assertConsumedResult(entry.receipt,entry.request,requirementId,consumerId);return true;
  }
  function readConsumedOperation(scope){
    if(!scope||!scope.signal||scope.signal.aborted||!Number.isFinite(Date.parse(scope.deadline))||now()>=Date.parse(scope.deadline))denied();
    assertConsumedResult(scope,'tool');
    const entry=operations.get(key(scope));
    const {signal,...request}=entry.request;
    if(signal?.aborted)denied();
    const copy=structuredClone({request,receipt:entry.receipt});
    const freeze=value=>{if(value&&typeof value==='object'){for(const item of Object.values(value))freeze(item);Object.freeze(value);}};
    freeze(copy);
    return Object.freeze({request:Object.freeze({...copy.request,signal}),receipt:copy.receipt});
  }
  function authorizeConsumedExport(scope,result,requirementId='export'){
    if(getApplication()?.runtime.getTask(scope.taskId).state==='running')return authorizeExport(scope,result,requirementId);
    const entry=operations.get(key(scope));if(!entry||scope.signal?.aborted||entry.request.deadline!==scope.deadline)denied();
    const schema=projections.get(key(scope)+':'+requirementId)??entry.outputSchema;
    validateToolValue(schema,result);boundedProjection(schema,result);
    if(Buffer.byteLength(JSON.stringify(result),'utf8')>960*1024)denied();
    const consumerId=scope.runId+':'+requirementId;
    if(!entry.consumers.has(requirementId)){
      service().consumeConfirmedExport(entry.receipt,entry.request,requirementId,consumerId);entry.consumers.set(requirementId,consumerId);
    }
    service().assertConsumedResult(entry.receipt,entry.request,requirementId,consumerId);
    const resultDigest=digest(result),previous=entry.confirmedResultDigests??new Map();
    if(entry.resultDigests?.has(requirementId)&&entry.resultDigests.get(requirementId)!==resultDigest)denied();
    if(previous.has(requirementId)&&previous.get(requirementId)!==resultDigest)denied();previous.set(requirementId,resultDigest);
    entry.confirmedResultDigests=previous;
    saveExportLease(scope,entry,schema,resultDigest,requirementId);
    return {taskId:scope.taskId,runId:scope.runId,argumentsDigest:entry.request.argumentsDigest,resultDigest,deadline:scope.deadline};
  }
  function deriveMailBatch(parentScope,nextScope,{batchId,requirementId,assertCurrent}){
    if(typeof assertCurrent!=='function'||!assertCurrent())denied();
    assertConsumedResult(parentScope,requirementId);
    const parent=operations.get(key(parentScope)),source=original(nextScope);
    if(parent.request.toolName!=='mail.inbox'||source.toolName!=='mail.inbox')denied();
    getApplication().assertMailReadQuestionPage(parent.request.taskId,source.taskId,batchId);
    batchDerivations.set(key(source),{parent,batchId,requirementId,assertCurrent});return true;
  }
  function deriveHostIntent(parentScope,nextScope,{operationDigest,assertCurrent}){
    if(typeof assertCurrent!=='function'||!assertCurrent())denied();
    const parent=operations.get(key(parentScope));if(!parent)return false; // A restarted host asks a fresh card; it never revives old in-memory authority.
    assertConsumedResult(parentScope,'intent');
    const source=original(nextScope);
    getApplication().assertHostIntentQuestionDerivative(parent.request.taskId,source.taskId,operationDigest);
    batchDerivations.set(key(source),{kind:'intent',parent,operationDigest,requirementId:'intent',assertCurrent});return true;
  }
  function hasPending(runId){
    const current=getApplication();if(closed||!current?.runtime)return false;
    if(service().hasPending(runId))return true;
    // Runtime marks ownership before asynchronous native preparation. That
    // interval must never expose the same operation through legacy approval.
    try{
      const approval=current.runtime.getApproval(runId);
      if(approval.state!=='pending')return false;
      const active=current.runtime.loadCheckpoint?.(approval.taskId,'authorization-question-active:'+runId);
      if(active?.state!=='pending')return false;
      const invocation=current.readAuthorizationQuestionInvocation(approval.taskId,runId);
      return Boolean(invocation&&invocation.argumentsDigest===active.argumentsDigest);
    }catch(error){if(error?.code==='NOT_FOUND')return false;throw error;}
  }
  function readOrdinaryEditWindow(scope){
    if(closed||!scope||typeof scope.taskId!=='string'||typeof scope.runId!=='string')return undefined;
    const entry=operations.get(key(scope));
    if(!entry?.desktopOrdinaryEditWindow)return undefined;
    const application=getApplication();
    const currentInvocation=application?.readAuthorizationQuestionInvocation?.(scope.taskId,scope.runId);
    if(!currentInvocation||currentInvocation.argumentsDigest!==entry.request.argumentsDigest||currentInvocation.deadline!==entry.request.deadline)return undefined;
    try{
      service().assertRequirement(entry.receipt,entry.request,'tool',scope.runId+':tool');
    }catch{return undefined;}
    return entry.desktopOrdinaryEditWindow;
  }
  return {
    requiresAuthorization:scope=>preparations.has(key(scope))||requiresContentConfirmation(scope),
    requiresNativeForAuthorization:scope=>preparations.get(key(scope))?.taskConsent?.requiresNative===true,
    prepare,prepareExport,requestToolAuthorization,currentRequirement,authorizeExport,authorizeConsumedExport,assertConsumedResult,readConsumedOperation,deriveMailBatch,deriveHostIntent,readExecutionPolicy,readOrdinaryEditWindow,
    readResourceGeneration,rotateResourceGeneration,
    request:(request,current)=>service().request(request,current),
    consume:(...args)=>service().consume(...args),assertRequirement:(...args)=>service().assertRequirement(...args),
    respond:(input,conversationId)=>service().respond(input,conversationId),
    snapshot:conversationId=>closed||!getApplication()?.runtime?[]:service().snapshot(conversationId),
    refresh:()=>service().refresh(),
    hasPending,
    asksEveryOperation:()=>{
      if(closed||!getApplication()?.runtime)return false;
      const selected=service().sandboxSnapshot().selected;
      return selected.mode==='read-only'&&!profiles?.some(profile=>(selected.ref?profile.ref===selected.ref:profile.label===selected.label)&&profile.lowRiskAuto===true);
    },
    automaticallyApproves:()=>!closed&&Boolean(getApplication()?.runtime)&&service().sandboxSnapshot().selected.mode==='full-access',
    sandboxSnapshot:()=>service().sandboxSnapshot(),selectSandbox:input=>service().selectSandbox(input),revokeRule:input=>service().revokeRule(input),
    close(){closed=true;questions?.close();preparations.clear();operations.clear();owners.clear();batchDerivations.clear();projections.clear();},
  };
}
