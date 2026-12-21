import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {EventEmitter} from 'node:events';
import {createDraftQuitPreflight} from '../electron/draft-quit-preflight.js';
import {createSnapshotPublisher} from '../electron/snapshot-publisher.js';
import {createMailMonitorPreparation} from '../electron/mail-monitor-preparation.js';

test('accepted quit cancels only pending mail preparation before closing the Runtime',async()=>{
  const f=fixture(),preparation=createMailMonitorPreparation();f.context.mailMonitorPreparation=preparation;
  let finish,valid;const starting=preparation.run(context=>{valid=context.isCurrent;return new Promise(resolve=>{finish=resolve;});});
  await tick();f.app.quit();await starting;await tick();await tick();
  assert.equal(valid(),false);assert.equal(preparation.hasPending(),false);assert.equal(f.exited,true);
  finish();await tick();assert.equal(f.calls.filter(value=>value==='runtime-close').length,1);
});

test('an accepted mail configuration write blocks quit until its own completion',async()=>{
  const f=fixture(),preparation=createMailMonitorPreparation();f.context.mailMonitorPreparation=preparation;
  const finish=preparation.beginConfigurationChange();f.app.quit();await tick();
  assert.equal(f.exited,false);assert.equal(f.calls.includes('runtime-close'),false);assert.match(f.context.runtimeError,/邮箱配置正在更新/);
  finish();assert.equal(f.exited,false);f.app.quit();await tick();await tick();assert.equal(f.exited,true);
});

test('actual Main commits draft receipts before cleanup and normal window destruction cannot cancel final quit',async()=>{
  const f=fixture();
  const windows=[0,1].map(()=>Object.assign(new EventEmitter(),{isDestroyed:()=>false,
    webContents:Object.assign(new EventEmitter(),{mainFrame:{},isDestroyed:()=>false,executeJavaScript:async()=>true})}));
  f.context.draftQuitPreflight=createDraftQuitPreflight({windows:()=>windows,retry:()=>f.app.quit(),
    onFailure:error=>f.context.reportQuitFailure(error.message)});
  f.app.quit();await tick();await tick();
  assert.equal(f.exited,true);assert.equal(f.app.isQuitting,true);assert.equal(f.calls.filter(value=>value==='runtime-close').length,1);
  for(const win of windows){win.webContents.emit('destroyed');win.emit('closed');}
  assert.equal(f.app.isQuitting,true);assert.equal(f.context.runtimeError,'');
});

test('actual Main refuses cleanup if the final draft receipt cannot commit',async()=>{
  const f=fixture();let retries=0;
  f.context.wakeQuitHandled=true;f.context.voiceDisposed=true;
  f.context.draftQuitPreflight={allow(){retries++;return true;},commit:()=>false};
  f.app.quit();assert.equal(f.exited,false);assert.equal(f.calls.includes('runtime-close'),false);
  assert.equal(f.calls.includes('unregister-shortcuts'),false);assert.equal(retries,2);
});

test('a synchronous Runtime close failure after draft commit cancels and unfreezes retained pages',async()=>{
  const f=fixture();let resumed=0;
  const win=Object.assign(new EventEmitter(),{isDestroyed:()=>false,
    webContents:Object.assign(new EventEmitter(),{mainFrame:{},isDestroyed:()=>false,
      async executeJavaScript(script){if(script.includes('pa:cancel-quit'))resumed++;return true;}})});
  f.context.draftQuitPreflight=createDraftQuitPreflight({windows:()=>[win],retry:()=>f.app.quit(),
    onFailure:error=>f.context.reportQuitFailure(error.message)});
  f.context.runtimeApplication.close=()=>{throw Error('synthetic Runtime close failure');};
  f.app.quit();await tick();await tick();
  assert.equal(f.exited,false);assert.equal(f.app.isQuitting,false);assert.equal(resumed,1);
  assert.equal(win.webContents.eventNames().length,0);assert.match(f.context.runtimeError,/synthetic Runtime close failure/);
});

test('H6 close failure unlocks preflight drafts before retaining the original Runtime',async()=>{
  const f=fixture();let cancelled=0;
  Object.assign(f.context,{harnessEventsHost:{close:async()=>{throw Error('synthetic close failed');}},
    harnessExperienceLifetime:new AbortController(),draftQuitPreflight:{allow:()=>true,cancel(){cancelled++;}}});
  f.app.quit();await tick();await tick();
  assert.equal(cancelled,1);assert.equal(f.exited,false);
  assert.equal(f.calls.includes('runtime-close'),false);assert.match(f.context.runtimeError,/开发事件消费尚未停止/);
});

