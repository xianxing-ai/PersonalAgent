import {createHash} from 'node:crypto';
import {ProtocolError} from '@personal-agent/contracts';
import {contextBudgetManager,planContext} from '@personal-agent/context';
import type {ContextCandidate,ContextMeasurement,ContextQuery,ContextSourceKind,ModelContextProfile} from '@personal-agent/context';
import type {CoordinationRequest} from '@personal-agent/coordination';

export interface ContextMemorySource {
  readonly kind: ContextSourceKind;
  retrieve(query:ContextQuery):Promise<readonly ContextCandidate[]>;
  assertCurrent(candidate:ContextCandidate,query:ContextQuery):void;
}

export interface ContextMemoryRequest extends ContextQuery {
  /** Safe for hypothetical measurements. Only Runtime dispatches the resulting request. */
  buildRequest(context:string):CoordinationRequest;
  fitsTransport(context:string):boolean;
}

export interface RuntimeContextMemoryPort {
  resolve(request:ContextMemoryRequest):Promise<ContextMemoryResolution|undefined>;
}

export interface ContextMemoryResolution {
  readonly context:string;
  readonly sourceDigest:string;
  assertCurrent(request:CoordinationRequest):void;
}

export function createContextMemoryResolver(options:{
  readonly sources:readonly ContextMemorySource[];
  readonly profile:ModelContextProfile;
  readonly measureRequest:(request:CoordinationRequest)=>ContextMeasurement;
  readonly now?:()=>number;
}):RuntimeContextMemoryPort {
  const sources=new Map(options.sources.map(source=>[source.kind,source]));
  if(sources.size!==options.sources.length)throw new TypeError('Duplicate context memory source kinds');
  const now=options.now??Date.now;
  const profile=Object.freeze({...options.profile});
  const measureRequest=options.measureRequest;
  return {async resolve(input){
    if(input.scope.audience==='subagent')return undefined;
    const query:ContextQuery={goal:input.goal,currentUserMessage:input.currentUserMessage,
      scope:Object.freeze({...input.scope})};
    const checkScope=()=>{
      if(query.scope.signal.aborted)throw new ProtocolError('CANCELLED','Context memory read cancelled');
      if(!(now()<Date.parse(query.scope.deadline)))throw new ProtocolError('TIMEOUT','Context memory read expired');
    };
    checkScope();
    const batches=await Promise.all([...sources.values()].map(async source=>{
      const candidates=structuredClone(await source.retrieve(query));
      if(candidates.some(candidate=>candidate.sourceKind!==source.kind))
        throw new ProtocolError('INVALID_ARGUMENT','Context memory candidate has a mismatched source');
      return candidates;
    }));
    checkScope();
    const candidates=batches.flat();
    if(!candidates.length)return undefined;
    const plan=planContext({candidates,requiredIds:[],scope:query.scope,now:now(),profile,
      measure:context=>measureRequest(input.buildRequest(context)),fitsTransport:input.fitsTransport});
    if(!plan.selected.length)return undefined;
    const digest=createHash('sha256').update(JSON.stringify([plan.context,
      plan.selected.map(item=>[item.id,item.sourceKind,item.sensitivity,item.validUntil,item.evidence])])).digest('hex');
    const measurement=measureRequest(input.buildRequest(plan.context));
    const assertCurrent=(request:CoordinationRequest)=>{
      checkScope();
      for(const candidate of plan.selected) {
        if(candidate.validUntil!==undefined&&!(Date.parse(candidate.validUntil)>now()))
          throw new ProtocolError('REVISION_CONFLICT','Context memory source expired');
        const current:unknown=sources.get(candidate.sourceKind)!.assertCurrent(structuredClone(candidate),query);
        if(current!==undefined) {
          void Promise.resolve(current).catch(()=>undefined);
          throw new ProtocolError('INVALID_ARGUMENT','Context memory guard must be synchronous');
        }
      }
      const latest=measureRequest(request);
      contextBudgetManager.assertFits(plan.budgetPlan,latest);
      if(JSON.stringify(latest)!==JSON.stringify(measurement))
        throw new ProtocolError('REVISION_CONFLICT','Context memory request measurement changed');
    };
    assertCurrent(input.buildRequest(plan.context));
    return {context:plan.context,sourceDigest:digest,assertCurrent};
  }};
}
