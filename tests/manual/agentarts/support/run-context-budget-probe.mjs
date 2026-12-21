import {mkdir,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {AgentArtsCloudAgentPort} from '@personal-agent/coordination';

if(process.env.PA_MANUAL_CONTEXT_BUDGET_LIVE!=='1')throw Error('Explicit live synthetic probe authorization required');
const {PA_AGENTARTS_GATEWAY_URL:gatewayUrl,PA_AGENTARTS_RUNTIME_NAME:runtimeName,
  PA_AGENTARTS_AUTHORIZATION:authorization,PA_AGENTARTS_WORKFLOW_GOAL_INPUT:workflowGoalInput,
  PA_AGENTARTS_INVOKE_MODE:mode}=process.env;
if(!gatewayUrl||!runtimeName||!authorization)throw Error('Trusted AgentArts configuration unavailable');
const invokeMode=mode??'published';
if(!['published','debug'].includes(invokeMode))throw Error('Invalid configured invoke mode');

const first='SYNTHETIC-HEAD-8427',last='SYNTHETIC-TAIL-6139';
const goal='本次为合成上下文验证。请仅返回首尾两个标记，中间用空格连接。只回答文字，不请求工具。\n'+first+'\n'
  +Array.from({length:180},(_,i)=>`模拟记录 ${i+1} · 蓝色虚构项目的只读验收填充材料。\n`).join('')+last;
const startedAt=new Date().toISOString();
const report={profile:'huawei_ict_agentarts',dataClass:'synthetic',invokeMode,startedAt,networkCalls:0,
  result:'not_sent',outputReservation:'unverified',modelUsage:'unverified'};
const request={taskId:'synthetic-context-budget-'+randomUUID(),revision:1,goal,
  deadline:new Date(Date.now()+60000).toISOString(),signal:AbortSignal.timeout(60000)};
const call=new AgentArtsCloudAgentPort({gatewayUrl,runtimeName,invokeMode,
  ...(workflowGoalInput?{workflowGoalInput}:{})},{read:async()=>authorization},async(url,init)=>{
  const body=JSON.parse(init.body);
  const input=workflowGoalInput?body.inputs?.[workflowGoalInput]:body.query;
  if(report.networkCalls!==0||input!==goal||Object.keys(body).length!==1
    ||new URL(url).origin!==new URL(gatewayUrl).origin)throw Error('Unexpected synthetic request shape');
  if(Buffer.byteLength(init.body)!==report.visibleRequest.utf8Bytes)throw Error('Serialized request changed');
  report.networkCalls++;
  const response=await fetch(url,{...init,redirect:'error'});
  report.httpStatus=response.status;
  for(const header of ['x-request-id','x-trace-id','x-apig-request-id','traceparent']){
    const value=response.headers.get(header);
    if(value&&/^[a-f0-9-]{16,80}$/i.test(value))(report.responseIds??={})[header]=value;
  }
  return response;
},undefined,undefined,diagnostic=>{report.diagnostic=diagnostic;});
try {
  report.visibleRequest=call.measureVisibleRequest(request);
  const result=await call.invoke(request);
  report.result=result.kind==='text'&&result.text.includes(first)&&result.text.includes(last)
    ?'markers_confirmed':'markers_not_confirmed';
} catch {
  report.result='request_failed';
} finally {
  call.close();
  report.finishedAt=new Date().toISOString();
  const output=new URL('../../../../.cache/agentarts-context-budget/',import.meta.url);
  await mkdir(output,{recursive:true});
  await writeFile(new URL(startedAt.replaceAll(':','-')+'.json',output),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
  if(report.result!=='markers_confirmed')process.exitCode=1;
}