test('connector watches stop before local Laya decisions and Runtime close',async()=>{
  const f=fixture();
  Object.assign(f.context,{connectorWatchHost:{async close(){f.calls.push('connector-watch-close');}},
    connectorChangeHost:{async close(){f.calls.push('connector-change-close');}},
    workflowGraphComposition:{close(){f.calls.push('workflow-graph-close');}}});
  f.app.quit();await tick();await tick();await tick();
  assert.equal(f.exited,true);
  assert.ok(f.calls.indexOf('connector-watch-close')<f.calls.indexOf('connector-change-close'));
  assert.ok(f.calls.indexOf('connector-change-close')<f.calls.indexOf('runtime-close'));
  assert.ok(f.calls.indexOf('workflow-graph-close')>f.calls.indexOf('runtime-close'));
  assert.equal(f.calls.filter(call=>call==='workflow-graph-close').length,1);
  assert.equal(f.calls.filter(call=>call==='connector-watch-close').length,1);
});

test('connector decision shutdown failure retains Runtime and unlocks drafts',async()=>{
  const f=fixture();let cancelled=0;
  Object.assign(f.context,{connectorChangeHost:{async close(){throw Error('explicit synthetic failure');}},
    draftQuitPreflight:{allow:()=>true,cancel(){cancelled++;}}});
  f.app.quit();await tick();await tick();
  assert.equal(f.exited,false);assert.equal(cancelled,1);
  assert.equal(f.calls.includes('runtime-close'),false);assert.match(f.context.runtimeError,/连接器变化判断尚未停止/);
});

