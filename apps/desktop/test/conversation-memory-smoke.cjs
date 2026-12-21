const assert=require('node:assert/strict');
const {mkdtempSync,writeFileSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {_electron}=require('playwright');
const {closeDesktop,trackOwnedDesktop}=require('../../../tests/manual/agentarts/desktop-pelican-default-live.cjs');

(async()=>{
  const root=resolve(__dirname,'../../..');
  const userData=mkdtempSync(join(tmpdir(),'pa-conversation-memory-smoke-'));
  const bootstrap=join(userData,'bootstrap.cjs');
  const main=pathToFileURL(join(root,'apps/desktop/electron/main.js')).href;
  writeFileSync(bootstrap,`require(${JSON.stringify(join(__dirname,'laya-settings-bootstrap.cjs'))})
    .runLayaSmokeBootstrap(()=>import(${JSON.stringify(main)})).catch(()=>process.exit(1));\n`);
  const stamp='2026-01-01T00:00:00.000Z';
  const panel='desktop-panel',workspace='desktop-workspace',archive='desktop-panel:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const session=(id,surface,title,archived)=>({id,surface,title,archived,createdAt:stamp,draft:''});
  const message=(id,conversationId,text)=>({id,conversationId,text,sessionId:'fixture',role:'user',createdAt:stamp,surface:'panel'});
  writeFileSync(join(userData,'conversations.json'),JSON.stringify({version:4,turns:[],preferences:[],
    sessions:[session(panel,'panel','当前会话',false),session(workspace,'workspace','工作台',false),
      session(archive,'panel','归档研发',true)],
    activeSessions:{panel,workspace},messages:[message('m1',panel,'SQLite 当前笔记'),message('m2',archive,'SQLite 旧会话 <img>')]}));
  const env=Object.fromEntries(['SystemRoot','WINDIR','TEMP','TMP','USERPROFILE','HOMEDRIVE','HOMEPATH',
    'APPDATA','LOCALAPPDATA','PATH','COMSPEC'].filter(key=>process.env[key]).map(key=>[key,process.env[key]]));
  Object.assign(env,{PA_RUNTIME_PROFILE:'huawei_ict_agentarts',PA_DESKTOP_TEST_USER_DATA:userData,
    PA_AGENTARTS_GATEWAY_URL:'https://fixture.huaweicloud-agentarts.com',PA_AGENTARTS_RUNTIME_NAME:'synthetic',
    PA_AGENTARTS_AUTHORIZATION:'Bearer synthetic-context-smoke'});
  const executablePath=join(root,'node_modules/electron/dist/electron.exe'),started=Date.now();
  const app=await _electron.launch({executablePath,args:[bootstrap],env}),attempt={};
  let tracked=false;
  try {
    trackOwnedDesktop(app,{executablePath,mainProcessId:await app.evaluate(()=>process.pid)},attempt,started);
    tracked=true;
    await app.firstWindow();
    const orb=app.windows().find(page=>page.url().includes('mode=orb'));
    assert.equal((await orb.evaluate(()=>window.desktop.invoke('orb.open'))).ok,true);
    const panelPage=app.windows().find(page=>page.url().includes('mode=panel'));
    await panelPage.waitForSelector('#send');
    const denied=await panelPage.evaluate(()=>window.desktop.invoke('memory.history.search',{query:'SQLite'}));
    assert.equal(denied.ok,false);
    const opening=app.waitForEvent('window');
    assert.equal((await panelPage.evaluate(()=>window.desktop.invoke('admin.open',{page:'memory'}))).ok,true);
    const admin=await opening;
    await admin.waitForURL(/mode=admin/);
    const recall=await admin.evaluate(()=>window.desktop.invoke('memory.history.search',{query:'SQLite'}));
    assert.equal(recall.ok,true,recall.error);
    assert.equal(recall.value.hits.length,2);
    const nav=admin.locator('.side [data-page="memory"]');
    if(await nav.getAttribute('aria-current')!=='page')await nav.click();
    await admin.getByRole('textbox',{name:'会话历史关键词'}).fill('SQLite');
    await admin.getByRole('button',{name:'检索会话'}).click();
    await admin.getByText('SQLite 旧会话 <img>',{exact:true}).waitFor();
    await admin.getByText('SQLite 当前笔记',{exact:true}).waitFor();
    assert.equal(await admin.locator('[data-history-results] img').count(),0);
    console.log('PASS: the actual Desktop settings recall two original conversations through trusted IPC');
  }finally{if(tracked)await closeDesktop(app);else await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
