import {createHash} from 'node:crypto';
import {ProtocolError, validateToolValue} from '@personal-agent/contracts';
import {toolArgumentsDigest} from '@personal-agent/tool-gateway';
import {computerControlFailure} from './computer-control-errors.js';
import {skippedNotepadAttempt} from './reconciliation-conflict.js';

const REQUEST_TOOL = 'computer.request_access';
const LAUNCH_TOOL = 'computer.desktop.launch_app';
const LAUNCHABLE_APPS = new Set(['notepad', 'calculator', 'mspaint', 'explorer']);
const LEGACY_PRESENCE_MISS = 'windows-desktop-presence-miss:v1';
const PRESENCE_MISS_PREFIX = 'windows-desktop-presence-miss:v2:';
const PRESENCE_RECONFIRMED_PREFIX = 'windows-desktop-presence-reconfirmed:v2:';
const REQUEST_SCOPE = 'computer:desktop:request';
const VERSION = '1.0.0';
const RUN = /^[A-Za-z0-9_-]{1,128}$/;
const runRef=value=>typeof value==='string'&&RUN.test(value);
const STEP_ID = /^(?:action:[a-f0-9]{24}|run:[A-Za-z0-9_-]{1,128})$/;
const stepMissId = (reviewAction, runId) => reviewAction
  ? 'action:' + createHash('sha256').update(reviewAction).digest('hex').slice(0, 24)
  : 'run:' + runId;
const SHA = /^[a-f0-9]{64}$/;
const controlName = name => /^computer\.desktop\.[a-z_]+$/.test(name);
const requestOutput = {type:'object',properties:{state:{enum:['presence_confirmed','policy_allowed','not_present']},expiresAt:{type:'string'},
  skippedAction:{type:'string',maxLength:120},authorizationGranted:{const:false}},required:['state','authorizationGranted'],additionalProperties:false};
const fail = (code, message) => {throw new ProtocolError(code, message);};

/** Trusted Desktop lifecycle around the public native/compatibility provider. Runtime remains
 * the only owner of tasks, authorization, execution records and unknown results. */