const main = readFileSync(process.env.QUIT_PREFLIGHT_MAIN_SOURCE || new URL('../electron/main.js', import.meta.url), 'utf8');
const ast = ts.createSourceFile('main.js', main, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
let callback;
function visit(node) {
  if (ts.isCallExpression(node) && node.expression.getText(ast) === 'app.on'
    && node.arguments[0]?.getText(ast) === "'before-quit'") callback = node.arguments[1].getText(ast);
  ts.forEachChild(node, visit);
}
visit(ast);
assert.ok(callback);
const declaration = name => ast.statements.find(node => ts.isFunctionDeclaration(node)
  && node.name?.text === name).getText(ast);
const tick = () => new Promise(resolve => setImmediate(resolve));

// Verbatim main callbacks; explicit Fake app, Runtime count and resource ports.
function fixture({count = 0, startup = 'ready', voiceFailure = false, liveUnknown = false} = {}) {
  const calls = [];
  let exited = false, voiceUnavailable = false, wakeUnavailable = false, context, beforeQuit;
  const voiceInput = {hasActive: () => false, async beginCapture() {
    if (voiceUnavailable) throw Error('disposed voice'); return {status: 'listening'};
  }, async dispose() {calls.push('voice-dispose');voiceUnavailable = true;
    if (voiceFailure) throw Error('unknown voice release');}};
  const wakeVoice = {hasActive: () => false, async enable() {
    if (wakeUnavailable) throw Error('disposed wake');return {phase: 'listening'};
  }, async dispose() {calls.push('wake-dispose');wakeUnavailable = true;}};
  const app = {isQuitting: false, quit() {
    calls.push('app-quit');const event = {prevented: false, preventDefault() {this.prevented = true;}};
    beforeQuit(event);if (!event.prevented) exited = true;
  }};
  const optional = ['voiceStartupHost','remoteMcpHost','remoteMcpConfig','remoteMcpManagement','remoteMcpClosing','referenceHost','proactiveHost','todoHost','notepadHost','mailHost','localLaya','mailConfig',
    'p5DeviceNotificationHost','notificationApplicationHost','p5Cognition','p5SystemObservationSource','knowledgeWatchHost','wikiSourceMonitor','modelApiHost',
    'privateConsumption','installedSkillsHost','pluginCatalogHost','privateMemory','learningStore','knowledgeSourceConfig','obsidianPairing','wikiImportHost','goalCloudHost','calendarMeetingHost',
    'mailAnalysisHost','mailMonitorPreparation','connectorConversationTools','githubConversationTools','competitionFactBridge','runtime','competitionCatalog','productTools','codingWorkspace',
    'publicReferenceConsent','feedsHost','f09FeedGraphHost','workflowGraphComposition','f15ReviewHost','f15ReviewOrigin','f15ReviewViewer','syntheticRepairHost','microphonePermissionGate','runtimeConnection','tray',
    'windowsControlHost','deskDiveHost','deskDiveClosing','deskDiveClosed','browserControlHost','browserControlClosing','computerVisionHost','computerVisionConfig','developerDeployment','developerSettings','toolPresenceHost','computerControlLease','imageWorkflowCatalog','systemObservationConversation','memoryWatchdog',
    'computerPreparing','harnessEventsHost','harnessEventsClosing','harnessContextHost','authorizationQuestionHost','authorizationIntentHost','nativeExecutionHost','connectorChangeHost','connectorWatchHost','connectorTriggersClosing',
    'f18ReviewCases','f18Workflow','f18ActiveRevision','f19IssueCases','f19Workflow','f19ActiveRevision',
    'f01Workflow','f22Configuration','f22Workflow','f25Configuration','f25Workflow','f08SourceChanges','f08SourceActions','f23DecisionConfiguration'];
  context = vm.createContext({...Object.fromEntries(optional.map(key => [key, undefined])),
    Promise, Error, setTimeout, clearTimeout, clearInterval, clearImmediate, console, app, voiceInput, wakeVoice,
    resourcePoll:undefined,eventContinuation:undefined,snapshotPublisher:createSnapshotPublisher({project:()=>({})}),
    submitting:new Set(),draftQuitPreflight:{allow:()=>true,commit:()=>true,cancel(){}},panelMaterial:{allowQuit:()=>true},
    runtimeStartup: {snapshot: () => ({state: startup})}, runtimeApplication: {activeTaskCount: count,
      close() {calls.push('runtime-close');}}, runtimeError: '', runtimeClosed: false,
    wakeQuitHandled: false, wakeQuitUnknown: false, wakeDisposal: undefined,
    voiceDisposed: false, voiceDisposal: undefined, voiceDisposalFailed: false,
    voiceStartupDisposed: false, voiceStartupDisposal: undefined,
    microphoneCaptureHost: {snapshot: () => ({busy: false})},
    liveVoice: liveUnknown ? {hasActive: () => true, async stop() {
      calls.push('live-stop');return {active: true, reason: 'Live 音频资源释放未确认'};
    }} : undefined,
    localServicesStopped: false, localServicesStopping: false, remoteMcpClosed: false, remoteMcpPendingQuit: undefined, referenceClosed: false,
    windowsControlClosed: false, windowsControlClosing: undefined, browserControlClosed:false,harnessEventsClosed:false,connectorTriggersClosed:false,
    todoClosed: false, notepadClosed: false, coordinationWatchInputs: new Map(), publicSkillSources: new Map(),
    poll: undefined, orbDragPoll: undefined, eventPoll: undefined, stopP5DeviceTelemetry() {calls.push('telemetry-stop');},
    globalShortcut: {unregisterAll() {calls.push('unregister-shortcuts');}},
    publish() {calls.push('publish');},
  });
  context.remoteMcpServices={dispose:()=>context.remoteMcpHost.dispose()};
  for (const name of ['stopWakeVoice','disposeWakeForQuit','reportPanelVoiceFailure','reportQuitFailure','stopOrbDrag']) {
    vm.runInContext(declaration(name), context);
  }
  beforeQuit = vm.runInContext(callback, context);
  return {context, calls, app, get exited() {return exited;}, voiceInput, wakeVoice};
}

test('an already active task refuses quit before permanent voice or wake disposal', async () => {
  const f = fixture({count: 1});f.app.quit();await tick();await tick();
  assert.equal(f.exited, false);assert.match(f.context.runtimeError, /Runtime 仍有活动任务/);
  assert.equal(f.context.app.isQuitting, false);
  assert.equal(f.calls.includes('voice-dispose'), false);assert.equal(f.calls.includes('wake-dispose'), false);
  assert.equal(f.calls.includes('telemetry-stop'), false);assert.equal(f.calls.includes('runtime-close'), false);
  assert.equal((await f.voiceInput.beginCapture()).status, 'listening');
  assert.equal((await f.wakeVoice.enable()).phase, 'listening');
});

test('actual Main releases optional vision before authorization and Runtime shutdown, including unbound configuration',async()=>{
  for(const bound of [false,true]){
    const f=fixture();
    f.context.computerVisionConfig={dispose(){f.calls.push('vision-config-dispose');}};
    f.context.computerVisionHost=bound?{close(){f.calls.push('vision-host-close');}}:undefined;
    f.context.authorizationQuestionHost={close(){f.calls.push('authorization-close');}};
    f.app.quit();await tick();await tick();await tick();
    assert.equal(f.exited,true);
    assert.ok(f.calls.indexOf('vision-config-dispose')<f.calls.indexOf('authorization-close'));
    assert.ok(f.calls.indexOf('authorization-close')<f.calls.indexOf('runtime-close'));
    if(bound)assert.ok(f.calls.indexOf('vision-host-close')<f.calls.indexOf('vision-config-dispose'));
  }
});

test('app.quit with a failed draft preflight preserves Runtime, tray and every host',async()=>{
  const f=fixture();f.context.draftQuitPreflight={allow:()=>false};f.app.quit();await tick();
  assert.equal(f.exited,false);assert.deepEqual(f.calls,['app-quit']);assert.equal(f.context.runtimeClosed,false);
});

test('an explicit quit cleanup failure unlocks drafts before reporting it',async()=>{
  const f=fixture();let cancelled=0;
  f.context.draftQuitPreflight={allow:()=>true,commit:()=>true,cancel(){cancelled++;}};
  f.context.remoteMcpHost={dispose:async()=>{throw Error('release failed');}};
  f.context.remoteMcpManagement={close(){}};f.app.quit();await tick();
  assert.equal(cancelled,1);assert.equal(f.exited,false);assert.equal(f.context.runtimeClosed,false);
  assert.match(f.context.runtimeError,/远程 MCP 关闭未确认/);
});

test('startup voice release failure resumes real draft preflight on every explicit quit without repeating disposal',async()=>{
  const f=fixture();let prepared=0,resumed=0,disposals=0,frozen=false;
  f.context.wakeQuitHandled=true;f.context.voiceDisposed=true;
  const win=Object.assign(new EventEmitter(),{isDestroyed:()=>false,
    webContents:Object.assign(new EventEmitter(),{mainFrame:{},isDestroyed:()=>false,
      async executeJavaScript(script){
        if(script.includes('pa:prepare-quit')){prepared++;frozen=true;}
        if(script.includes('pa:cancel-quit')){resumed++;frozen=false;}
        return true;
      }})});
  f.context.draftQuitPreflight=createDraftQuitPreflight({windows:()=>[win],retry:()=>f.app.quit(),
    onFailure:error=>f.context.reportQuitFailure(error.message)});
  f.context.voiceStartupHost={async dispose(){disposals++;throw Error('synthetic startup release failure');}};
  for(let attempt=1;attempt<=2;attempt++){
    f.app.quit();await tick();await tick();
    assert.equal(f.exited,false);assert.equal(f.app.isQuitting,false);assert.equal(frozen,false);
    assert.equal(prepared,attempt);assert.equal(resumed,attempt);assert.equal(disposals,1);
    assert.equal(f.context.voiceStartupDisposed,false);assert.equal(f.context.runtimeClosed,false);
    assert.equal(f.calls.includes('runtime-close'),false);assert.equal(f.calls.includes('unregister-shortcuts'),false);
    assert.equal(win.webContents.eventNames().length,0);assert.match(f.context.runtimeError,/启动语音资源释放未确认/);
  }
});

test('repeated quit while startup voice disposal is pending releases once and resumes accepted quit once',async()=>{
  const f=fixture();let release,disposals=0;
  f.context.wakeQuitHandled=true;f.context.voiceDisposed=true;
  f.context.voiceStartupHost={dispose(){disposals++;return new Promise(resolve=>{release=resolve;});}};
  f.app.quit();f.app.quit();assert.equal(disposals,1);assert.equal(f.exited,false);
  assert.equal(f.context.runtimeClosed,false);release();await tick();await tick();
  assert.equal(f.exited,true);assert.equal(f.context.voiceStartupDisposed,true);assert.equal(disposals,1);
  assert.equal(f.calls.filter(value=>value==='app-quit').length,3);
  assert.equal(f.calls.filter(value=>value==='runtime-close').length,1);
});

test('a task finishing does not resume a refused quit; the next explicit quit closes normally', async () => {
  const f = fixture({count: 1});f.app.quit();await tick();f.context.runtimeApplication.activeTaskCount = 0;
  await tick();assert.equal(f.exited, false);assert.equal(f.calls.includes('voice-dispose'), false);
  f.app.quit();await tick();await tick();await tick();assert.equal(f.exited, true);
  assert.equal(f.calls.filter(call => call === 'wake-dispose').length, 1);
  assert.equal(f.calls.filter(call => call === 'voice-dispose').length, 1);
  assert.equal(f.calls.filter(call => call === 'runtime-close').length, 1);
});

test('a zero-task quit retains the original cleanup sequence', async () => {
  const f = fixture();f.context.installedSkillsHost={close(){f.calls.push('installed-skills-close');}};
  f.app.quit();await tick();await tick();await tick();
  assert.equal(f.exited, true);assert.equal(f.context.voiceDisposed, true);
  assert.equal(f.context.wakeQuitHandled, true);assert.equal(f.context.runtimeClosed, true);
  assert.ok(f.calls.indexOf('wake-dispose') < f.calls.indexOf('voice-dispose'));
  assert.ok(f.calls.indexOf('voice-dispose') < f.calls.indexOf('runtime-close'));
  assert.equal(f.calls.filter(call=>call==='installed-skills-close').length,1);
  assert.ok(f.calls.indexOf('installed-skills-close') < f.calls.indexOf('runtime-close'));
});

test('accepted quit releases the active orb drag timer', async () => {
  const f = fixture(), cleared = [], timer = {};
  f.context.orbDragPoll = timer;
  f.context.clearInterval = value => cleared.push(value);
  f.app.quit();await tick();await tick();await tick();
  assert.equal(f.exited, true);
  assert.ok(cleared.includes(timer));
  assert.equal(f.context.orbDragPoll, undefined);
});

test('connector conversation permits close only after quit is accepted and before Runtime',async()=>{
  const f=fixture({count:1});f.context.connectorConversationTools={async close(){f.calls.push('connector-close');}};
  f.app.quit();await tick();assert.equal(f.calls.includes('connector-close'),false);
  f.context.runtimeApplication.activeTaskCount=0;f.app.quit();await tick();await tick();await tick();
  assert.equal(f.exited,true);assert.equal(f.calls.filter(x=>x==='connector-close').length,1);
  assert.ok(f.calls.indexOf('connector-close')<f.calls.indexOf('runtime-close'));
});

test('a bound NotificationHost survives refused quit and disposes once before Runtime on the next allowed quit',async()=>{
  const f=fixture({count:1});
  f.context.notificationApplicationHost={dispose(){f.calls.push('notification-dispose');}};
  f.app.quit();await tick();await tick();
  assert.equal(f.exited,false);assert.equal(f.context.app.isQuitting,false);
  assert.match(f.context.runtimeError,/Runtime 仍有活动任务/);
  assert.equal(f.calls.includes('notification-dispose'),false);
  assert.equal(f.calls.includes('runtime-close'),false);
  f.context.runtimeApplication.activeTaskCount=0;
  await tick();assert.equal(f.exited,false);assert.equal(f.calls.includes('notification-dispose'),false);
  f.app.quit();await tick();await tick();await tick();
  assert.equal(f.exited,true);assert.equal(f.context.runtimeClosed,true);
  assert.equal(f.calls.filter(call=>call==='notification-dispose').length,1);
  assert.equal(f.calls.filter(call=>call==='runtime-close').length,1);
  assert.ok(f.calls.indexOf('notification-dispose')<f.calls.indexOf('runtime-close'));
});

test('accepted quit releases the active orb drag timer', async () => {
  const f = fixture(), cleared = [], timer = {};
  f.context.orbDragPoll = timer;
  f.context.clearInterval = value => cleared.push(value);
  f.app.quit();await tick();await tick();await tick();
  assert.equal(f.exited, true);
  assert.ok(cleared.includes(timer));
  assert.equal(f.context.orbDragPoll, undefined);
});

test('accepted quit closes Wiki, pairing and installed Skills before Runtime; an active task refuses it',async()=>{
  const f=fixture({count:1});f.context.wikiSourceMonitor={close(){f.calls.push('wiki-monitor-close');}};
  f.context.wikiImportHost={close(){f.calls.push('wiki-import-close');}};
  f.context.obsidianPairing={close(){f.calls.push('obsidian-pairing-close');}};
  f.context.installedSkillsHost={close(){f.calls.push('installed-skills-close');}};
  f.app.quit();await tick();assert.equal(f.calls.includes('wiki-monitor-close'),false);
  assert.equal(f.calls.includes('wiki-import-close'),false);
  assert.equal(f.calls.includes('obsidian-pairing-close'),false);
  assert.equal(f.calls.includes('installed-skills-close'),false);
  f.context.runtimeApplication.activeTaskCount=0;f.app.quit();await tick();await tick();await tick();
  assert.equal(f.exited,true);assert.equal(f.calls.filter(call=>call==='wiki-monitor-close').length,1);
  assert.equal(f.calls.filter(call=>call==='wiki-import-close').length,1);
  assert.ok(f.calls.indexOf('wiki-import-close')<f.calls.indexOf('runtime-close'));
  assert.ok(f.calls.indexOf('wiki-monitor-close')<f.calls.indexOf('runtime-close'));
  assert.equal(f.calls.filter(call=>call==='obsidian-pairing-close').length,1);
  assert.equal(f.calls.filter(call=>call==='installed-skills-close').length,1);
  assert.ok(f.calls.indexOf('installed-skills-close')<f.calls.indexOf('runtime-close'));
  assert.ok(f.calls.indexOf('wiki-monitor-close')<f.calls.indexOf('obsidian-pairing-close'));
  assert.ok(f.calls.indexOf('obsidian-pairing-close')<f.calls.indexOf('runtime-close'));
});

test('Runtime startup guard keeps precedence over active-task preflight', async () => {
  const f = fixture({count: 1, startup: 'starting'});f.app.quit();await tick();
  assert.equal(f.exited, false);assert.equal(f.context.runtimeError, 'Runtime 正在连接，请稍后退出');
  assert.equal(f.calls.includes('wake-dispose'), false);assert.equal(f.calls.includes('voice-dispose'), false);
});

test('repeated quit shares pending remote MCP settlement and closes Runtime after it completes',async()=>{
  const f=fixture({count:1});
  let settle;
  f.context.remoteMcpManagement={close(){}};
  f.context.runtimeApplication.finishPendingRemoteMcpForExit=allow=>{
    f.calls.push('settle-mcp');
    assert.equal(allow(),true);
    return new Promise(resolve=>{
      settle=()=>{
        f.context.runtimeApplication.activeTaskCount=0;
        resolve();
      };
    });
  };
  f.app.quit();f.app.quit();
  assert.equal(f.calls.filter(call=>call==='settle-mcp').length,1);
  assert.equal(f.exited,false);
  assert.equal(f.calls.includes('runtime-close'),false);
  settle();
  await tick();await tick();
  assert.equal(f.exited,true);
  assert.equal(f.calls.filter(call=>call==='runtime-close').length,1);
});

test('MCP cleanup waits for active work and releases the connection before Runtime closes',async()=>{
  const f=fixture({count:1});let release;
  f.context.remoteMcpManagement={close(){f.calls.push('mcp-window-close');}};
  f.context.remoteMcpConfig={dispose(){f.calls.push('mcp-config-dispose');}};
  f.context.remoteMcpHost={dispose(){f.calls.push('mcp-dispose');return new Promise(resolve=>{release=resolve;});}};
  f.app.quit();await tick();assert.equal(f.calls.includes('mcp-dispose'),false);assert.equal(f.exited,false);
  f.context.runtimeApplication.activeTaskCount=0;f.app.quit();await tick();
  assert.equal(f.exited,false);assert.equal(f.calls.includes('runtime-close'),false);assert.equal(f.calls.includes('voice-dispose'),false);
  release();await tick();await tick();await tick();assert.equal(f.exited,true);
  assert.equal(f.calls.filter(call=>call==='mcp-dispose').length,1);
  assert.ok(f.calls.indexOf('mcp-window-close')<f.calls.indexOf('mcp-dispose'));
  assert.ok(f.calls.indexOf('mcp-config-dispose')<f.calls.indexOf('runtime-close'));
});

test('failed MCP release blocks quitting without automatically retrying or closing Runtime',async()=>{
  const f=fixture();f.context.remoteMcpManagement={close(){}};f.context.remoteMcpConfig={dispose(){assert.fail('release not confirmed');}};
  f.context.remoteMcpHost={async dispose(){f.calls.push('mcp-dispose');throw Error('synthetic release failure');}};
  f.app.quit();await tick();await tick();assert.equal(f.exited,false);assert.equal(f.calls.includes('runtime-close'),false);
  assert.equal(f.calls.filter(call=>call==='mcp-dispose').length,1);assert.equal(f.calls.filter(call=>call==='app-quit').length,1);
  assert.match(f.context.runtimeError,/远程 MCP 关闭未确认/);
});

test('Windows control closes once after active work and before Runtime; scoped permits close on final exit',async()=>{
  const f=fixture({count:1});let release;
  f.context.windowsControlHost={close(){f.calls.push('windows-close');return new Promise(resolve=>{release=resolve;});}};
  for(const name of ['developerDeployment','toolPresenceHost','computerControlLease','imageWorkflowCatalog','systemObservationConversation'])
    f.context[name]={close(){f.calls.push(name+'-close');}};
  f.app.quit();await tick();
  assert.equal(f.calls.includes('windows-close'),false);assert.equal(f.exited,false);
  f.context.runtimeApplication.activeTaskCount=0;f.app.quit();await tick();await tick();
  assert.equal(f.exited,false);assert.equal(f.calls.includes('runtime-close'),false);
  f.app.quit();await tick();assert.equal(f.calls.filter(call=>call==='windows-close').length,1);
  release();await tick();await tick();await tick();
  assert.equal(f.exited,true);assert.equal(f.context.windowsControlClosed,true);
  assert.ok(f.calls.indexOf('windows-close')<f.calls.indexOf('runtime-close'));
  for(const name of ['developerDeployment','toolPresenceHost','computerControlLease','imageWorkflowCatalog','systemObservationConversation'])
    assert.equal(f.calls.filter(call=>call===name+'-close').length,1);
});

test('actual Main awaits one browser close before Runtime and repeated pending quits share it',async()=>{
  const f=fixture({count:1});let release;
  f.context.browserControlHost={close(){f.calls.push('browser-close');return new Promise(resolve=>{release=()=>{f.calls.push('browser-close-confirmed');resolve();};});}};
  f.app.quit();await tick();assert.equal(f.calls.includes('browser-close'),false);assert.equal(f.exited,false);
  f.context.runtimeApplication.activeTaskCount=0;f.app.quit();await tick();await tick();
  assert.equal(f.calls.filter(call=>call==='browser-close').length,1);assert.equal(f.exited,false);
  assert.equal(f.context.browserControlClosed,false);assert.equal(f.calls.includes('runtime-close'),false);
  f.app.quit();f.app.quit();await tick();
  assert.equal(f.calls.filter(call=>call==='browser-close').length,1);assert.equal(f.calls.includes('runtime-close'),false);
  release();await tick();await tick();await tick();
  assert.equal(f.exited,true);assert.equal(f.context.browserControlClosed,true);
  assert.equal(f.calls.filter(call=>call==='browser-close').length,1);assert.equal(f.calls.filter(call=>call==='runtime-close').length,1);
  assert.ok(f.calls.indexOf('browser-close')<f.calls.indexOf('browser-close-confirmed'));
  assert.ok(f.calls.indexOf('browser-close-confirmed')<f.calls.indexOf('runtime-close'));
});

test('actual Main browser close failure blocks quit and retains Runtime without automatic close replay',async()=>{
  const f=fixture();let cancelled=0;
  f.context.draftQuitPreflight={allow:()=>true,commit:()=>true,cancel(){cancelled++;}};
  f.context.browserControlHost={async close(){f.calls.push('browser-close');throw Error('synthetic browser release not confirmed');}};
  f.app.quit();await tick();await tick();await tick();
  assert.equal(f.exited,false);assert.equal(f.app.isQuitting,false);assert.equal(f.context.runtimeClosed,false);
  assert.equal(f.context.browserControlClosed,false);assert.equal(f.context.browserControlClosing,undefined);
  assert.equal(f.calls.filter(call=>call==='browser-close').length,1);assert.equal(f.calls.includes('runtime-close'),false);
  assert.equal(f.calls.includes('unregister-shortcuts'),false);assert.equal(cancelled,1);
  assert.match(f.context.runtimeError,/浏览器控制进程停止尚未确认/);
});

test('the original final task guard still catches work that appears during cleanup', async () => {
  const f = fixture();f.context.wakeVoice = undefined;f.context.voiceInput = undefined;
  f.context.stopP5DeviceTelemetry = () => {f.context.runtimeApplication.activeTaskCount = 1;};
  f.app.quit();await tick();assert.equal(f.exited, false);
  assert.match(f.context.runtimeError, /Runtime 仍有活动任务/);assert.equal(f.calls.includes('runtime-close'), false);
});

test('unknown Live release still blocks quit without recursively retrying it', async () => {
  const f = fixture({liveUnknown: true});f.context.wakeVoice = undefined;f.context.voiceInput = undefined;
  f.app.quit();await tick();assert.equal(f.exited, false);
  assert.equal(f.calls.filter(call => call === 'app-quit').length, 1);
  assert.equal(f.context.liveVoice.hasActive(), true);assert.equal(f.context.runtimeError, 'Live 音频资源释放未确认');
});

test('unknown SIS release stays blocked and does not repeat permanent disposal', async () => {
  const f = fixture({voiceFailure: true});let cancelled=0;f.context.wakeVoice = undefined;
  f.context.draftQuitPreflight.cancel=()=>{cancelled++;};
  f.app.quit();await tick();assert.equal(f.exited, false);assert.equal(f.context.voiceDisposalFailed, true);
  assert.equal(cancelled,1);
  f.app.quit();await tick();assert.equal(f.exited, false);
  assert.equal(cancelled,2);assert.equal(f.context.runtimeClosed,false);
  assert.equal(f.calls.filter(call => call === 'voice-dispose').length, 1);
  assert.equal(f.context.runtimeError, '语音资源释放未确认');
});

// Original initialization/config/record functions; replace only dynamic imports with explicit Fake factories.
function reconfigurationFixture() {
  const f = fixture(), inputs = [], asr = [], panel = {isVisible: () => true, isMinimized: () => false, webContents: {id: 9}}, admin = {};
  const oldDispose = f.voiceInput.dispose;
  let oldDisposed = false;
  f.voiceInput.dispose = async () => {if (oldDisposed) return;oldDisposed = true;
    await oldDispose();f.context.runtimeApplication.activeTaskCount = 1;};
  f.wakeVoice.disable = async () => {};
  let configuration = {region: 'cn-north-4', projectId: 'synthetic-old'}, failInitialization = false;
  Object.assign(f.context, {panel, admin, workspace: undefined, competitionMode: true, client: {}, voiceConfigurationPending: false,
    voicePcmSource: undefined, sisPlaybackHost: undefined, panelHiding: false, voiceInitializationFailure: null,
    sisConfigHost: {snapshot: () => ({configured: true}), currentAccessKey:()=>undefined, current: () => configuration,
      configure(value) {configuration = value;f.calls.push('configure');}},
    desktopHost: {logVoicePlayback() {}}, taskGoals: new Map(), conversations: {add() {assert.fail('No Task');}},
    createDesktopSisPlaybackHost: () => ({async dispose() {f.calls.push('new-playback-dispose');}}),
    createDesktopWakeVoiceHost: () => ({hasActive: () => false, snapshot: () => ({phase: 'disabled'}), async disable() {},
      async dispose() {f.calls.push('new-wake-dispose');}}),
    fakeVoiceImport: async () => ({createVoicePcmFrameSourcePort: () => ({async dispose() {f.calls.push('new-source-dispose');}}),
      createHuaweiSisRecognitionPort: () => ({}), createHuaweiSisOutputPort: () => ({})}),
    fakeInputImport: async () => ({createDesktopVoiceInput() {
      if (failInitialization) throw Error('synthetic voice initialization failure');
      const controller = new AbortController();asr.push(controller);
      let active = false;
      const input = {hasActive: () => active, async beginCapture() {active = true;return {status: 'listening'};},
        async finishCapture() {return {status: 'recognizing'};},
        async dispose() {f.calls.push('new-voice-dispose');controller.abort();active = false;}};
      inputs.push(input);return input;
    }}),
  });
  const initialization = declaration('initializeSisVoice')
    .replace("await import('@personal-agent/voice')", 'await fakeVoiceImport()')
    .replace("await import('./voice-input.js')", 'await fakeInputImport()');
  vm.runInContext(initialization, f.context);
  let configure, record;
  const find = node => {
    if (ts.isIfStatement(node)) {
      const expression = node.expression.getText(ast);
      if (expression === "name === 'voice.configure' || name === 'voice.login'") configure = node.getText(ast);
      if (expression === "name.startsWith('voice.record.') || name === 'voice.play'") record = node.getText(ast);
    }
    ts.forEachChild(node, find);
  };
  find(ast);assert.ok(configure && record);
  const action = vm.runInContext(`(async function(sender,name,payload){${configure}\n${record}})`, f.context);
  return {...f, get exited() {return f.exited;}, inputs, asr,
    invoke: (name, payload) => action(['voice.configure','voice.login'].includes(name) ? admin : panel, name, payload),
    fail(value) {failInitialization = value;},
    async refuseLateQuit() {
      f.app.quit();await tick();await tick();await tick();
      assert.equal(f.exited, false);assert.match(f.context.runtimeError, /活动任务/);
      f.context.runtimeApplication.activeTaskCount = 0;
    },
  };
}

test('a legitimate reconfiguration after late refused quit disposes the new voice and aborts its pending recognition', async () => {
  const f = reconfigurationFixture();await f.refuseLateQuit();
  await f.invoke('voice.configure', {region: 'cn-north-4', projectId: 'synthetic-new'});
  await f.invoke('voice.record.start');await f.invoke('voice.record.finish');
  assert.equal(f.inputs[0].hasActive(), true);assert.equal(f.asr[0].signal.aborted, false);
  f.app.quit();await tick();await tick();await tick();
  assert.equal(f.exited, true);assert.equal(f.asr[0].signal.aborted, true);
  assert.equal(f.inputs[0].hasActive(), false);
  assert.equal(f.calls.filter(call => call === 'voice-dispose').length, 1);
  assert.equal(f.calls.filter(call => call === 'new-voice-dispose').length, 1);
  assert.ok(f.calls.indexOf('new-voice-dispose') < f.calls.indexOf('runtime-close'));
});

test('failed reinitialization retains the old quit cleanup receipt and permits only a later successful new host cleanup', async () => {
  const f = reconfigurationFixture();await f.refuseLateQuit();
  const oldReceipt = f.context.voiceDisposal;f.fail(true);
  await assert.rejects(() => f.invoke('voice.configure', {region: 'cn-north-4', projectId: 'synthetic-new'}),
    /SIS 配置已保存，但语音适配器启动失败/);
  assert.equal(f.context.voiceInput, undefined);assert.equal(f.inputs.length, 0);
  assert.equal(f.context.voiceDisposal, oldReceipt);assert.equal(f.context.voiceDisposed, true);
  assert.equal(f.calls.filter(call => call === 'new-source-dispose').length, 1);
  assert.equal(f.exited, false);
  f.fail(false);await f.invoke('voice.configure', {region: 'cn-north-4', projectId: 'synthetic-retry'});
  await f.invoke('voice.record.start');await f.invoke('voice.record.finish');
  f.app.quit();await tick();await tick();await tick();
  assert.equal(f.asr[0].signal.aborted, true);assert.equal(f.exited, true);
  assert.equal(f.calls.filter(call => call === 'new-voice-dispose').length, 1);
});

test('unknown old voice cleanup still refuses reconfiguration and never publishes a replacement', async () => {
  const f = reconfigurationFixture();f.context.wakeVoice = undefined;
  f.context.voiceInput = undefined;f.context.sisPlaybackHost = {};
  f.context.voiceDisposalFailed = true;
  await assert.rejects(() => f.invoke('voice.configure', {region: 'cn-north-4', projectId: 'synthetic-new'}), /释放未确认/);
  assert.equal(f.inputs.length, 0);assert.equal(f.calls.includes('configure'), false);
  assert.equal(f.context.voiceDisposalFailed, true);
});
