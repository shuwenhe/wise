// Definitions describe the current schema's labels; accounting classification is not asserted.
func kpitime(string s) bool {
  if len(s) != 26 || getbyte(s, 0) != 34 || getbyte(s, 25) != 34 { return false }
  i := 1
  while i < 25 {
    c := getbyte(s, i)
    if !((c >= 48 && c <= 57) || c == 45 || c == 58 || c == 46 || c == 84 || c == 90) { return false }
    i = i+1
  }
  return true
}

func kpientry(string name, string definition, string formula, string unit, string currency, string period, string time, string quality, string val) string {
  return "{\"name\":\""+name+"\",\"definition\":\""+definition+"\",\"formula\":\""+formula+"\",\"unit\":\""+unit+"\",\"currency\":"+currency+",\"reporting_period\":"+period+",\"source_tables\":[\"wise.financial_transactions\"],\"calculated_at\":"+time+",\"data_quality\":\""+quality+"\",\"value\":"+val+"}"
}

func kpiunavailable(string name, string definition, string formula, string unit, string currency, string period, string time, string quality) string {
  return "{\"name\":\""+name+"\",\"definition\":\""+definition+"\",\"formula\":\""+formula+"\",\"unit\":\""+unit+"\",\"currency\":"+currency+",\"reporting_period\":"+period+",\"source_tables\":[],\"calculated_at\":"+time+",\"data_quality\":\""+quality+"\",\"value\":null}"
}

func kpiextra(string method, string period, string currency, string time, string quality, string revenue, string cost, string profit, string margin) string {
  if method == "finance.revenue" { return ",\"metric\":\"finance.revenue\",\"value\":\""+dformat(revenue)+"\",\"definition\":\"Sum of entries labelled revenue; recognition policy unverified\",\"formula\":\"sum revenue entries\",\"unit\":\"currency\",\"source_tables\":[\"wise.financial_transactions\"],\"data_quality\":\""+quality+"\",\"calculated_at\":"+time }
  if method == "finance.cost" { return ",\"metric\":\"finance.cost\",\"value\":\""+dformat(cost)+"\",\"definition\":\"Sum of entries labelled cost; classification unverified\",\"formula\":\"sum cost entries\",\"unit\":\"currency\",\"source_tables\":[\"wise.financial_transactions\"],\"data_quality\":\""+quality+"\",\"calculated_at\":"+time }
  if method == "finance.gross_margin" { return ",\"metric\":\"finance.gross_margin\",\"value\":"+margin+",\"definition\":\"Gross profit divided by revenue; classification unverified\",\"formula\":\"gross profit divided by revenue times 100\",\"unit\":\"percent\",\"source_tables\":[\"wise.financial_transactions\"],\"data_quality\":\""+quality+"\",\"calculated_at\":"+time }
  if method == "finance.gross_profit" { return ",\"definition\":\"Revenue minus labelled cost; cost of goods sold unverified\",\"formula\":\"revenue minus cost\",\"unit\":\"currency\",\"source_tables\":[\"wise.financial_transactions\"],\"data_quality\":\""+quality+"\",\"calculated_at\":"+time }
  if method != "analytics.kpi" { return "" }
  cur := "\""+currency+"\""
  a := kpientry("revenue", "Sum of entries labelled revenue; recognition policy unverified", "sum revenue entries", "currency", cur, period, time, quality, "\""+dformat(revenue)+"\"")
  b := kpientry("cost", "Sum of entries labelled cost; cost classification unverified", "sum cost entries", "currency", cur, period, time, quality, "\""+dformat(cost)+"\"")
  c := kpientry("gross_profit", "Revenue minus cost of goods sold; cost of goods sold classification unavailable", "revenue minus cost of goods sold", "currency", cur, period, time, "missing_cost_of_goods_sold_classification", "null")
  d := kpientry("gross_margin", "Gross profit divided by revenue; cost of goods sold classification unavailable", "gross profit divided by revenue times 100", "percent", "null", period, time, "missing_cost_of_goods_sold_classification", "null")
  e := kpiunavailable("net_profit", "Revenue less applicable expenses and taxes", "revenue minus expenses and taxes", "currency", cur, period, time, "source_data_unavailable")
  f := kpiunavailable("receivables", "Outstanding customer receivables", "sum outstanding receivables", "currency", cur, period, time, "source_data_unavailable")
  g := kpiunavailable("cash_flow", "Cash inflows less cash outflows", "cash inflows minus cash outflows", "currency", cur, period, time, "source_data_unavailable")
  h := kpiunavailable("revenue_growth", "Change in revenue relative to a prior period", "revenue change divided by prior revenue times 100", "percent", "null", period, time, "comparison_period_not_requested")
  return ",\"kpis\":["+a+","+b+","+c+","+d+","+e+","+f+","+g+","+h+"]"
}
