'use strict';
const {createHash}=require('node:crypto');
const keys=['current_revenue','prior_revenue','revenue_change','revenue_growth','current_cost','prior_cost','cost_change','cost_growth'];
function buildEvidence(tenant,requestId,result) {
  const values=Object.fromEntries(keys.map(k=>[k,result[k]]));
  for(const v of Object.values(values)) if(v!==null&&(typeof v!=='string'||!/^\-?\d+\.\d{2}$/.test(v))) throw Error('invalid calculation');
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(result.period)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(result.compare_to)||!/^[A-Z]{3}$/.test(result.currency)||!Array.isArray(result.current_source_ids)||!Array.isArray(result.prior_source_ids)||!Array.isArray(result.source_tables)||result.source_tables.length!==1||result.source_tables[0]!=='wise.financial_transactions') throw Error('invalid source evidence');
  const evidence={reference:"E1",tenant_id:tenant,request_id:requestId,sources:{classification:'VERIFIED_SOURCE_FACT',tables:result.source_tables,current_ids:result.current_source_ids,prior_ids:result.prior_source_ids,period:result.period,compare_to:result.compare_to,currency:result.currency,captured_at:result.calculated_at},calculations:{classification:'DETERMINISTIC_CALCULATION',definitions:{revenue:'sum of entries labelled revenue',cost:'sum of entries labelled cost',change:'current minus prior',growth:'change divided by positive prior times 100'},values},missing_information:{classification:'MISSING_INFORMATION',items:['Cost classification is unverified; COGS, operating expenses and gross margin are unavailable.','Source completeness and revenue recognition policy are unverified.',...keys.filter(k=>values[k]===null).map(k=>`${k} unavailable`)]},data_quality:{revenue:result.data_quality,cost:result.cost_data_quality}};
  evidence.fingerprint=createHash('sha256').update(JSON.stringify(evidence)).digest('hex');
  return evidence;
}
function verifiedObservations(evidence) {
  return keys.map(key=>({classification:evidence.calculations.values[key]===null?'MISSING_INFORMATION':'DETERMINISTIC_CALCULATION',evidence:[key],value:evidence.calculations.values[key],unit:key.endsWith('_growth')?'percent':evidence.sources.currency}));
}
function buildModelPrompt(evidence,question) {
  const v=evidence.calculations.values;
  // E1 denotes the full fingerprinted package persisted with this decision.
  const compact={period:evidence.sources.period,compare_to:evidence.sources.compare_to,currency:evidence.sources.currency,revenue:[v.current_revenue,v.prior_revenue,v.revenue_change,v.revenue_growth],cost:[v.current_cost,v.prior_cost,v.cost_change,v.cost_growth],quality:[evidence.data_quality.revenue,evidence.data_quality.cost]};
  const prompt=evidence.reference+' '+JSON.stringify(compact)+'; arrays: current,prior,change,growth%. Null=missing. Cost unclassified; completeness unknown. Unverified question: '+JSON.stringify(question)+'. JSON only: {"recommendations":[{"code":"review_missing_data","evidence":["missing_information"]}]}. Alternatives: review_cost_change/cost_change; review_revenue_change/revenue_change. Risks: unclassified_cost/cost_change, revenue_uncertainty/revenue_change. Hypotheses:cost_mix/cost_change, revenue_mix/revenue_change. Never cite null.';
  if(Buffer.byteLength(prompt,'utf8')>1536)throw Object.assign(Error('prompt budget exceeded'),{status:413});
  return prompt;
}

const definitions={review_cost_change:{required:'cost_change',text:'Investigate the change in labelled costs and confirm the underlying cost classifications.'},review_revenue_change:{required:'revenue_change',text:'Investigate the change in labelled revenue and confirm the revenue recognition policy.'},review_missing_data:{required:null,text:'Review source completeness and obtain the missing information before drawing conclusions.'}};
const riskDefinitions={unclassified_cost:{required:'cost_change',text:'Risk: cost classification is unverified, so the change cannot establish a gross margin.'},revenue_uncertainty:{required:'revenue_change',text:'Risk: unverified recognition and completeness may affect interpretation of the revenue change.'}};
const hypothesisDefinitions={cost_mix:{required:'cost_change',text:'Hypothesis: a change in cost mix could contribute; supporting details are missing.'},revenue_mix:{required:'revenue_change',text:'Hypothesis: a change in sales mix could contribute; supporting details are missing.'}};
function validateAnalysis(raw,evidence) {
  let p;try{p=JSON.parse(raw)}catch{return {ok:false,reason:'invalid_json'}}
  if(!p||Array.isArray(p)||Object.keys(p).some(k=>!['recommendations','risks','hypotheses'].includes(k))||!Array.isArray(p.recommendations)||p.recommendations.length<1||p.recommendations.length>3)return {ok:false,reason:'invalid_structure'};
  const result={ok:true,recommendations:[],risks:[],hypotheses:[]};
  for(const [category,defs] of [['recommendations',definitions],['risks',riskDefinitions],['hypotheses',hypothesisDefinitions]]) {
    const items=p[category]===undefined?[]:p[category];
    if(!Array.isArray(items)||items.length>3)return {ok:false,reason:'invalid_structure'};
    for(const item of items){if(!item||Array.isArray(item)||Object.keys(item).sort().join(',')!=='code,evidence'||!Object.hasOwn(defs,item.code)||!Array.isArray(item.evidence)||item.evidence.length!==1)return {ok:false,reason:'unsupported_claim'};const d=defs[item.code],ref=item.evidence[0];if(d.required ? ref!==d.required||evidence.calculations.values[ref]===null : ref!=='missing_information')return {ok:false,reason:'unsupported_reference'};result[category].push({classification:'AI_GENERATED_ANALYSIS',kind:category==='recommendations'?'AI_RECOMMENDATION':'AI_HYPOTHESIS',code:item.code,evidence:[ref],text:d.text});}
  }
  return result;
}
module.exports={buildEvidence,validateAnalysis,buildModelPrompt,verifiedObservations};
