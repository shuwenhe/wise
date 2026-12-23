'use strict';
const {createHash}=require('node:crypto');
const keys=['current_revenue','prior_revenue','revenue_change','revenue_growth','current_cost','prior_cost','cost_change','cost_growth'];
function buildEvidence(tenant,requestId,result) {
  const values=Object.fromEntries(keys.map(k=>[k,result[k]]));
  for(const v of Object.values(values)) if(v!==null&&(typeof v!=='string'||!/^\-?\d+\.\d{2}$/.test(v))) throw Error('invalid calculation');
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(result.period)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(result.compare_to)||!/^[A-Z]{3}$/.test(result.currency)||!Array.isArray(result.current_source_ids)||!Array.isArray(result.prior_source_ids)||!Array.isArray(result.source_tables)||result.source_tables.length!==1||result.source_tables[0]!=='wise.financial_transactions') throw Error('invalid source evidence');
  const evidence={tenant_id:tenant,request_id:requestId,sources:{classification:'VERIFIED_SOURCE_FACT',tables:result.source_tables,current_ids:result.current_source_ids,prior_ids:result.prior_source_ids,period:result.period,compare_to:result.compare_to,currency:result.currency,captured_at:result.calculated_at},calculations:{classification:'DETERMINISTIC_CALCULATION',definitions:{revenue:'sum of entries labelled revenue',cost:'sum of entries labelled cost',change:'current minus prior',growth:'change divided by positive prior times 100'},values},missing_information:{classification:'MISSING_INFORMATION',items:['Cost classification is unverified; COGS, operating expenses and gross margin are unavailable.','Source completeness and revenue recognition policy are unverified.',...keys.filter(k=>values[k]===null).map(k=>`${k} unavailable`)]},data_quality:{revenue:result.data_quality,cost:result.cost_data_quality}};
  evidence.fingerprint=createHash('sha256').update(JSON.stringify(evidence)).digest('hex');
  return evidence;
}
const definitions={review_cost_change:{required:'cost_change',text:'Investigate the change in labelled costs and confirm the underlying cost classifications.'},review_revenue_change:{required:'revenue_change',text:'Investigate the change in labelled revenue and confirm the revenue recognition policy.'},review_missing_data:{required:null,text:'Review source completeness and obtain the missing information before drawing conclusions.'}};
function validateAnalysis(raw,evidence) {
  let p;try{p=JSON.parse(raw)}catch{return {ok:false,reason:'invalid_json'}}
  if(!p||Array.isArray(p)||Object.keys(p).join(',')!=='recommendations'||!Array.isArray(p.recommendations)||p.recommendations.length<1||p.recommendations.length>3)return {ok:false,reason:'invalid_structure'};
  const output=[];
  for(const item of p.recommendations){if(!item||Array.isArray(item)||Object.keys(item).sort().join(',')!=='code,evidence'||!definitions[item.code]||!Array.isArray(item.evidence)||item.evidence.length!==1)return {ok:false,reason:'unsupported_claim'};const d=definitions[item.code],ref=item.evidence[0];if(d.required ? ref!==d.required||evidence.calculations.values[ref]===null : ref!=='missing_information')return {ok:false,reason:'unsupported_reference'};output.push({classification:'AI_GENERATED_ANALYSIS',code:item.code,evidence:[ref],text:d.text});}
  return {ok:true,recommendations:output};
}
module.exports={buildEvidence,validateAnalysis};
