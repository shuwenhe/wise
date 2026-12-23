// The server provides a private, serialized duplex channel on fd 3.
func jsonmember(string object, string key) string {
  if getbyte(object, ws(object, 0)) != 123 { return "!" }
  i := ws(object, 0)+1
  i = ws(object, i)
  result := "!"
  seen := 0
  while getbyte(object, i) != 125 {
    k := strend(object, i)
    if k < 0 { return "!" }
    name := __host_slice(object, i, k)
    i = ws(object, k)
    if getbyte(object, i) != 58 { return "!" }
    i = ws(object, i+1)
    start := i
    i = value(object, i, 1)
    if i < 0 { return "!" }
    if name == key {
      seen = seen+1
      result = __host_slice(object, start, i)
    }
    i = ws(object, i)
    if getbyte(object, i) == 44 { i = ws(object, i+1) }
  }
  if seen != 1 { return "!" }
  return result
}

func uuidvalid(string s) bool {
  if len(s) != 36 { return false }
  i := 0
  while i < 36 {
    c := getbyte(s, i)
    if i == 8 || i == 13 || i == 18 || i == 23 {
      if c != 45 { return false }
    } else {
      if !((c >= 48 && c <= 57) || (c >= 97 && c <= 102)) { return false }
    }
    i = i+1
  }
  return true
}

func dbfail() string {
  _ := __sys_close(3)
  return "!"
}

func dbcall(string id, string data) string {
  line := "{\"id\":\""+id+"\","+data+"}\n"
  pos := 0
  while pos < len(line) {
    n := __sys_write_string(3, __host_slice(line, pos, len(line)))
    if n <= 0 { return dbfail() }
    pos = pos+n
  }
  out := ""
  while true {
    c := __sys_read_string(3, 1)
    if len(c) == 0 { return dbfail() }
    if getbyte(c, 0) == 10 { break }
    if len(out) >= 65536 { return dbfail() }
    out = out+c
  }
  end := value(out, 0, 0)
  if end < 0 || ws(out, end) != len(out) || jsonmember(out, "\"id\"") != "\""+id+"\"" { return dbfail() }
  if jsonmember(out, "\"ok\"") != "true" { return "!" }
  return out
}

func dbrollback(int sequence) {
  _ := dbcall(__int_to_string(sequence*10+9), "\"op\":\"rollback\"")
}

func financeerror(string id, string message) string {
  return "{\"id\":"+id+",\"ok\":false,\"error\":\""+message+"\"}\n"
}

