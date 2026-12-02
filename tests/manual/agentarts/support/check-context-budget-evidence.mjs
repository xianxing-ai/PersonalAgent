import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9_.:@/-]{1,160}$/.test(value);
const nonnegative=value=>Number.isSafeInteger(value)&&value>=0;
const positive=value=>nonnegative(value)&&value>0;

/** Checks redacted receipts from a trusted capture. It neither authenticates an input file nor calls the platform. */
export function checkContextBudgetEvidence(bundle) {
  const cases=bundle?.cases;
  const issues=new Set();
  const names=['normal','output_limit','before_send_overflow'];
  if(!Array.isArray(cases)||cases.length!==names.length||names.some(name=>cases.filter(row=>row?.case===name).length!==1))
    return {status:'incomplete',issues:['missing_or_duplicate_case']};
  const normal=cases.find(row=>row.case==='normal');
  const requestIds=new Set();
  for(const receipt of cases){
    const {deploymentVersion,modelRef,tokenizerRef,contextWindow,reservedOutputTokens,
      inputTokens,visibleRequestBytes,networkCalls,requestId,trace}=receipt;
    if(receipt.dataClass!=='synthetic'||receipt.profile!=='huawei_ict_agentarts')issues.add('invalid_scope');
    if(![deploymentVersion,modelRef,tokenizerRef].every(identifier)||!positive(contextWindow)
      ||!positive(reservedOutputTokens)||reservedOutputTokens>=contextWindow||!positive(visibleRequestBytes))
      issues.add('missing_budget_configuration');
    if(deploymentVersion!==normal.deploymentVersion||modelRef!==normal.modelRef||tokenizerRef!==normal.tokenizerRef
      ||contextWindow!==normal.contextWindow)issues.add('configuration_changed');
    if(!nonnegative(inputTokens))issues.add('input_tokens_unverified');
    if(receipt.case==='before_send_overflow'){
      if(networkCalls!==0||trace!==undefined||!nonnegative(inputTokens)||inputTokens<=contextWindow-reservedOutputTokens)
        issues.add('overflow_not_proven');
      continue;
    }
    if(networkCalls!==1||!identifier(requestId)||requestIds.has(requestId))issues.add('request_not_unique');
    requestIds.add(requestId);
    if(!trace||!identifier(trace.traceId)||trace.requestId!==requestId||trace.deploymentVersion!==deploymentVersion
      ||trace.modelRef!==modelRef||trace.tokenizerRef!==tokenizerRef)issues.add('trace_not_correlated');
    if(inputTokens>contextWindow-reservedOutputTokens)issues.add('input_exceeds_window');
    if(!trace||!nonnegative(trace.inputTokens)||trace.inputTokens!==inputTokens
      ||!nonnegative(trace.outputTokens)||trace.outputTokens>reservedOutputTokens||trace.maxOutputTokens!==reservedOutputTokens)
      issues.add('provider_budget_unverified');
    if(receipt.case==='normal'&&(trace?.finishReason!=='stop'||receipt.result!=='completed'||receipt.markersConfirmed!==true))
      issues.add('normal_completion_unverified');
    if(receipt.case==='output_limit'&&(trace?.finishReason!=='length'||trace?.outputTokens!==reservedOutputTokens
      ||receipt.result!=='truncated'||reservedOutputTokens>=normal.reservedOutputTokens))
      issues.add('truncation_unverified');
  }
  return {status:issues.size?'incomplete':'matching_receipts',issues:[...issues]};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const path=process.argv[2];
  if(!path||process.argv.length!==3)throw Error('Provide one local redacted evidence JSON file');
  const result=checkContextBudgetEvidence(JSON.parse(await readFile(path,'utf8')));
  console.log(JSON.stringify(result,null,2));
  if(result.status!=='matching_receipts')process.exitCode=1;
}
