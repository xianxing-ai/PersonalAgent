import assert from 'node:assert/strict';
import test from 'node:test';
import {checkContextBudgetEvidence} from './check-context-budget-evidence.mjs';

const config={profile:'huawei_ict_agentarts',dataClass:'synthetic',deploymentVersion:'fixture-v1',modelRef:'model-v1',
  tokenizerRef:'tokenizer-v1',contextWindow:8192,visibleRequestBytes:1800};
const request=(name,reserved,input,used,finish,result)=>{
  const requestId='request-'+name;
  return {...config,case:name,reservedOutputTokens:reserved,inputTokens:input,networkCalls:1,requestId,result,
    markersConfirmed:result==='completed',trace:{...config,traceId:'trace-'+name,requestId,inputTokens:input,
      outputTokens:used,maxOutputTokens:reserved,finishReason:finish}};
};
const sample=()=>({cases:[
  request('normal',256,1000,32,'stop','completed'),
  request('output_limit',8,1000,8,'length','truncated'),
  {...config,case:'before_send_overflow',reservedOutputTokens:256,inputTokens:8000,networkCalls:0}
]});

test('matches correlated usage, actual output limit and zero-send overflow',()=>{
  assert.deepEqual(checkContextBudgetEvidence(sample()),{status:'matching_receipts',issues:[]});
});

test('old HTTP receipt and invalid correlations cannot pass',()=>{
  assert.deepEqual(checkContextBudgetEvidence({httpStatus:200,errorCode:'EXTERNAL_FAILURE'}),
    {status:'incomplete',issues:['missing_or_duplicate_case']});
  const bundle=sample();
  const [normal,limited,overflow]=bundle.cases;
  normal.trace.requestId='foreign-request';
  limited.trace.maxOutputTokens=256;
  limited.result='completed';
  overflow.networkCalls=1;
  assert.deepEqual(checkContextBudgetEvidence(bundle),{status:'incomplete',
    issues:['trace_not_correlated','provider_budget_unverified','truncation_unverified','overflow_not_proven']});
});