func finance(string id, string params, int sequence, string method) string {
  tenant := runtime_env_get("WISE_TENANT_ID", "")
  if !uuidvalid(tenant) || runtime_env_get("WISE_DB_READY", "") != "1" { return financeerror(id, "service_identity_unavailable") }
  // Exactly one literal period field; all client tenant selectors and unknown fields are rejected.
  i := ws(params, 0)+1
  i = ws(params, i)
  k := strend(params, i)
  if k < 0 || __host_slice(params, i, k) != "\"period\"" { return financeerror(id, "invalid_params") }
  i = ws(params, k)
  if getbyte(params, i) != 58 { return financeerror(id, "invalid_params") }
  i = ws(params, i+1)
  end := value(params, i, 1)
  if end < 0 { return financeerror(id, "invalid_params") }
  periodjson := __host_slice(params, i, end)
  if getbyte(params, ws(params, end)) != 125 || len(periodjson) != 9 || getbyte(periodjson, 0) != 34 || getbyte(periodjson, 8) != 34 || getbyte(periodjson, 5) != 45 { return financeerror(id, "invalid_params") }
  period := __host_slice(periodjson, 1, 8)
  j := 0
  while j < 7 {
    if j != 4 && (getbyte(period, j) < 48 || getbyte(period, j) > 57) { return financeerror(id, "invalid_params") }
    j = j+1
  }
  if __host_slice(period, 0, 4) == "0000" || __host_slice(period, 5, 7) < "01" || __host_slice(period, 5, 7) > "12" { return financeerror(id, "invalid_params") }
  currency := runtime_env_get("WISE_CURRENCY", "CNY")
  if len(currency) != 3 { return financeerror(id, "service_identity_unavailable") }
  j = 0
  while j < 3 {
    if getbyte(currency, j) < 65 || getbyte(currency, j) > 90 { return financeerror(id, "service_identity_unavailable") }
    j = j+1
  }
  result := dbcall(__int_to_string(sequence*10+1), "\"op\":\"begin\",\"tenant\":\""+tenant+"\"")
  if result == "!" { return financeerror(id, "database_unavailable") }
  result = dbcall(__int_to_string(sequence*10+2), "\"op\":\"rows\",\"period\":"+periodjson)
  if result == "!" { dbrollback(sequence); return financeerror(id, "database_unavailable") }
  timestamp := jsonmember(result, "\"captured_at\"")
  if !kpitime(timestamp) { dbrollback(sequence); return financeerror(id, "invalid_database_response") }
  rows := jsonmember(result, "\"rows\"")
  if getbyte(rows, 0) != 91 { dbrollback(sequence); return financeerror(id, "invalid_database_response") }
  revenue := "0"
  cost := "0"
  count := 0
  sources := ""
  i = ws(rows, 1)
  while getbyte(rows, i) != 93 {
    end = value(rows, i, 1)
    if end < 0 { dbrollback(sequence); return financeerror(id, "invalid_database_response") }
    row := __host_slice(rows, i, end)
    kind := jsonmember(row, "\"kind\"")
    amount := jsonmember(row, "\"amount\"")
    curr := jsonmember(row, "\"currency\"")
    source := jsonmember(row, "\"id\"")
    if len(amount) < 3 || getbyte(amount, 0) != 34 || getbyte(amount, len(amount)-1) != 34 || curr != "\""+currency+"\"" || len(source) != 38 || !uuidvalid(__host_slice(source, 1, 37)) { dbrollback(sequence); return financeerror(id, "invalid_database_response") }
    cents := dparse(__host_slice(amount, 1, len(amount)-1))
    if cents == "!" { dbrollback(sequence); return financeerror(id, "invalid_database_response") }
    if kind == "\"revenue\"" { revenue = dadd(revenue, cents) } else if kind == "\"cost\"" { cost = dadd(cost, cents) } else { dbrollback(sequence); return financeerror(id, "invalid_database_response") }
    if revenue == "!" || cost == "!" { dbrollback(sequence); return financeerror(id, "decimal_overflow") }
    if count > 0 { sources = sources+"," }
    sources = sources+source
    count = count+1
    if count > 500 { dbrollback(sequence); return financeerror(id, "invalid_database_response") }
    i = ws(rows, end)
    if getbyte(rows, i) == 44 { i = ws(rows, i+1) }
  }
  profit := dadd(revenue, dneg(cost))
  if profit == "!" { dbrollback(sequence); return financeerror(id, "decimal_overflow") }
  margin := dmargin(profit, revenue)
  if margin == "!" { dbrollback(sequence); return financeerror(id, "decimal_overflow") }
  if dbcall(__int_to_string(sequence*10+3), "\"op\":\"audit\",\"tenant\":\""+tenant+"\",\"period\":"+periodjson+",\"action\":\""+method+"\"") == "!" { dbrollback(sequence); return financeerror(id, "database_unavailable") }
  if dbcall(__int_to_string(sequence*10+4), "\"op\":\"commit\"") == "!" { return financeerror(id, "database_unavailable") }
  marginjson := "null"
  if margin != "null" { marginjson = "\""+margin+"\"" }
  quality := "accounting_policy_unverified"
  if count == 0 { quality = "no_records_completeness_unknown" }
  extra := kpiextra(method, periodjson, currency, timestamp, quality, revenue, cost, profit, marginjson)
  return "{\"id\":"+id+",\"ok\":true,\"result\":{\"period\":"+periodjson+",\"currency\":\""+currency+"\",\"revenue\":\""+dformat(revenue)+"\",\"cost\":\""+dformat(cost)+"\",\"gross_profit\":\""+dformat(profit)+"\",\"gross_margin\":"+marginjson+",\"tenant_verified\":true,\"transaction_count\":"+__int_to_string(count)+",\"source_transaction_ids\":["+sources+"]"+extra+"}}\n"
}
