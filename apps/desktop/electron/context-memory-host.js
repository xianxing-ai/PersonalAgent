/** The AgentArts payload is visible here; the provider's hidden model request is not. */
export function createDesktopContextMemoryHost({configuration,readDeployment,readApplication,readFactHost,readLearningHost,runtimeModule}) {
  if(!configuration)return undefined;
  const {deploymentVersion,modelRef,contextWindowTokens,maxOutputTokens,safetyMarginTokens,unmeasuredInputLimitBytes}=configuration;
  if(!/^[A-Za-z0-9_.-]{1,128}$/.test(deploymentVersion??'')||typeof modelRef!=='string'||!modelRef.trim()
    ||![contextWindowTokens,maxOutputTokens,unmeasuredInputLimitBytes].every(value=>Number.isSafeInteger(value)&&value>0)
    ||!Number.isSafeInteger(safetyMarginTokens)||safetyMarginTokens<0
    ||maxOutputTokens+safetyMarginTokens>=contextWindowTokens||unmeasuredInputLimitBytes>1_000_000)
    throw Error('AgentArts 记忆预算配置无效');
  const fact=runtimeModule.createContextFactSource({
    readMemory:()=>readFactHost()?.publicMemory,
    readCurrent:ref=>readFactHost()?.readCurrentPublicFact(ref)
  });
  const preferences=query=>query.scope.destination==='local'?(readLearningHost()?.readContextPreferences(query.goal)??[])
    .filter(note=>Number.isFinite(Date.parse(note.at))).map(note=>({
      id:note.id,kind:'preference',content:note.text,createdAt:note.at,sensitivity:'private',confirmation:'user_confirmed'
    })):[];
  const preference=runtimeModule.createContextMemorySource({kind:'preference',retrieve:preferences,
    readCurrent:(id,query)=>preferences(query).find(note=>note.id===id)});
  const resolver=runtimeModule.createContextMemoryResolver({
    sources:[fact,preference],profile:{providerRef:'agentarts',modelRef,contextWindowTokens,maxOutputTokens,safetyMarginTokens,
      unmeasuredInputLimitBytes},
    measureRequest:request=>{
      if(readDeployment()!==deploymentVersion||request.executionModel?.modelId!==modelRef)
        throw Error('AgentArts 记忆预算的目标部署或模型已变化');
      return readApplication().measureAgentArtsVisibleRequest(request);
    }
  });
  return {resolve(input){
    const request=input.buildRequest('');
    if(readDeployment()!==deploymentVersion||request.executionModel?.modelId!==modelRef)
      return Promise.resolve(undefined);
    return resolver.resolve(input);
  }};
}
