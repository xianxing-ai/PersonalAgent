/** Routing hint only. The worker receives the complete original request, including its limits. */
export function isDirectNotepadRequest(goal:string):boolean {
  const request = goal.trim().replace(/^\[(?:编码助手|任务执行)\]\s*/u, '')
    .replace(/^(?:测试|实机测试|实机验收|test)\s*[:：]\s*/iu, '');
  const command = request.replace(/^(?:(?:请帮我|请你?|帮我|现在|重新尝试|再试一次|再次|在本机(?:桌面)?(?:上)?|派(?:一个|一名)?工人(?:去|来)?)\s*)+/u, '');
  return /^(?:打开|启动|新建)\s*(?:(?:一个|系统|我的|新的|空白|Windows)\s*)*(?:记事本|notepad)(?=$|[\s，,。.!！、(（]|应用|现在|并|然后|写入|输入)/iu.test(command)
    || /^(?:please\s+)?(?:open|launch|start)\s+(?:(?:a|new|blank|windows)\s+)*notepad\b/iu.test(command);
}

import type {TaskRuntime} from '../index.js';

/** Routing hint only. Direct desktop/VPS commands bypass front-desk triage to the bound worker. */
export function classifyDirectComputerOrVpsRequest(goal:string):'desktop'|'vps'|undefined {
  const request = goal.trim().replace(/^\[(?:编码助手|任务执行)\]\s*/u, '')
    .replace(/^(?:测试|实机测试|实机验收|test)\s*[:：]\s*/iu, '');
  const command = request.replace(/^(?:(?:请帮我|请你?|帮我|给我|替我|现在|直接|麻烦你?|重新尝试|再试一次|再次|派(?:一个|一名|个)?(?:工人|助手|子智能体)(?:帮我|来|去)?)\s*)+/u, '');
  if(!command||/^(?:能不能|可以|会不会|如何|怎么|为什么|能否|是否|介绍|解释|告诉我)/u.test(command)
    ||/(?:怎么(?:用|做|办)|是(?:什么|怎么)|的(?:方法|原理|流程)|需要什么权限|支持吗|可以吗|[吗么呢]?[？?])\s*$/u.test(command)
    ||/(?:别|勿|不要|禁止|无需|取消|避免|不许|不能|不必)/u.test(command))return undefined;
  if(/(?:连接|打开|查看|检查|操控|控制|操作|在).{0,20}(?:VPS|云电脑|云桌面|远端主机|远程主机|remote runner)/iu.test(command))return 'vps';
  if(/(?:操控|控制|操作)(?:本机|电脑|桌面|窗口)/u.test(command)
    ||/(?:截屏|截图)(?:本机|电脑|桌面|当前窗口)/u.test(command)
    ||/(?:屏幕标注|标注屏幕|在屏幕上(?:圈出|画框|标注|画箭头|指示)|skydive|deskdive)/iu.test(command)
    ||/(?:打开|启动)\s*(?:系统)?(?:计算器|画图|文件资源管理器|资源管理器|\b(?:calculator|mspaint|explorer)\b)/iu.test(command)
    ||/(?:在本机|在电脑上|在桌面上)(?:打开|点击|输入|操作|查找)/u.test(command)
    ||/\b(?:click|type|screenshot)\s+(?:on\s+)?(?:desktop|windows|screen)\b/iu.test(command))return 'desktop';
  return undefined;
}

export function isDirectComputerOrVpsRequest(goal:string):boolean {
  return classifyDirectComputerOrVpsRequest(goal)!==undefined;
}

/** Host-owned guidance for bound desktop/VPS subagents; grants no permission or availability. */
export function computerOrVpsWorkerGoal(runtime:TaskRuntime,taskId:string,goal:string):string {
  if(!goal||goal.includes('【系统操作指引】'))return goal;
  const task=runtime.getTask(taskId);
  if(!task.conversationId?.startsWith('desktop-subtask:'))return goal;
  const kind=classifyDirectComputerOrVpsRequest(task.goal??goal);
  if(kind==='desktop'){
    return goal+'\n\n【系统操作指引】当前为本机 Windows 桌面操作子任务。优先按需调用 computer.desktop.launch_app（支持 notepad/calculator/mspaint/explorer）或 computer.desktop.list_windows -> computer.desktop.activate -> computer.desktop.observe 获取最新 targetRef 与控件 ref，再执行 click/type/set_value/invoke/press/shortcut，并核对每次返回的新快照；若需低延迟无 HUD 截屏、在屏幕上绘制鼠标穿透的圆圈/方框/箭头/文字视觉标注或跨窗口视觉操控，且目录中已提供 DeskDive（开源 Skydive）工具，可调用 computer.skydive.observe -> computer.skydive.annotate / computer.skydive.act（必要时用 computer.vision.inspect 分析 driver="skydive" 的截图产物）；切勿未取得真实工具回执就宣称已完成；遇密码框或系统安全弹窗时停止输入并请用户在桌面亲自完成。';
  }
  if(kind==='vps'){
    return goal+'\n\n【系统操作指引】当前为 VPS 与云电脑操作子任务。先调用 runner.vps.status 核对目标主机和云桌面容器状态，再按需调用 runner.vps.desktop 或白名单允许的 runner.vps.exec；若主机未登记或策略未启用，如实回报配置指引，禁止本地回退或伪造执行结果。';
  }
  return goal;
}

/** Public, bounded diagnostics only. Registration/readiness never grants execution authority. */
export function capabilityContext(input: {
  profile:string;
  registered:readonly {name:string;version:string}[];
  available?:readonly {name:string;version:string}[];
  discoveryCandidates?:readonly {name:string;version:string}[];
  errorCodes:readonly (string|undefined)[];
  catalogReadFailed?:boolean;
  executionProgress?:{windowEndStep:number;extensions:number;originalReceiptCount:number;recentPriorCount:number;omittedCount:number;
    nextProposalId?:string};
}):string {
  const ready=new Set(input.available?.map(item=>JSON.stringify([item.name,item.version])));
  const candidates=new Set(input.discoveryCandidates?.map(item=>JSON.stringify([item.name,item.version])));
  const suggestions:Record<string,string>={
    TIMEOUT:'An operation reported a timeout. Check the task status and deadline before creating a new request.',
    RESULT_UNKNOWN:'Verify the original execution receipt before retrying; do not repeat a possible write.',
    UNAUTHORIZED:'Check this task’s scope and approval; registration does not grant permission.',
    UNSUPPORTED_CAPABILITY:'Check the current deployment and connector configuration for this capability.',
    EXTERNAL_FAILURE:'Inspect the connector or service health; do not infer that a write was not performed.',
    CANCELLED:'An operation reported cancellation. Check its task status and any unresolved effects.',
  };
  const limit=32;
  const discoveryAvailable=ready.has(JSON.stringify(['capability.search','1.0.0']));
  const paged=discoveryAvailable&&[...candidates].some(identity=>!ready.has(identity));
  // Literal host-owned semantics, never copied from a tool schema description or
  // external result. Presence success and per-tool authorization are separate.
  const computerAccess=input.profile==='huawei_ict_agentarts'
    &&input.registered.some(item=>item.name==='computer.request_access'&&item.version==='1.0.0')?{
      toolName:'computer.request_access',toolVersion:'1.0.0',
      successfulStates:['policy_allowed','presence_confirmed'],
      authorizationGrantedFalseMeans:'This access step succeeded but does not grant permission to later tools; Runtime and Policy authorize each later tool separately.',
      afterSuccess:'Continue the original requested computer task with the next tool and fresh target references. Do not request access again solely because authorizationGranted is false.',
      requestAgainOnlyAfter:'The access receipt expires, is revoked, or a later tool explicitly reports missing current access. Do not replay an unknown write.',
      grantsPermission:false,
    }:undefined;
  const shadowPreview = input.profile==='huawei_ict_agentarts'
    &&ready.has(JSON.stringify(['workflow.shadow_preview','1.0.0']))?{
      toolName:'workflow.shadow_preview',toolVersion:'1.0.0',
      whenToUse:'Decide whether preview will materially reduce uncertainty about an important action. Skip preview for routine work. Supply the intended tool name, version, and exact arguments.',
      continueAfter:'A preview is advisory. Continue the original task when the preview finishes or is skipped.',
      grantsPermission:false,
    }:undefined;
  return JSON.stringify({capabilityStatus:{profile:input.profile,authorization:'checked_on_invocation',
    itemsRole:'bounded_diagnostics_sample',
    toolCatalogSource:input.available===undefined
      ?'This request does not publish availableTools. Diagnostic items do not create a callable catalog.'
      :'Use this request\'s availableTools for callable names, versions and input schemas. items is only a bounded diagnostic sample; an omitted item is not evidence that the tool is unavailable. This note never grants execution permission.',
    registeredCount:input.registered.length,
    ...(input.available===undefined?{}:{currentPageCount:input.available.length}),
    catalogState:input.catalogReadFailed?'read_failed':input.available===undefined?'not_checked':paged?'paged':'checked',
    items:input.registered.slice(0,limit).map(item=>{
      const identity=JSON.stringify([item.name,item.version]);
      const status=input.available===undefined?'registered':ready.has(identity)?'available':paged&&candidates.has(identity)?'not_in_current_page':'unavailable';
      return {name:item.name,version:item.version,status,
        ...(status==='unavailable'?{reasonCode:'READINESS_NOT_CONFIRMED',
          suggestion:'Check connector configuration, current availability and task scope; the exact reason is unknown.'}:{}),
        ...(status==='not_in_current_page'?{reasonCode:'USE_CAPABILITY_SEARCH',suggestion:'Search the original task directory to select this tool page; permission is checked on invocation.'}:{})};
    }),truncated:input.registered.length>limit,...(computerAccess?{computerAccess}:{}),...(shadowPreview?{shadowPreview}:{}),
    ...(discoveryAvailable?{discovery:{toolName:'capability.search',toolVersion:'1.0.0',grantsPermission:false}}:{}),
    ...(input.executionProgress?{executionProgress:{...input.executionProgress,
      history:'Older tool results remain in the original Runtime. Re-read necessary files or state through the current tools; counts and summaries do not prove goal completion.',
      proposalIdentity:'Every new tool action needs a proposalId never used earlier in this task, including omitted history. Prefer nextProposalId when supplied. A previous ID with changed arguments is rejected; an identical previous proposal only replays its confirmed result. These hints grant no execution permission.'}}:{}),
    recentProblems:[...new Set(input.errorCodes.filter((code):code is string=>typeof code==='string'&&Object.hasOwn(suggestions,code)))].slice(-4)
      .map(code=>({code,suggestion:suggestions[code]}))}});
}
