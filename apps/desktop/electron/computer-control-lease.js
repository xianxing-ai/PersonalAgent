import {ProtocolError,ToolNotStartedError,isToolNotStartedError,validateToolValue} from '@personal-agent/contracts';
import {randomUUID} from 'node:crypto';
import {skippedNotepadAttempt} from './reconciliation-conflict.js';

const OBSERVE='computer.desktop.observe';
const reads=new Set([OBSERVE,'computer.desktop.list_windows','computer.desktop.screenshot','computer.desktop.wait','computer.desktop.suggest_control',
  'computer.skydive.status','computer.skydive.observe','computer.skydive.stop',
  'browser.observe','browser.screenshot','browser.wait']);
const controlled=name=>name==='computer.notepad.replace_text'||/^computer\.(?:desktop|skydive)\.[a-z_]+$/.test(name)||/^browser\.[a-z_]+$/.test(name);
const isWrite=name=>controlled(name)&&!reads.has(name);
export {isWrite as isComputerControlWrite};
// Only new, explicitly GET/HEAD-restricted browser invocations receive this
// trusted checkpoint. Historical uncertain writes retain their original guard.
function readOnlyNavigation(runtime,record){
  if(!['browser.open','browser.click','browser.scroll'].includes(record.toolName))return false;
  const attempt=runtime.loadCheckpoint?.(record.taskId,'browser-control-attempt:'+record.evidenceId);
  const marker={'browser.open':'readOnlyNavigation','browser.click':'restrictedRead','browser.scroll':'readOnlyScroll'}[record.toolName];
  return attempt?.[marker]===true&&attempt.taskId===record.taskId&&attempt.runId===record.evidenceId
    &&attempt.toolName===record.toolName&&attempt.toolVersion===record.toolVersion;
}
export {readOnlyNavigation as isReadOnlyBrowserReceipt};
// Native orchestration can end while its original tool outcome stays unknown.
// Normal running tasks include the current Gateway's not-yet-dispatched started record.
export const computerControlRecoveryTaskStates=Object.freeze(['waiting_reconciliation','failed','cancelled']);
const fail=(code,message)=>{throw new ProtocolError(code,message);};

/** One main-process input lease shared by the native Notepad and Windows-MCP
 * tools. It never grants permission, schedules work, persists state or replays a run.
 * getRuntime returns the original Runtime after main composition has bound it. */
