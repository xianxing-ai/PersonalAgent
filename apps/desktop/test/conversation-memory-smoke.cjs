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
  const size=process.env.PA_CONTEXT_MEMORY_BENCHMARK==='100000'?100000:process.env.PA_CONTEXT_MEMORY_BENCHMARK==='1'?10000:0;
  const benchmark=size>0;
  const sessions=[session(panel,'panel','当前会话',false),session(workspace,'workspace','工作台',false),
    session(archive,'panel','归档研发',true)];
  const messages=[message('m1',panel,'SQLite 当前笔记'),message('m2',archive,'SQLite 旧会话 <img>')];
  if(benchmark)for(let i=0;i<size/100;i++){
    const id='desktop-panel:aaaaaaaa-aaaa-4aaa-8aaa-'+String(i).padStart(12,'0');
    sessions.push(session(id,'panel','基准会话 '+i,true));
    for(let j=0;j<100;j++){
      messages.push(message('load-'+(i*100+j),id,'记录 loaditem'+(i*100+j)+' 合成会话历史内容'));
    }
  }
  const historyFile=join(userData,'conversations.json');
  writeFileSync(historyFile,JSON.stringify({version:4,turns:[],preferences:[],sessions,activeSessions:{panel,workspace},messages}));
  if(benchmark){
    const {Conversations}=await import('../electron/conversations.js');
    const original=new Conversations(historyFile);
    try {original.addLiveMessage(message('extra',panel,'用于触发会话库迁移的独立消息'));}
    finally {original.close();}
  }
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
    const deniedIndex=await panelPage.evaluate(()=>window.desktop.invoke('memory.history.index.configure',{action:'enable'}));
    assert.equal(deniedIndex.ok,false);
    const opening=app.waitForEvent('window');
    assert.equal((await panelPage.evaluate(()=>window.desktop.invoke('admin.open',{page:'memory'}))).ok,true);
    const admin=await opening;
    await admin.waitForURL(/mode=admin/);
    const nav=admin.locator('.side [data-page="memory"]');
    if(await nav.getAttribute('aria-current')!=='page')await nav.click();
    const measureHistory=()=>admin.evaluate(async ({count,size})=>{
        const form=document.querySelector('[data-history-search]');
        const button=form.querySelector('button');
        const results=document.querySelector('[data-history-results]');
        async function measure(text,expected){
          form.elements.query.value=text;
          const start=performance.now();
          await new Promise((resolve,reject)=>{
            const timeout=setTimeout(()=>{observer.disconnect();reject(Error('History render timed out'));},30000);
            const observer=new MutationObserver(()=>{
              if(button.disabled)return;
              observer.disconnect();clearTimeout(timeout);resolve();
            });
            observer.observe(button,{attributes:true,attributeFilter:['disabled']});
            form.requestSubmit();
          });
          const elapsed=performance.now()-start;
          if(results.children.length!==expected||!results.textContent.includes(text))throw Error('Unexpected history results for '+text);
          return elapsed;
        }
        const coldMs=await measure('loaditem0',1);
        const warm=[];
        for(let i=0;i<count;i++)warm.push(await measure(i%5===0?'记录':'loaditem'+((i*47)%size),i%5===0?10:1));
        warm.sort((a,b)=>a-b);
        const percentile=p=>Math.round(warm[Math.ceil(warm.length*p)-1]*100)/100;
        return {coldMs:Math.round(coldMs*100)/100,p50Ms:percentile(.5),p95Ms:percentile(.95),p99Ms:percentile(.99)};
    },{count:200,size});
    if(benchmark)console.log(JSON.stringify({path:'Desktop form through IPC to rendered results',
      documents:messages.length+1,queries:200,...await measureHistory()}));
    const recall=await admin.evaluate(()=>window.desktop.invoke('memory.history.search',{query:'SQLite'}));
    assert.equal(recall.ok,true,recall.error);
    assert.equal(recall.value.hits.length,2);
    await admin.getByRole('textbox',{name:'会话历史关键词'}).fill('SQLite');
    await admin.getByRole('button',{name:'检索会话'}).click();
    await admin.getByText('SQLite 旧会话 <img>',{exact:true}).waitFor();
    await admin.getByText('SQLite 当前笔记',{exact:true}).waitFor();
    assert.equal(await admin.locator('[data-history-results] img').count(),0);
    {
      const initial=await admin.evaluate(()=>window.desktop.invoke('memory.history.index.status'));
      assert.equal(initial.value.mode,'disabled');
      const indexingStarted=Date.now();
      await admin.getByRole('button',{name:'启用或恢复索引'}).click();
      const expires=Date.now()+(size>10000?240000:60000);
      let ready;
      while(Date.now()<expires) {
        const result=await admin.evaluate(()=>window.desktop.invoke('memory.history.index.status'));
        if(result.ok&&result.value.phase==='idle'&&result.value.archived===size/100+1){ready=result.value;break;}
        if(!result.ok||result.value.phase==='error')throw Error('Background history index did not start: '+JSON.stringify(result));
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      assert.ok(ready,'Background history index did not settle');
      if(benchmark)console.log(JSON.stringify({path:'Desktop encrypted background index',documents:messages.length+1,
        buildMs:Date.now()-indexingStarted,queries:200,...await measureHistory()}));
      await admin.getByRole('button',{name:'暂停索引'}).click();
      await admin.getByText('后台索引已暂停。',{exact:false}).waitFor();
      const paused=await admin.evaluate(()=>window.desktop.invoke('memory.history.search',{query:'SQLite'}));
      assert.equal(paused.value.hits.length,2,JSON.stringify(paused.value.hits));
      await admin.getByRole('button',{name:'清除索引'}).click();
      await admin.getByText('后台索引已关闭',{exact:true}).waitFor();
      const afterClear=await admin.evaluate(()=>window.desktop.invoke('memory.history.search',{query:'SQLite'}));
      assert.equal(afterClear.value.hits.length,2);
    }
    console.log('PASS: the actual Desktop settings recall two original conversations through trusted IPC');
  }finally{if(tracked)await closeDesktop(app);else await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
