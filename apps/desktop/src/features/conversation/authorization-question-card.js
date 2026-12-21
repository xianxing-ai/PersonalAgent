import {describeScopes} from '../../shared/scope-phrases.js';
export const escapeAuthorizationText=value=>String(value??'').replace(/[&<>"']/g,char=>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const states={pending:'',allowed:'已同意',denied:'已拒绝',
  expired:'请求已过期',cancelled:'任务已取消',stale:'请求已更新，请查看最新卡片'};
const kinds={tool:'操作',export:'发送内容',connector_session:'数据访问'};
const valid=q=>q&&typeof q.questionId==='string'&&q.questionId&&Number.isSafeInteger(q.revision)&&q.revision>=0
  &&Object.hasOwn(states,q.state)&&Array.isArray(q.requirements)&&q.requirements.every(item=>
    item&&Object.hasOwn(kinds,item.kind)&&Array.isArray(item.scopes)&&item.scopes.every(scope=>typeof scope==='string'));
const pending=(q,now)=>valid(q)&&q.state==='pending'&&Number.isFinite(Date.parse(q.expiresAt))&&Date.parse(q.expiresAt)>now;
export const authorizationQuestionDefaultDecision=question=>question?.canReuseTask===true&&question.suggestedDecision==='allow_task'?'allow_task':'allow_once';
export function approvalsWithoutQuestionCards(approvals=[],questions=[],conversationId) {
  const linked=new Set(questions.filter(question=>conversationId&&question.conversationId===conversationId
    &&typeof question.sourceApprovalId==='string'&&question.sourceApprovalId).map(question=>question.sourceApprovalId));
  return approvals.filter(approval=>!linked.has(approval.approvalId));
}
function nativeMarkup(native,escape) {
  if(native?.required===false)return '<p class="authorization-question-hint">本次使用应用内工具，不启动外部进程；应用内权限不声明外部进程隔离。</p>';
  if(native?.required!==true)return '<p class="authorization-question-hint">未提供外部进程隔离状态；不会据此声明已隔离。</p>';
  return `<p class="authorization-question-hint">本次需要外部进程隔离：${escape(native.backend??'unavailable')} · ${native.available===true?'后端可用':'后端不可用'} · ${native.enforced===true?'执行边界已启用':'执行边界尚未确认'}${native.reason?` · ${escape(native.reason)}`:''}</p>`;
}

export function authorizationQuestionResponse(questionId,decision,questions,now=Date.now()) {
  const question=questions.find(item=>item.questionId===questionId);
  if(!pending(question,now)||!['allow_once','allow_task','allow_always','deny'].includes(decision)
    ||(decision==='allow_always'&&question.canAlways!==true)
    ||(decision==='allow_task'&&authorizationQuestionDefaultDecision(question)!=='allow_task'))throw Error('授权问题已变化，请刷新后选择');
  return {questionId,expectedRevision:question.revision,decision};
}

const isSecretForceAsk=question=>question?.forceAsk===true&&(question.canAlways===true
  ||/secret|密钥|凭据|口令|令牌/iu.test(question.title??'')
  ||/secret|密钥|凭据|口令|令牌/iu.test(question.description??'')
  ||question.requirements.some(item=>/secret|密钥|凭据|口令|令牌/iu.test(item.summary)||item.scopes.some(scope=>/secret/iu.test(scope))));

export function authorizationQuestionMarkup(question,{now=Date.now(),busy=false,feedback='',expanded=false}={}) {
  if(!valid(question)||question.state!=='pending')return '';
  const escape=escapeAuthorizationText,active=pending(question,now),expired=question.state==='pending'&&!active;
  const status=expired?'请求已过期':states[question.state];
  const notepad=question.toolName==='computer.desktop.launch_app';
  const browser=typeof question.toolName==='string'&&question.toolName.startsWith('browser.');
  const device=notepad||browser,toolSummary=question.requirements.find(item=>item.requirementId==='tool')?.summary;
  const purpose=device&&!question.forceAsk?(notepad?'允许工人打开本机记事本吗？':'允许工人执行这次网页操作吗？'):question.title||'允许这次操作吗？';
  const defaultSummary=notepad?'工人请求在本机打开记事本，操作内容见下方详情。':'工人请求操作本次任务的浏览器页面，操作内容见下方详情。';
  const summary=device?(toolSummary&&toolSummary!==`执行 ${question.toolName}。`?toolSummary:defaultSummary):question.description||toolSummary||'完成这项操作。';
  const exports=device?question.requirements.filter(item=>item.kind==='export'):[];
  const destination=exports.map(item=>item.summary?.replaceAll(question.toolName,notepad?'记事本操作':'网页操作')).filter(Boolean).join(' ');
  const dataNotice=device?(destination|| (exports.length?'本次还申请将结果发给当前任务的模型。':'本次授权仅涵盖工具操作。')):'';
  const allow=authorizationQuestionDefaultDecision(question),sends=typeof question.egressReview==='string';
  const secretForce=isSecretForceAsk(question);
  const allowLabel=secretForce?'仅本次放行':question.forceAsk===true?'确认执行':sends?(allow==='allow_task'?'本任务允许发送':'仅本次发送')
    :device?(allow==='allow_task'?'本任务允许相同操作':'允许本次操作'):'同意';
  return `<section class="authorization-question-card${device?' device-question':''}" data-question-id="${escape(question.questionId)}"${question.taskId?` data-task-id="${escape(question.taskId)}"`:''}${question.sourceApprovalId?` data-approval-id="${escape(question.sourceApprovalId)}"`:''} role="group" aria-label="操作授权提问">
    <h3 class="authorization-question-title" tabindex="-1">${escape(purpose)}</h3>
    <p class="authorization-question-summary">${escape(summary)}</p>
    ${device?`<p class="authorization-question-destination">${escape(dataNotice)}</p>`:''}
    ${secretForce?'<p class="authorization-question-hint">已触发高敏凭据拦截，即使在「完全访问」下也须确认；点「加入白名单」后，相同凭据指纹将自动放行，可在设置中随时撤销。</p>':question.forceAsk===true?'<p class="authorization-question-hint">此操作需要明确确认，即使在「完全访问」下也不会自动放行。</p>':allow==='allow_task'?'<p class="authorization-question-hint">本任务内相同范围不再询问。</p>':''}
    <details class="authorization-question-details" data-authorization-details ${expanded?'open':''}><summary data-authorization-details-toggle>查看详情</summary>
      ${device?`<pre class="authorization-question-egress">${escape(question.description)}</pre>`:`<p>${escape(question.description)}</p>`}<div class="authorization-question-sandbox"><span>应用内权限</span><strong>${escape(question.sandbox?.label||'未提供权限配置')}</strong></div>
      ${nativeMarkup(question.sandbox?.native,escape)}
      ${typeof question.egressReview==='string'?`<pre class="authorization-question-egress">${escape(question.egressReview)}</pre>`:''}
      <ul class="authorization-question-requirements">${question.requirements.map(item=>`<li><strong>${escape(kinds[item.kind])}</strong><span>${escape(item.summary)}</span><small>${escape(describeScopes(item.scopes))}</small></li>`).join('')}</ul>
      <p class="authorization-question-hint">${Number.isFinite(Date.parse(question.expiresAt))?escape(new Date(question.expiresAt).toLocaleString()):'期限不可用'} 前有效</p>
      <p class="authorization-question-hint">${authorizationQuestionDefaultDecision(question)==='allow_task'?'本任务相同范围不再询问。':'仅用于本次操作。'}</p>
    </details>
    <div class="authorization-question-actions"><button type="button" class="authorization-question-primary" data-authorization-decision="${allow}" ${!active||busy?'disabled':''}>${allowLabel}</button>
      ${question.canAlways===true?`<button type="button" data-authorization-decision="allow_always" ${!active||busy?'disabled':''}>${secretForce?'加入白名单':'以后都允许'}</button>`:''}
      <button type="button" data-authorization-decision="deny" ${!active||busy?'disabled':''}>拒绝</button></div>
    <p class="authorization-question-status" role="status" aria-live="polite">${escape(feedback||status)}</p></section>`;
}

export function ensureAuthorizationStyles(document) {
  if(!document.head||document.querySelector('[data-authorization-question-style]'))return;
  const link=document.createElement('link');link.rel='stylesheet';
  link.href=new URL('./authorization-question-card.css',import.meta.url).href;
  link.setAttribute('data-authorization-question-style','');document.head.append(link);
}

/** Renderer-only view/controller. Decisions carry identity and CAS, never grants or profiles. */
export function mountAuthorizationQuestionCards(root,{invoke,onChanged=()=>{},onPending=()=>{},now=Date.now}={}) {
  const document=root.ownerDocument??globalThis.document;
  ensureAuthorizationStyles(document);
  root.classList.add('authorization-question-list');
  let current=[],closed=false,timer,markup='';
  const submissions=new Map(),settledRevisions=new Map();
  const key=q=>`${q.questionId}:${q.revision}`;
  function paint() {
    if(closed)return;
    clearTimeout(timer);timer=undefined;
    const focused=document.activeElement,identity=root.contains(focused)?{
      id:focused.closest('[data-question-id]')?.dataset.questionId,decision:focused.dataset.authorizationDecision,
      details:focused.hasAttribute('data-authorization-details-toggle')}:undefined;
    const expanded=new Set([...root.querySelectorAll('[data-authorization-details]')].filter(node=>node.open)
      .map(node=>node.closest('[data-question-id]')?.dataset.questionId));
    const html=current.map(question=>authorizationQuestionMarkup(question,{now:now(),
      busy:submissions.has(key(question)),feedback:submissions.get(key(question))?.feedback,expanded:expanded.has(question.questionId)})).join('');
    if(markup!==html) {
      root.innerHTML=html;markup=html;
      if(identity?.id) {
        const card=[...root.querySelectorAll('[data-question-id]')].find(node=>node.dataset.questionId===identity.id);
        const button=[...(card?.querySelectorAll('[data-authorization-decision]')??[])].find(node=>
          node.dataset.authorizationDecision===identity.decision&&!node.disabled);
        (button??(identity.details?card?.querySelector('[data-authorization-details-toggle]'):undefined)
          ??card?.querySelector('.authorization-question-title'))?.focus({preventScroll:true});
      }
    }
    root.hidden=current.length===0;
    const next=current.filter(q=>pending(q,now())).map(q=>Date.parse(q.expiresAt)).sort((a,b)=>a-b)[0];
    if(next!==undefined)timer=setTimeout(paint,Math.min(Math.max(next-now()+1,1),2_147_483_647));
  }
  async function choose(event) {
    const button=event.target.closest('[data-authorization-decision]');
    if(closed||!button||!root.contains(button)||button.disabled)return;
    const id=button.closest('[data-question-id]')?.dataset.questionId;
    const question=current.find(item=>item.questionId===id);
    if(!question||submissions.has(key(question)))return;
    let body;
    try {body=authorizationQuestionResponse(id,button.dataset.authorizationDecision,current,now());}
    catch {paint();return;}
    const token=key(question),submission={feedback:'正在提交…'};
    submissions.set(token,submission);paint();
    try {
      const result=await invoke('authorization.question.respond',body);
      if(closed||!current.some(item=>key(item)===token)||submissions.get(token)!==submission)return;
      if(result?.accepted===true&&result.questionId===id&&['allowed','denied'].includes(result.state)
        &&Number.isSafeInteger(result.revision)&&result.revision>question.revision){
        settledRevisions.set(id,Math.max(settledRevisions.get(id)??-1,result.revision));
        current=current.filter(item=>item.questionId!==id||item.revision>result.revision);
      }else submission.feedback='请求已更新，请查看最新卡片';
      paint();
      // A failed snapshot refresh cannot undo the host's decision or invite a second answer.
      try {await onChanged();}catch {/* A confirmed card remains removed while snapshots catch up. */}
    } catch(error) {
      if(closed||!current.some(item=>key(item)===token))return;
      submissions.delete(token);paint();
      const node=[...root.querySelectorAll('[data-question-id]')].find(item=>item.dataset.questionId===id);
      if(node)node.querySelector('[role="status"]').textContent='提交失败，请重试';
    }
  }
  root.addEventListener('click',choose);
  return {update(questions=[],{conversationId}={}) {
    if(closed)return;
    const previous=new Set(current.filter(question=>pending(question,now())).map(question=>question.questionId));
    const visible=Array.isArray(questions)?questions.filter(q=>valid(q)&&(conversationId===undefined||q.conversationId===conversationId)):[];
    for(const q of visible)if(q.state!=='pending')settledRevisions.set(q.questionId,Math.max(settledRevisions.get(q.questionId)??-1,q.revision));
    current=visible.filter(q=>q.state==='pending'&&q.revision>(settledRevisions.get(q.questionId)??-1));
    const keys=new Set(current.map(key));for(const token of submissions.keys())if(!keys.has(token))submissions.delete(token);
    paint();
    const added=current.find(question=>pending(question,now())&&!previous.has(question.questionId));
    if(added){
      const element=[...root.querySelectorAll('[data-question-id]')].find(node=>node.dataset.questionId===added.questionId);
      if(element)element.dataset.arriving='true';
      onPending({questionId:added.questionId,element});
    }
  },dispose(){closed=true;clearTimeout(timer);submissions.clear();settledRevisions.clear();root.removeEventListener('click',choose);root.replaceChildren();}};
}
