struct RevenueSummary { bool ok; string total; int count; string sources }
func monthvalid(string p) bool {
 if len(p)!=9 || getbyte(p,0)!=34 || getbyte(p,8)!=34 || getbyte(p,5)!=45 { return false }
 i:=1; while i<8 { if i!=5 && (getbyte(p,i)<48 || getbyte(p,i)>57) { return false }; i=i+1 }
 return __host_slice(p,1,5)!="0000" && __host_slice(p,6,8)>="01" && __host_slice(p,6,8)<="12"
}
func revenue_summary(string result,string currency) RevenueSummary {
 ret:=RevenueSummary { ok: false, total: "0", count: 0, sources: "" }; rows:=jsonmember(result,"\"rows\""); if getbyte(rows,0)!=91 { return ret }; i:=ws(rows,1)
 while getbyte(rows,i)!=93 {
  end:=value(rows,i,1); if end<0 { return ret }; row:=__host_slice(rows,i,end); kind:=jsonmember(row,"\"kind\""); amount:=jsonmember(row,"\"amount\""); curr:=jsonmember(row,"\"currency\""); source:=jsonmember(row,"\"id\"")
  if len(amount)<3 || getbyte(amount,0)!=34 || getbyte(amount,len(amount)-1)!=34 || curr!="\""+currency+"\"" || len(source)!=38 || !uuidvalid(__host_slice(source,1,37)) { return ret }
  cents:=dparse(__host_slice(amount,1,len(amount)-1)); if cents=="!" { return ret }
  if kind=="\"revenue\"" { ret.total=dadd(ret.total,cents) } else if kind!="\"cost\"" { return ret }
  if ret.total=="!" { return ret }; if ret.count>0 { ret.sources=ret.sources+"," }; ret.sources=ret.sources+source; ret.count=ret.count+1; if ret.count>500 { return ret }
  i=ws(rows,end); if getbyte(rows,i)==44 { i=ws(rows,i+1) }
 }
 ret.ok=true; return ret
}
func compareperiods(string id,string params,int sequence) string {
 tenant:=runtime_env_get("WISE_TENANT_ID",""); if !uuidvalid(tenant) || runtime_env_get("WISE_DB_READY","")!="1" { return financeerror(id,"service_identity_unavailable") }
 period:=jsonmember(params,"\"period\""); prior:=jsonmember(params,"\"compare_to\""); if !monthvalid(period) || !monthvalid(prior) { return financeerror(id,"invalid_params") }
 i:=ws(params,0)+1; i=ws(params,i); fields:=0
 while getbyte(params,i)!=125 { k:=strend(params,i); key:=__host_slice(params,i,k); if key!="\"period\"" && key!="\"compare_to\"" { return financeerror(id,"invalid_params") }; i=ws(params,k); i=ws(params,i+1); i=value(params,i,1); if i<0 { return financeerror(id,"invalid_params") }; fields=fields+1; i=ws(params,i); if getbyte(params,i)==44 { i=ws(params,i+1) } }
 if fields!=2 { return financeerror(id,"invalid_params") }
 currency:=runtime_env_get("WISE_CURRENCY","CNY"); if len(currency)!=3 { return financeerror(id,"service_identity_unavailable") }; i=0; while i<3 { if getbyte(currency,i)<65 || getbyte(currency,i)>90 { return financeerror(id,"service_identity_unavailable") }; i=i+1 }
 if dbcall(__int_to_string(sequence*10+1),"\"op\":\"begin\",\"tenant\":\""+tenant+"\"")=="!" { return financeerror(id,"database_unavailable") }
 current:=dbcall(__int_to_string(sequence*10+2),"\"op\":\"rows\",\"period\":"+period); if current=="!" { dbrollback(sequence); return financeerror(id,"database_unavailable") }
 previous:=dbcall(__int_to_string(sequence*10+3),"\"op\":\"rows\",\"period\":"+prior); if previous=="!" { dbrollback(sequence); return financeerror(id,"database_unavailable") }
 stamp:=jsonmember(current,"\"captured_at\""); if !kpitime(stamp) || stamp!=jsonmember(previous,"\"captured_at\"") { dbrollback(sequence); return financeerror(id,"invalid_database_response") }
 a:=revenue_summary(current,currency); b:=revenue_summary(previous,currency); if !a.ok || !b.ok { dbrollback(sequence); return financeerror(id,"invalid_database_response") }
 difference:=dadd(a.total,dneg(b.total)); if difference=="!" { dbrollback(sequence); return financeerror(id,"decimal_overflow") }
 quality:="accounting_policy_unverified"; currentval:="null"; priorval:="null"; delta:="null"; growth:="null"
 if a.count>0 { currentval="\""+dformat(a.total)+"\"" }; if b.count>0 { priorval="\""+dformat(b.total)+"\"" }
 if a.count==0 || b.count==0 { quality="missing_comparison_records" } else { delta="\""+dformat(difference)+"\""; if b.total=="0" { quality="zero_baseline" } else if getbyte(b.total,0)==45 { quality="negative_baseline_unsupported" } else { g:=dmargin(difference,b.total); if g=="!" { dbrollback(sequence); return financeerror(id,"decimal_overflow") }; growth="\""+g+"\"" } }
 if dbcall(__int_to_string(sequence*10+4),"\"op\":\"audit\",\"tenant\":\""+tenant+"\",\"period\":"+period+",\"compare_to\":"+prior+",\"action\":\"analytics.compare_periods\"")=="!" { dbrollback(sequence); return financeerror(id,"database_unavailable") }
 if dbcall(__int_to_string(sequence*10+5),"\"op\":\"commit\"")=="!" { return financeerror(id,"database_unavailable") }
 return "{\"id\":"+id+",\"ok\":true,\"result\":{\"period\":"+period+",\"compare_to\":"+prior+",\"currency\":\""+currency+"\",\"current_revenue\":"+currentval+",\"prior_revenue\":"+priorval+",\"revenue_change\":"+delta+",\"revenue_growth\":"+growth+",\"growth_unit\":\"percent\",\"formula\":\"(current revenue - prior revenue) / prior revenue * 100\",\"source_tables\":[\"wise.financial_transactions\"],\"calculated_at\":"+stamp+",\"data_quality\":\""+quality+"\",\"current_source_ids\":["+a.sources+"],\"prior_source_ids\":["+b.sources+"]}}\n"
}