export function createComputerControlLease({getRuntime,readInSeparateBrowser,now=Date.now}={}) {
  let active,settling,reservation,closed=false;
  const wrappers=new WeakMap();
  const runtime=()=>{
    let value;
    try{value=getRuntime?.();}catch{/* No raw host errors in diagnostics. */}
    if(!value||typeof value.listTasks!=='function'||typeof value.readToolExecutions!=='function'
      ||typeof value.matchesToolExecutionInput!=='function')fail('UNSUPPORTED_CAPABILITY','原电脑操作记录读取尚不可用');
    return value;
  };
  function check(context) {
    if(closed||context.signal?.aborted)fail('CANCELLED','电脑操作已取消或宿主已关闭');
    if(!Number.isFinite(Date.parse(context.deadline))||now()>=Date.parse(context.deadline))fail('TIMEOUT','电脑操作期限已过');
  }
  function refreshSettling(source) {
    if(!settling)return;
    const record=source.readToolExecutions(settling.taskId).find(item=>item.evidenceId===settling.runId);
    if(!record||record.taskId!==settling.taskId||record.toolName!==settling.toolName||record.toolVersion!==settling.toolVersion
      ||!source.matchesToolExecutionInput(record,{arguments:settling.arguments,scopeRef:settling.authorizationRef}))return;
    const resolved=record.state==='confirmed'&&record.policyDecision==='allow'&&record.executionStarted===true
      &&(!settling.uncertain||record.reconciliationOutcome==='applied');
    const notApplied=record.state==='failed'&&record.reconciliationOutcome==='not_applied';
    const endedRead=record.state==='unknown'&&source.isToolExecutionActive?.(record)===false&&readOnlyNavigation(source,record);
    if(resolved||notApplied||endedRead||skippedNotepadAttempt(source,record))settling=undefined;
  }
  function independentOfNavigation(source,record,next){
    if(!next||record?.toolName!=='browser.open'||record.toolVersion!=='1.0.0'||record.state!=='unknown'||record.taskId===next.context.taskId
      ||!record.executionStarted||record.policyDecision!=='allow'||source.isToolExecutionActive?.(record)!==false)return false;
    const attempt=source.loadCheckpoint(record.taskId,'browser-control-attempt:'+record.evidenceId);
    const original=source.loadCheckpoint(record.taskId,'application-tool-invocation:'+record.evidenceId);
    if(attempt?.taskId!==record.taskId||attempt.runId!==record.evidenceId||attempt.toolName!==record.toolName||attempt.toolVersion!==record.toolVersion
      ||original?.toolName!==record.toolName||original.toolVersion!==record.toolVersion||original.argumentsDigest!==attempt.argumentsDigest
      ||!source.matchesToolExecutionInput(record,{arguments:original.arguments,scopeRef:attempt.authorizationRef}))return false;
    if(next.name==='computer.notepad.replace_text'||next.name==='computer.desktop.launch_app'&&['notepad','calculator','mspaint','explorer'].includes(next.input?.app))return true;
    return next.name==='browser.click'&&readInSeparateBrowser?.(record,next.context,next.input)===true;
  }
  function originalUnknown(source,next) {
    let beforeSequence;
    do {
      const page=source.listTasks({states:computerControlRecoveryTaskStates,limit:100,
        ...(beforeSequence===undefined?{}:{beforeSequence})});
      if(!page||!Array.isArray(page.items))fail('UNSUPPORTED_CAPABILITY','原电脑操作记录读取无效');
      for(const task of page.items) {
        const records=source.readToolExecutions(task.taskId);
        if(!Array.isArray(records))fail('UNSUPPORTED_CAPABILITY','原电脑操作记录读取无效');
        if(records.some(record=>isWrite(record.toolName)&&record.policyDecision==='allow'&&record.executionStarted===true
          &&['started','unknown'].includes(record.state)&&!readOnlyNavigation(source,record)&&!skippedNotepadAttempt(source,record)
          &&!independentOfNavigation(source,record,next)))return true;
      }
      const cursor=page.nextBeforeSequence;
      if(cursor!==undefined&&(!Number.isSafeInteger(cursor)||cursor<0||(beforeSequence!==undefined&&cursor>=beforeSequence)))fail('UNSUPPORTED_CAPABILITY','原电脑操作记录分页无效');
      beforeSequence=cursor;
    }while(beforeSequence!==undefined);
    return false;
  }
  function refreshReservation(){
    if(!reservation||active||settling)return;
    try{check(reservation);reservation.assertCurrent();}catch{reservation=undefined;}
  }
  function wrap(tool) {
    if(!controlled(tool?.descriptor?.name??''))return tool;
    if(wrappers.has(tool))return wrappers.get(tool);
    const wrapped={...tool,descriptor:tool.descriptor,async execute(input,context){
      const trustedRead=['browser.open','browser.scroll'].includes(tool.descriptor.name)&&tool.descriptor.sideEffect==='read';
      const write=isWrite(tool.descriptor.name)&&!trustedRead;let source;
      try{
        check(context);
        if(active)fail('REVISION_CONFLICT','另一个电脑控制引擎正在执行；本次尚未调用设备');
        source=runtime();refreshSettling(source);refreshReservation();
        if(reservation){
          check(reservation);reservation.assertCurrent();
          if(reservation.authorizeOperation(input,context,tool.descriptor.name)!==true)
            fail('UNAUTHORIZED','原工作流持有输入锁；此设备操作不属于其精确原子任务');
        }
        if(write){
          const next={name:tool.descriptor.name,input,context};
          const previous=settling&&source.readToolExecutions(settling.taskId).find(record=>record.evidenceId===settling.runId);
          if(settling&&!independentOfNavigation(source,previous,next)||originalUnknown(source,next))
            fail('RESULT_UNKNOWN','原电脑操作尚未核实；禁止可能影响同一目标的写入，不会重放原操作');
        }
      }catch(error){
        // Only this trusted wrapper knows the driver has not been called.
        if(write)throw new ToolNotStartedError(error instanceof ProtocolError?error.code:'EXTERNAL_FAILURE',
          error instanceof ProtocolError?error.message:'原电脑操作记录读取失败，本次没有分派新输入');
        throw error;
      }
      const owner={taskId:context.taskId,runId:context.runId,toolName:tool.descriptor.name,toolVersion:tool.descriptor.version,
        authorizationRef:context.authorizationRef,arguments:structuredClone(input),uncertain:false};
      // There is no await between testing ownership and acquiring this lease.
      active=owner;
      try {
        const result=await tool.execute(input,context);
        check(context);
        if(reservation){check(reservation);reservation.assertCurrent();}
        validateToolValue(tool.descriptor.outputSchema,result);
        if(write&&(result?.state==='unknown'||result?.state==='result_unknown'))fail('RESULT_UNKNOWN','原电脑操作返回未知状态');
        // Runtime commits confirmed only after the tool promise returns. Retain
        // this one lease identity until that original commit or reconciliation.
        if(write)settling=owner;
        return result;
      }catch(error){
        if(write&&!isToolNotStartedError(error)){owner.uncertain=true;settling=owner;}
        throw error;
      }finally{if(active===owner)active=undefined;}
    }};
    wrappers.set(tool,wrapped);wrappers.set(wrapped,wrapped);return wrapped;
  }
  return {
    wrap,wrapTools:tools=>tools.map(wrap),
    reserveWorkflow(input){
      check(input);input.assertCurrent?.();
      if(typeof input.taskId!=='string'||!input.taskId||typeof input.sessionId!=='string'||!input.sessionId
        ||typeof input.assertCurrent!=='function'||typeof input.authorizeOperation!=='function')
        fail('INVALID_ARGUMENT','工作流输入锁需要可信原任务与操作核验端口');
      const source=runtime();refreshSettling(source);refreshReservation();
      if(active||settling||originalUnknown(source))fail('RESULT_UNKNOWN','原设备操作尚未释放，不能取得工作流输入锁');
      if(reservation)fail('REVISION_CONFLICT','已有工作流持有输入锁');
      reservation={...input,leaseId:randomUUID()};
      return Object.freeze({leaseId:reservation.leaseId,taskId:input.taskId,sessionId:input.sessionId,deadline:input.deadline});
    },
    readWorkflowReservation({leaseId,taskId,sessionId}){
      if(!reservation||reservation.leaseId!==leaseId||reservation.taskId!==taskId||reservation.sessionId!==sessionId)
        fail('UNAUTHORIZED','原工作流输入锁已不存在');
      check(reservation);reservation.assertCurrent();
      return Object.freeze({leaseId,taskId,sessionId,deadline:reservation.deadline});
    },
    releaseWorkflow({leaseId,taskId,sessionId}){
      if(!reservation||reservation.leaseId!==leaseId||reservation.taskId!==taskId||reservation.sessionId!==sessionId)
        fail('UNAUTHORIZED','不能释放其他工作流的输入锁');
      refreshSettling(runtime());
      if(active||settling)fail('RESULT_UNKNOWN','原设备操作仍在执行或尚未确认，不能宣称输入锁已释放');
      reservation=undefined;
      return true;
    },
    snapshot(){
      try{const source=runtime();refreshSettling(source);refreshReservation();return {state:closed?'closed':active?'active':settling||originalUnknown(source)?'blocked':reservation?'reserved':'idle',
        busy:!!active,writeBlocked:closed||!!active||!!settling||!!reservation||originalUnknown(source)};}
      catch{return {state:closed?'closed':'unavailable',busy:!!active,writeBlocked:true};}
    },
    close(){closed=true;},
  };
}
