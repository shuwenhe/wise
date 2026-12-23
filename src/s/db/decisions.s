// Private decision operations. The adapter supplies the authenticated service principal.
func principalvalid(string s) bool {
  if len(s) < 3 || len(s) > 66 || getbyte(s, 0) != 34 || getbyte(s, len(s)-1) != 34 { return false }
  i := 1
  while i < len(s)-1 {
    c := getbyte(s, i)
    if !((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c == 45 || c == 95) { return false }
    i = i+1
  }
  return true
}

func decision(string id, string params, string principal, int sequence, string method) string {
  tenant := runtime_env_get("WISE_TENANT_ID", "")
  if !uuidvalid(tenant) || runtime_env_get("WISE_DB_READY", "") != "1" || !principalvalid(principal) { return financeerror(id, "service_identity_unavailable") }
  arg := ""
  if method == "create" {
    payload := jsonmember(params, "\"payload\"")
    if getbyte(payload, 0) != 123 { return financeerror(id, "invalid_params") }
    arg = "\"op\":\"decision_create\",\"principal\":"+principal+",\"payload\":"+payload
  } else {
    decisionid := jsonmember(params, "\"decision_id\"")
    if len(decisionid) != 38 || !uuidvalid(__host_slice(decisionid, 1, 37)) { return financeerror(id, "invalid_params") }
    arg = "\"op\":\"decision_get\",\"principal\":"+principal+",\"decision_id\":"+decisionid
  }
  if dbcall(__int_to_string(sequence*10+1), "\"op\":\"begin\",\"tenant\":\""+tenant+"\"") == "!" { return financeerror(id, "database_unavailable") }
  out := dbcall(__int_to_string(sequence*10+2), arg)
  if out == "!" { dbrollback(sequence); return financeerror(id, "database_unavailable") }
  result := ""
  if method == "create" {
    decisionid := jsonmember(out, "\"decision_id\"")
    if len(decisionid) != 38 || !uuidvalid(__host_slice(decisionid, 1, 37)) { dbrollback(sequence); return financeerror(id, "invalid_database_response") }
    result = "\"decision_id\":"+decisionid
  } else {
    record := jsonmember(out, "\"record\"")
    if record == "!" { dbrollback(sequence); return financeerror(id, "invalid_database_response") }
    result = "\"record\":"+record
  }
  if dbcall(__int_to_string(sequence*10+3), "\"op\":\"commit\"") == "!" { return financeerror(id, "database_unavailable") }
  return "{\"id\":"+id+",\"ok\":true,\"result\":{"+result+"}}\n"
}