export function createDesktopWindowsControlHost({createControlHost, pythonExecutable,
  registerConfirmation, presenceHost, allowObservationExport = false, isFullAccess = () => false, verifyTarget,
  onUpdate = () => {}, now = Date.now, providerOptions = {},readObservationExportPreference,readPolicyBinding,readTaskBinding} = {}) {
  let application, closed = false, waiting,enabled=true;
  // Opaque navigation anchors only. Runtime records/checkpoints remain the source of truth.
  let recovery,lastAttempt,lastRecoveryScan;
  let exportChoice=allowObservationExport;
  const lifecycle = new AbortController();
  const leases = new Map();
  const leaseSources = new Map();
  const missedSteps = new Map();
  // Process-local renewal eligibility is rooted in a successful original request_access run.
  // It is not a Policy grant, target extension or permission for a new task.
  const policyPresenceSeeds = new Map();
  const fullAccess=()=>{try{return typeof isFullAccess==='function'&&isFullAccess()===true;}catch{return false;}};
  const observationExportAllowed=()=>{
    let choice;try{choice=readObservationExportPreference?.();}catch{return false;}
    return enabled&&(choice===false?false:choice===true||exportChoice===true||fullAccess());
  };
  let state = {state:'unavailable',available:false,waitingConfirmation:false,
    reason:'电脑组件尚未准备，或当前设备不可用。'};
  const publish = change => {state={...state,...change};onUpdate();};
  function active({signal, deadline}) {
    if(closed || signal?.aborted)fail('CANCELLED','电脑控制请求已取消');
    if(!Number.isFinite(Date.parse(deadline)) || now()>=Date.parse(deadline))fail('TIMEOUT','电脑控制请求已过期');
  }
  const policyBinding=()=>{try{const value=readPolicyBinding?.();return typeof value==='string'&&value.length>0&&value.length<=2048?value:undefined;}catch{return;}};
  const taskBinding=taskId=>{
    try {
      const value=typeof readTaskBinding==='function'?readTaskBinding(taskId)
        :typeof application?.readToolConversation==='function'?application.readToolConversation(taskId)
          :application?.runtime.getTask(taskId).conversationId;
      return typeof value==='string'&&value.length>0?value:undefined;
    }catch{return;}
  };
  function revokePolicyPresence(taskId){policyPresenceSeeds.delete(taskId);leases.delete(taskId);leaseSources.delete(taskId);}
  function policySeed(context) {
    if(!application?.runtime||!fullAccess()||!runRef(context.taskId)||!runRef(context.runId)
      ||!context.authorizationRef||!context.scopes?.includes(REQUEST_SCOPE))return;
    const binding=policyBinding(),conversation=taskBinding(context.taskId);if(!binding||!conversation)return;
    const runtime=application.runtime,task=runtime.getTask(context.taskId);
    const run=runtime.readToolExecutions(context.taskId).find(item=>item.evidenceId===context.runId);
    if(task.taskId!==context.taskId||task.state!=='running'||task.cancelRequested
      ||runtime.loadCheckpoint(context.taskId,'application-deadline')!==context.deadline
      ||run?.taskId!==context.taskId||run.toolName!==REQUEST_TOOL||run.toolVersion!==VERSION
      ||run.policyDecision!=='allow'||run.executionStarted!==true||!['started','confirmed'].includes(run.state)
      ||!SHA.test(run.inputDigest)||!runtime.matchesToolExecutionInput(run,{arguments:{},scopeRef:context.authorizationRef}))return;
    return {taskId:context.taskId,requestRunId:context.runId,authorizationRef:context.authorizationRef,
      inputDigest:run.inputDigest,deadline:context.deadline,policyBinding:binding,conversationBinding:conversation};
  }
  function assertPolicySeed(seed,context,confirmed=true) {
    active(context);
    if(!seed||context.taskId!==seed.taskId||context.deadline!==seed.deadline||!fullAccess()
      ||policyBinding()!==seed.policyBinding||taskBinding(seed.taskId)!==seed.conversationBinding
      ||leaseSources.get(seed.taskId)!=='full-access-policy'||!state.available||state.state==='blocked'
      ||provider?.health().state!=='ready')fail('UNAUTHORIZED','本次完全访问续期不匹配原任务、会话或策略版本');
    const runtime=application.runtime,task=runtime.getTask(seed.taskId);
    const run=runtime.readToolExecutions(seed.taskId).find(item=>item.evidenceId===seed.requestRunId);
    if(task.taskId!==seed.taskId||task.state!=='running'||task.cancelRequested
      ||runtime.loadCheckpoint(seed.taskId,'application-deadline')!==seed.deadline
      ||run?.taskId!==seed.taskId||run.toolName!==REQUEST_TOOL||run.toolVersion!==VERSION
      ||run.inputDigest!==seed.inputDigest||run.policyDecision!=='allow'||run.executionStarted!==true
      ||!(run.state==='confirmed'||!confirmed&&run.state==='started')
      ||!runtime.matchesToolExecutionInput(run,{arguments:{},scopeRef:seed.authorizationRef}))
      fail('UNAUTHORIZED','原电脑访问请求尚未确认或已经失效');
  }
  async function refreshPolicyPresence(context) {
    const seed=policyPresenceSeeds.get(context?.taskId);
    try {
      assertPolicySeed(seed,context);
      let expiresAt=Math.min(now()+30000,Date.parse(seed.deadline));
      if(presenceHost) {
        // requestPresence issues a fresh policy receipt; preparePresence may return the old near-expiry lease.
        const receipt=await presenceHost.requestPresence({...context,signal:AbortSignal.any([context.signal,lifecycle.signal])});
        assertPolicySeed(seed,context);
        const expiry=Date.parse(receipt?.expiresAt);
        if(receipt?.taskId!==seed.taskId||receipt.source!=='full-access-policy'||!Number.isFinite(expiry)||expiry<=now()
          ||presenceHost.isUserPresent(seed.taskId)!==true)fail('UNAUTHORIZED','新的本机策略回执未获确认');
        expiresAt=Math.min(expiresAt,expiry);
      }
      assertPolicySeed(seed,context);
      leases.set(seed.taskId,expiresAt);leaseSources.set(seed.taskId,'full-access-policy');
      publish({state:'ready',waitingConfirmation:false,reason:'当前完全访问策略已核对原任务；每个工具仍需原参数授权与目标校验。'});
      return {taskId:seed.taskId,source:'full-access-policy',expiresAt:new Date(expiresAt).toISOString()};
    }catch(error){if(context?.taskId&&(seed||leaseSources.get(context.taskId)==='full-access-policy'))revokePolicyPresence(context.taskId);throw error;}
  }
  async function prepareToolPresence(context) {
    active(context);
    // Only an original confirmed request_access can renew policy presence. A valid
    // browser/F9 receipt needs no renewal and must not be rejected for lacking that seed.
    if(policyPresenceSeeds.has(context.taskId))return refreshPolicyPresence(context);
    const task=application?.runtime.getTask(context.taskId);
    if(!task||task.state!=='running'||task.cancelRequested
      ||application.runtime.loadCheckpoint(context.taskId,'application-deadline')!==context.deadline
      ||!state.available||provider?.health().state!=='ready'||!hasPresence(context.taskId))
      fail('UNAUTHORIZED','本机访问凭证缺失或已过期，请先调用 computer.request_access 并按当前任务完成本机确认');
    return {taskId:context.taskId,source:leaseSources.get(context.taskId),expiresAt:new Date(leases.get(context.taskId)).toISOString()};
  }
  function recoveryFromRun(task,run,includeStarted=false) {
    if(!task||!runRef(task.taskId)||!run||run.taskId!==task.taskId||!runRef(run.evidenceId)
      ||!controlName(run.toolName)||run.toolName==='computer.desktop.suggest_control'||run.toolVersion!==VERSION||run.policyDecision!=='allow'||run.executionStarted!==true
      ||!SHA.test(run.inputDigest)
      ||!(run.state==='unknown'||run.state==='started'&&(includeStarted||task.state==='waiting_reconciliation')))return;
    if (skippedNotepadAttempt(application.runtime,run)) return;
    return {taskId:task.taskId,runId:run.evidenceId,inputDigest:run.inputDigest};
  }
  function readRecovery(reference,includeStarted) {
    if(!reference||!application?.runtime)return;
    try {
      const task=application.runtime.getTask(reference.taskId);
      const run=application.runtime.readToolExecutions(reference.taskId).find(item=>item.evidenceId===reference.runId);
      if(run?.inputDigest!==reference.inputDigest)return;
      return recoveryFromRun(task,run,includeStarted);
    }catch{return;}
  }
  function scanRecovery(includeStarted=false,force=false) {
    const runtime=application?.runtime;if(!runtime)return;
    let beforeSequence,scanKey;
    do {
      const page=runtime.listTasks({limit:100,...(beforeSequence===undefined?{}:{beforeSequence})});
      if(!page||!Array.isArray(page.items))return;
      if(beforeSequence===undefined&&Number.isSafeInteger(page.snapshotSequence)) {
        scanKey=JSON.stringify([page.snapshotSequence,includeStarted]);
        if(!force&&scanKey===lastRecoveryScan)return;
      }
      for(const listed of page.items) {
        if(!runRef(listed?.taskId))continue;
        const task=runtime.getTask(listed.taskId);
        // No active-task/state filter: a settled or restarted original unknown still owns its identity.
        const found=runtime.readToolExecutions(listed.taskId).map(run=>recoveryFromRun(task,run,includeStarted)).find(Boolean);
        if(found)return found;
      }
      const next=page.nextBeforeSequence;
      if(next!==undefined&&(!Number.isSafeInteger(next)||next<0||beforeSequence!==undefined&&next>=beforeSequence))return;
      beforeSequence=next;
    }while(beforeSequence!==undefined);
    lastRecoveryScan=scanKey;
  }
  function currentRecovery(includeStarted=false,discover=false) {
    recovery=readRecovery(recovery,includeStarted)??readRecovery(lastAttempt,includeStarted);
    if(!recovery&&discover)try{recovery=scanRecovery(includeStarted);}catch{/* Never guess a task from a UI request or provider error. */}
    return recovery;
  }
  function hasPresence(taskId) {
    if(closed || !enabled || typeof taskId!=='string')return false;
    const seed=policyPresenceSeeds.get(taskId);
    if(leaseSources.get(taskId)==='full-access-policy'&&(!fullAccess()
      ||seed&&(policyBinding()!==seed.policyBinding||taskBinding(taskId)!==seed.conversationBinding))){
      revokePolicyPresence(taskId);return false;
    }
    if((leases.get(taskId)??0)<=now())return false;
    if(presenceHost && presenceHost.isUserPresent(taskId)!==true)return false;
    if(application?.runtime.getTask){
      try{if(!['pending','running','waiting_approval'].includes(application.runtime.getTask(taskId).state))return false;}catch{return false;}
    }
    return true;
  }
  async function preparePresence(input) {
    active(input);
    const policy=fullAccess()&&!input.requireGesture;
    if(!state.available || !RUN.test(input.taskId) || (!policy&&typeof registerConfirmation!=='function' && typeof presenceHost?.requestPresence!=='function'))fail('UNSUPPORTED_CAPABILITY','本机确认快捷键尚不可用');
    if(!input.requireGesture&&hasPresence(input.taskId)&&(!policy||leaseSources.get(input.taskId)==='full-access-policy'))return;
    if(presenceHost){
      publish({waitingConfirmation:!policy,state:policy?'checking_policy':'waiting_confirmation',taskId:input.taskId,
        reason:policy?'正在核对当前完全访问策略与原任务。'
          :'请将本次授权的应用保持在前台，按 F9 确认当前任务；启用模型结果出口时，界面文字将提供给当前对话模型。每次写入仍需原任务授权。'});
      try{
        const pending={...input,signal:AbortSignal.any([input.signal,lifecycle.signal])};
        const receipt=await presenceHost.requestPresence(pending);active(pending);
        if(receipt?.taskId!==input.taskId || !presenceHost.isUserPresent(input.taskId))fail('UNAUTHORIZED','本机确认不属于当前任务');
        if(!['full-access-policy','native-gesture'].includes(receipt.source)
          ||receipt.source==='full-access-policy'&&!fullAccess())fail('UNAUTHORIZED','电脑访问来源或当前策略已变化');
        const expiresAt=Date.parse(receipt.expiresAt);
        if(!Number.isFinite(expiresAt)||expiresAt<=now())fail('UNAUTHORIZED','本机确认已过期');
        leases.set(input.taskId,Math.min(expiresAt,now()+30000,Date.parse(input.deadline)));
        leaseSources.set(input.taskId,receipt.source);
        publish({state:'ready',reason:receipt.source==='full-access-policy'?'当前完全访问策略已允许此任务；工具仍校验原任务、目标与期限。'
          :'已收到当前任务的本机 F9 确认；每次写入仍由原任务授权。'});
      }finally{publish({waitingConfirmation:false});}
      return;
    }
    if(policy){
      active(input);if(!fullAccess())fail('UNAUTHORIZED','当前完全访问策略已变化');
      leases.set(input.taskId,Math.min(now()+30000,Date.parse(input.deadline)));leaseSources.set(input.taskId,'full-access-policy');
      publish({state:'ready',waitingConfirmation:false,taskId:input.taskId,reason:'当前完全访问策略已允许此任务；工具仍校验原任务、目标与期限。'});
      return;
    }
    if(waiting)fail('REVISION_CONFLICT','另一个电脑控制请求正在等待本机确认');
    await new Promise((resolve,reject)=>{
      let timer,unregister,done=false;
      const finish=error=>{
        if(done)return;done=true;clearTimeout(timer);input.signal.removeEventListener('abort',abort);
        unregister?.();waiting=undefined;publish({waitingConfirmation:false});
        error?reject(error):resolve();
      };
      const abort=()=>finish(new ProtocolError('CANCELLED','电脑控制请求已取消'));
      waiting={taskId:input.taskId,cancel:abort};
      input.signal.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>finish(new ProtocolError('TIMEOUT','本机确认已过期')),Math.min(300000,Math.max(1,Date.parse(input.deadline)-now())));
      try {
        unregister=registerConfirmation(()=>{
          try {
            active(input);
            for(const [key,expiry]of leases)if(expiry<=now())leases.delete(key);
            if(leases.size>=64 && !leases.has(input.taskId))fail('REVISION_CONFLICT','本机确认容量已满');
            leases.set(input.taskId,Math.min(now()+30000,Date.parse(input.deadline)));
            leaseSources.set(input.taskId,'native-gesture');
            publish({state:'ready',reason:'已收到本机 F9 确认；每次写入仍由原任务授权。'});
            finish();
          }catch(error){finish(error);}
        });
        if(typeof unregister!=='function')fail('UNSUPPORTED_CAPABILITY','本机 F9 注册失败');
        publish({waitingConfirmation:true,state:'waiting_confirmation',taskId:input.taskId,reviewAction:input.reviewAction,
          reason:allowObservationExport
            ?'请将本次授权的应用保持在前台，按 F9 允许当前任务在30秒内观察和请求操作；窗口与界面文字将提供给当前对话模型。每次写入仍需原任务授权。'
            :'请将本次授权的应用保持在前台，按 F9 允许当前任务在30秒内请求电脑操作；每次写入仍需原任务授权。'});
        if(input.signal.aborted)abort();
      }catch(error){finish(error);}
    });
  }
  const attempts={async record(identity,execution){
    const launching=identity.toolName==='computer.desktop.launch_app';
    const providedBinding=launching?identity.app:identity.targetRef;
    const inputBinding=launching?execution?.arguments?.app:execution?.arguments?.targetRef??execution?.arguments?.windowRef;
    if(!enabled || closed || !application || !RUN.test(identity.taskId) || !RUN.test(identity.runId)
      || !controlName(identity.toolName) || identity.toolVersion!==VERSION
      || !SHA.test(identity.argumentsDigest) || !SHA.test(identity.observationDigest)
      || typeof identity.authorizationRef!=='string' || !identity.authorizationRef
      || (launching?!LAUNCHABLE_APPS.has(providedBinding):!/^[a-f0-9-]{36}$/.test(providedBinding)))fail('INVALID_ARGUMENT','电脑操作原始身份无效');
    if(!execution || !execution.arguments || typeof execution.arguments!=='object')fail('UNAUTHORIZED','缺少原始Runtime参数');
    active(execution);
    const task=application.runtime.getTask(identity.taskId);
    const record=application.runtime.readToolExecutions(identity.taskId).find(item=>item.evidenceId===identity.runId);
    if(task.state!=='running' || task.cancelRequested || (!launching && !hasPresence(identity.taskId))
      || application.runtime.loadCheckpoint(identity.taskId,'application-deadline')!==execution.deadline
      || inputBinding!==providedBinding || toolArgumentsDigest(execution.arguments)!==identity.argumentsDigest
      || !record || record.taskId!==identity.taskId || record.toolName!==identity.toolName || record.toolVersion!==identity.toolVersion
      || record.policyDecision!=='allow' || record.executionStarted!==true || record.state!=='started'
      || !application.runtime.matchesToolExecutionInput(record,{arguments:execution.arguments,scopeRef:identity.authorizationRef})) {
      fail('UNAUTHORIZED','电脑操作不匹配原Runtime授权执行');
    }
    const saved={taskId:identity.taskId,runId:identity.runId,toolName:identity.toolName,toolVersion:identity.toolVersion,
      authorizationRef:identity.authorizationRef,argumentsDigest:identity.argumentsDigest,
      ...(launching?{app:providedBinding}:{targetRef:providedBinding}),observationDigest:identity.observationDigest};
    if(!application.runtime.saveCheckpointOnce(identity.taskId,'windows-desktop-attempt:'+identity.runId,saved)) {
      fail('RESULT_UNKNOWN','此原始电脑操作已记录；请在原任务核实，不会重新执行');
    }
    lastAttempt={taskId:identity.taskId,runId:identity.runId,inputDigest:record.inputDigest};
  }};
  // providerOptions is an explicit test seam; production supplies only the public factory.
  const provider=typeof createControlHost==='function'?createControlHost({...providerOptions,
    ...(pythonExecutable?{pythonExecutable}:{}), attempts,
    authorizePresence:async({taskId,signal,deadline})=>{
      try{active({signal,deadline});return hasPresence(taskId);}catch{return false;}
    },...(verifyTarget?{verifyTarget}:{})}):undefined;
  const requestTool={descriptor:{name:REQUEST_TOOL,version:VERSION,
    inputSchema:{type:'object',properties:{action:{type:'string',minLength:1,maxLength:120,
      description:'Specific step that needs real user presence or review. Briefly describe the step without quoting private content.'}},additionalProperties:false},outputSchema:requestOutput,
    sideEffect:'read',requiredScopes:[REQUEST_SCOPE],requiresPresence:false,idempotencySupport:false,recoverySupport:false},
    async execute(input,context){
      validateToolValue(requestTool.descriptor.inputSchema,input);
      if(!context.authorizationRef || !context.scopes.includes(REQUEST_SCOPE))fail('UNAUTHORIZED','需要原任务的请求权限');
      const reviewAction=input.action?.replace(/[\p{Cc}\p{Cf}]+/gu,' ').trim();
      const stepId=stepMissId(reviewAction,context.runId);
      const notPresent={state:'not_present',...(reviewAction?{skippedAction:reviewAction}:{}),authorizationGranted:false};
      if(application.runtime.loadCheckpoint(context.taskId,LEGACY_PRESENCE_MISS))return notPresent;
      const missKey=PRESENCE_MISS_PREFIX+stepId,reconfirmKey=PRESENCE_RECONFIRMED_PREFIX+stepId;
      const recordedMiss=missedSteps.get(context.taskId)?.get(stepId)??application.runtime.loadCheckpoint(context.taskId,missKey);
      if(recordedMiss&&(!isMissedStepValid(recordedMiss)||!application.runtime.loadCheckpoint(context.taskId,reconfirmKey)
        ||!application.runtime.saveCheckpointOnce(context.taskId,reconfirmKey+':consumed',{runId:context.runId})))return notPresent;
      const seed=reviewAction?undefined:policySeed(context);policyPresenceSeeds.delete(context.taskId);
      const wait=new AbortController();
      const timer=setTimeout(()=>wait.abort(),30_000);
      try{
        await preparePresence({...context,signal:AbortSignal.any([context.signal,wait.signal]),
          requireGesture:Boolean(reviewAction),reviewAction});
      }catch(error){
        if(context.signal.aborted||(!wait.signal.aborted&&error?.code!=='UNSUPPORTED_CAPABILITY'))throw error;
        const missedEntry={version:2,taskId:context.taskId,stepId,runId:context.runId,
          ...(reviewAction?{reviewAction}:{}),deadline:context.deadline,
          policyBinding:policyBinding(),conversationBinding:taskBinding(context.taskId),
          missedAt:new Date(now()).toISOString(),state:'missed'};
        application.runtime.saveCheckpointOnce(context.taskId,missKey,missedEntry);
        if(!missedSteps.has(context.taskId))missedSteps.set(context.taskId,new Map());
        missedSteps.get(context.taskId).set(stepId,missedEntry);
        publish({});
        return notPresent;
      }finally{clearTimeout(timer);}
      if(seed&&leaseSources.get(context.taskId)==='full-access-policy') {
        try{assertPolicySeed(seed,context,false);policyPresenceSeeds.set(context.taskId,seed);}
        catch(error){revokePolicyPresence(context.taskId);throw error;}
      }
      return {state:leaseSources.get(context.taskId)==='full-access-policy'?'policy_allowed':'presence_confirmed',
        expiresAt:new Date(leases.get(context.taskId)).toISOString(),authorizationGranted:false};
    }};
  const tools=()=>!closed&&state.state!=='blocked'&&provider?.tools?.length?[requestTool,...provider.tools]:[];
  const requiresToolPresence=name=>provider?.tools?.find(tool=>tool.descriptor.name===name)?.descriptor.requiresPresence===true;
  async function readScreenshot(name,input) {
    active(input);
    if(!enabled||!state.available||state.state==='blocked'||!hasPresence(input.taskId))fail('UNAUTHORIZED','原任务的截图读取许可已失效');
    if(typeof provider?.[name]!=='function')fail('UNSUPPORTED_CAPABILITY','当前电脑组件没有可信截图读取端口');
    const result=await provider[name](input);active(input);
    if(!state.available||state.state==='blocked'||!hasPresence(input.taskId)||result?.taskId!==input.taskId||result?.artifactId!==input.artifactId)
      fail('UNAUTHORIZED','截图读取期间原任务范围已变化');
    return result;
  }
  function isMissedStepValid(entry) {
    if(closed||!enabled||!entry||entry.version!==2||!runRef(entry.taskId)||!STEP_ID.test(entry.stepId??''))return false;
    if(state.state==='blocked'||provider?.health().state!=='ready')return false;
    const runtime=application?.runtime;if(!runtime)return false;
    try{
      const task=runtime.getTask(entry.taskId);
      if(!task||!['pending','running','waiting_approval','waiting_external'].includes(task.state)||task.cancelRequested)return false;
      if(!Number.isFinite(Date.parse(entry.deadline))||now()>=Date.parse(entry.deadline))return false;
      const runtimeDeadline=runtime.loadCheckpoint?.(entry.taskId,'application-deadline');
      if(runtimeDeadline&&runtimeDeadline!==entry.deadline)return false;
      if(taskBinding(entry.taskId)!==entry.conversationBinding)return false;
      if(policyBinding()!==entry.policyBinding)return false;
      return true;
    }catch{return false;}
  }
  function activeMissedConfirmation() {
    for(const [tid,steps] of missedSteps){
      for(const [sid,entry] of steps){
        if(!isMissedStepValid(entry)||application.runtime.loadCheckpoint(entry.taskId,PRESENCE_RECONFIRMED_PREFIX+entry.stepId)){
          steps.delete(sid);continue;
        }
        return {taskId:entry.taskId,stepId:entry.stepId,...(entry.reviewAction?{reviewAction:entry.reviewAction}:{}),missedAt:entry.missedAt};
      }
      if(!steps.size)missedSteps.delete(tid);
    }
    return undefined;
  }
  function reconfirmMissedStep(input) {
    if(closed||!enabled||!input||typeof input!=='object'||Array.isArray(input)
      ||!runRef(input.taskId)||!STEP_ID.test(input.stepId??'')
      ||Object.keys(input).some(k=>!['taskId','stepId'].includes(k)))
      fail('INVALID_ARGUMENT','无效的电脑步骤重确认参数');
    const entry=missedSteps.get(input.taskId)?.get(input.stepId)
      ??application?.runtime?.loadCheckpoint?.(input.taskId,PRESENCE_MISS_PREFIX+input.stepId);
    if(!entry||!isMissedStepValid(entry)){
      missedSteps.get(input.taskId)?.delete(input.stepId);
      fail('UNAUTHORIZED','原步骤确认记录已过期、已失效或所属会话/策略已变化');
    }
    const reconfirmRecord={version:2,taskId:entry.taskId,stepId:entry.stepId,runId:entry.runId,
      reconfirmedAt:new Date(now()).toISOString(),replayExecuted:false};
    if(!application.runtime.saveCheckpointOnce(entry.taskId,PRESENCE_RECONFIRMED_PREFIX+entry.stepId,reconfirmRecord)){
      fail('UNAUTHORIZED','此超时步骤已重新确认过');
    }
    missedSteps.get(entry.taskId)?.delete(entry.stepId);
    if(missedSteps.get(entry.taskId)?.size===0)missedSteps.delete(entry.taskId);
    publish({});
    return {reconfirmed:true,taskId:entry.taskId,stepId:entry.stepId,replayExecuted:false};
  }
  return {
    bind(value){
      if(application && application!==value)fail('REVISION_CONFLICT','电脑控制已经绑定Runtime');application=value;
      recovery=scanRecovery(false,true);
      if(recovery)lastAttempt=recovery;
      if(recovery){provider?.block();publish({state:'blocked',available:false,reason:'原电脑操作结果未知；请先在原任务核实，本次不会重新执行。'});}
    },
    async start(context){
      const prior = recovery ?? lastAttempt;
      if (prior && provider?.health().state==='blocked' && provider.releaseStoppedInput && !closed && enabled) {
        const record=application.runtime.readToolExecutions(prior.taskId).find(item=>item.evidenceId===prior.runId);
        if(record?.inputDigest===prior.inputDigest && skippedNotepadAttempt(application.runtime,record) && !scanRecovery(true,true)) {
          await provider.releaseStoppedInput();
          recovery=undefined;
          publish({state:'stopped',available:false,failure:undefined});
        }
      }
      if(!provider || closed || !enabled || state.state==='blocked' || (!fullAccess()&&typeof registerConfirmation!=='function' && typeof presenceHost?.requestPresence!=='function'))return state;
      try{
        await provider.start(context);
        publish({state:'ready',available:provider.tools.length>0,failure:undefined,reason:fullAccess()?'电脑组件已就绪；当前完全访问允许任务操作，仍校验目标和期限。'
          :'电脑组件已就绪；请在本机确认本次任务后操作。'});
      }catch(error){const failure=computerControlFailure(error,'component_start');
        publish({state:'unavailable',available:false,failure,reason:`${failure.message}（${failure.code}，${failure.stage}）；请准备组件后重试。`});}
      return state;
    },
    configure(input){
      if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['enabled','allowObservationExport'].includes(key))
        ||typeof input.enabled!=='boolean'||typeof input.allowObservationExport!=='boolean')fail('INVALID_ARGUMENT','电脑设置格式无效');
      enabled=input.enabled;exportChoice=input.allowObservationExport;
      if(!enabled){leases.clear();leaseSources.clear();policyPresenceSeeds.clear();missedSteps.clear();waiting?.cancel();}
      publish({});return this.snapshot();
    },
    async stop(){
      leases.clear();leaseSources.clear();policyPresenceSeeds.clear();missedSteps.clear();waiting?.cancel();
      try{if(typeof provider?.stop==='function')await provider.stop();else provider?.block();}
      catch(error){provider?.block();const failure=computerControlFailure(error,'input_stop');
        publish({state:'blocked',available:false,waitingConfirmation:false,failure,reason:`${failure.message}（${failure.code}，${failure.stage}）；停止未确认，禁止新的电脑操作。`});throw error;}
      const blocked=provider?.health().state==='blocked';
      publish({state:blocked?'blocked':'stopped',available:false,waitingConfirmation:false,reason:blocked?'原电脑操作结果未知，请先在原对话核实。':'电脑输入已停止；准备组件后可开始新任务。'});
      return this.snapshot();
    },
    get tools(){return tools();},
    get competitionToolAvailability(){return [requestTool,...(provider?.tools??[])].map(tool=>({toolName:tool.descriptor.name,toolVersion:VERSION,
      publicEnumPaths:['/app','/button','/direction','/type','/caret_position','/operation'],
      ...(tool.descriptor.name===REQUEST_TOOL?{publicDescription:'Call only when a necessary step needs real user presence or review. Pass action to show the specific step and request a real gesture, even under full access. Wait at most 30 seconds. If not_present, skip that step, do the rest, and report what was skipped. Routine launch_app does not need this.'}
        :tool.descriptor.name==='computer.desktop.launch_app'?{publicDescription:'Launch a controlled Windows system app: notepad, calculator, mspaint, or explorer. For notepad, optionally pass text to open, write and verify readback in one operation. For calculator, mspaint, or explorer, omit text to launch and receive a live snapshot with targetRef. This action does not require computer.request_access.'}
        :tool.descriptor.name==='computer.desktop.suggest_control'?{publicDescription:'Optional local Laya suggestion for choosing an observed control for a simple operation. Pass the current targetRef and operation after observing; it never performs an action or grants permission. The suggestion is valid only for that observation. Review or unavailable means use the original observation or observe again.'}:{}),
      available:async context=>!closed&&enabled&&state.available&&provider?.health().state==='ready'
        && provider?.supportsTool?.(tool.descriptor.name)!==false
        && !context.signal?.aborted && now()<Date.parse(context.deadline)
        && (tool.descriptor.name===REQUEST_TOOL || tool.descriptor.name===LAUNCH_TOOL || observationExportAllowed())}));},
    // Composition captures these ports once. Keep every original provider policy
    // registered and recheck current settings inside its callbacks.
    get competitionToolExports(){return [requestTool,...(provider?.tools??[])].map(tool=>({
      toolName:tool.descriptor.name,toolVersion:VERSION,exportPolicyVersion:tool.descriptor.name===LAUNCH_TOOL?'windows-desktop-launch-receipt-v1':'windows-desktop-observed-v1',
      accepts:({taskId,signal})=>enabled&&!closed&&!signal?.aborted&&state.available
        && (tool.descriptor.name===REQUEST_TOOL || tool.descriptor.name===LAUNCH_TOOL
          || observationExportAllowed()&&(!requiresToolPresence(tool.descriptor.name)||hasPresence(taskId))),
      project:({taskId,result,signal})=>{
        if(!enabled||closed||signal.aborted||!state.available)fail('UNAUTHORIZED','本机电脑操作已停用');
        validateToolValue(tool.descriptor.outputSchema,result);
        if(tool.descriptor.name===LAUNCH_TOOL){
          const kind=result.verification?.kind;
          if(result.source!=='windows-native'||result.state!=='verified'||result.verification?.state!=='verified'
            || !['app_launched','value'].includes(kind))fail('RESULT_UNKNOWN','原应用操作没有可核实的回执');
          return {source:'windows-native',state:'verified',goalVerified:true,
            ...(observationExportAllowed()&&result.snapshot?{snapshot:structuredClone(result.snapshot)}:{}),
            verification:{state:'verified',kind}};
        }
        if(tool.descriptor.name!==REQUEST_TOOL&&(!observationExportAllowed()
          ||requiresToolPresence(tool.descriptor.name)&&!hasPresence(taskId)))fail('UNAUTHORIZED','本机观察结果出口许可已过期');
        return structuredClone(result);
      }}));},
    preparePresence,refreshPolicyPresence,prepareToolPresence,requiresToolPresence,hasPresence,reconfirmMissedStep,
    inspectOrdinaryEditTarget:input=>provider?.inspectOrdinaryEditTarget?.(input)??{eligible:false},
    readScreenshotArtifact:input=>readScreenshot('readScreenshotArtifact',input),
    readScreenshotArtifactMetadata:input=>readScreenshot('readScreenshotArtifactMetadata',input),
    activeTasks:()=>provider?.activeTasks?.()??[],
    invalidatePresence(taskId){revokePolicyPresence(taskId);missedSteps.delete(taskId);if(waiting?.taskId===taskId)waiting.cancel();},
    snapshot:()=>{
      const health=provider?.health()??{state:'unavailable'};
      const reference=currentRecovery(state.state==='blocked'||health.state==='blocked',state.state==='blocked'||health.state==='blocked');
      const providerAvailable=state.available&&health.state==='ready'&&!closed;
      const exportAllowed=observationExportAllowed();
      const prompt=presenceHost?.pendingPrompt?.();
      const missedConfirmation=providerAvailable&&exportAllowed&&!prompt?activeMissedConfirmation():undefined;
      const {reviewAction:legacyReviewAction,...status}=state;
      const waitingConfirmation=typeof presenceHost?.pendingPrompt==='function'?Boolean(prompt):state.waitingConfirmation;
      const taskId=prompt?.taskId??state.taskId;
      const reviewAction=prompt?prompt.reviewAction:legacyReviewAction;
      const finishedWaiting=!waitingConfirmation&&['waiting_confirmation','checking_policy'].includes(status.state);
      return {...status,taskId,waitingConfirmation,enabled,provider:health,providerAvailable,available:enabled&&providerAvailable&&exportAllowed,
        ...(prompt?{state:'waiting_confirmation'}:finishedWaiting?{state:'ready',reason:'电脑组件已就绪。'}:{}),
        ...(waitingConfirmation&&reviewAction?{reviewAction}:{}),
        ...(missedConfirmation?{missedConfirmation}:{}),
        activeTaskId:waitingConfirmation?taskId:provider?.activeTasks?.()[0],
        ...(reference?{recoveryTaskId:reference.taskId,recoveryRunId:reference.runId}:{}),
        observationExportAllowed:exportAllowed,
        ...(providerAvailable&&fullAccess()&&!waitingConfirmation?{
          reason:'当前完全访问允许电脑访问；工具仍校验目标、原任务与期限。'}:{}),
        ...(providerAvailable&&!exportAllowed?{state:'observation_export_disabled',unavailableReason:'observation_export_not_authorized',
          reason:'电脑组件已连接。读取其他窗口内容需允许窗口观察。'}:{}),
        ...(health.state==='blocked'?{state:'blocked',unavailableReason:'original_result_unknown',reason:'原电脑操作结果未知；请先在原任务核实，不会重新执行。'}:{}),
        presenceTasks:[...leases].filter(([taskId])=>hasPresence(taskId)).map(([taskId,expiry])=>({taskId,expiresAt:new Date(expiry).toISOString(),source:leaseSources.get(taskId)}))};
    },
    async close(){closed=true;lifecycle.abort();waiting?.cancel();leases.clear();leaseSources.clear();policyPresenceSeeds.clear();missedSteps.clear();publish({state:'disposed',available:false});await provider?.dispose();},
  };
}
