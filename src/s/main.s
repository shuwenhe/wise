package main
extern "intrinsic" func __sys_read_string(int fd, int n) string
extern "intrinsic" func __sys_write_string(int fd, string data) int
extern "intrinsic" func __sys_close(int fd) int
extern "intrinsic" func __host_byte_at(string text, int index) int
extern "intrinsic" func __host_slice(string text, int start, int end) string
extern "intrinsic" func __int_to_string(int value) string
extern "intrinsic" func __crypto_random(int count) int[]
extern "intrinsic" func runtime_env_get(string key, string fallback) string

func getbyte(string s, int i) int {
  return __host_byte_at(s, i)
}

func ws(string s, int i) int {
  while i < len(s) && (getbyte(s, i) == 32 || getbyte(s, i) == 9 || getbyte(s, i) == 13 || getbyte(s, i) == 10) {
    i = i+1
  }
  return i
}

func strend(string s, int i) int {
  if getbyte(s, i) != 34 { return -1 }
  i = i+1
  while i < len(s) {
    c := getbyte(s, i)
    if c == 34 { return i+1 }
    if c < 32 { return -1 }
    if c == 92 {
      i = i+1
      if i >= len(s) { return -1 }
      e := getbyte(s, i)
      if e == 117 {
        j := 0
        while j < 4 {
          i = i+1
          if i >= len(s) { return -1 }
          h := getbyte(s, i)
          if !((h >= 48 && h <= 57) || (h >= 65 && h <= 70) || (h >= 97 && h <= 102)) { return -1 }
          j = j+1
        }
      } else if !(e == 34 || e == 92 || e == 47 || e == 98 || e == 102 || e == 110 || e == 114 || e == 116) {
        return -1
      }
    }
    i = i+1
  }
  return -1
}

func value(string s, int pos, int depth) int {
  if depth > 32 { return -1 }
  i := ws(s, pos)
  if i >= len(s) { return -1 }
  c := getbyte(s, i)
  if c == 34 { return strend(s, i) }
  if c == 123 || c == 91 {
    close := 93
    if c == 123 { close = 125 }
    i = ws(s, i+1)
    if getbyte(s, i) == close { return i+1 }
    while i < len(s) {
      if c == 123 {
        i = strend(s, i)
        if i < 0 { return -1 }
        i = ws(s, i)
        if getbyte(s, i) != 58 { return -1 }
        i = i+1
      }
      i = value(s, i, depth+1)
      if i < 0 { return -1 }
      i = ws(s, i)
      if getbyte(s, i) == close { return i+1 }
      if getbyte(s, i) != 44 { return -1 }
      i = ws(s, i+1)
    }
    return -1
  }
  if i+4 <= len(s) && (__host_slice(s, i, i+4) == "true" || __host_slice(s, i, i+4) == "null") { return i+4 }
  if i+5 <= len(s) && __host_slice(s, i, i+5) == "false" { return i+5 }
  if c == 45 { i = i+1 }
  if getbyte(s, i) == 48 {
    i = i+1
  } else {
    if getbyte(s, i) < 49 || getbyte(s, i) > 57 { return -1 }
    while i < len(s) && getbyte(s, i) >= 48 && getbyte(s, i) <= 57 { i = i+1 }
  }
  if getbyte(s, i) == 46 {
    i = i+1
    start := i
    while i < len(s) && getbyte(s, i) >= 48 && getbyte(s, i) <= 57 { i = i+1 }
    if i == start { return -1 }
  }
  if getbyte(s, i) == 101 || getbyte(s, i) == 69 {
    i = i+1
    if getbyte(s, i) == 43 || getbyte(s, i) == 45 { i = i+1 }
    start := i
    while i < len(s) && getbyte(s, i) >= 48 && getbyte(s, i) <= 57 { i = i+1 }
    if i == start { return -1 }
  }
  return i
}

func utf8valid(string s) bool {
  i := 0
  while i < len(s) {
    c := getbyte(s, i)
    if c < 128 { i = i+1; continue }
    n := 0
    if c >= 194 && c <= 223 {
      n = 2
    } else if c >= 224 && c <= 239 {
      n = 3
    } else if c >= 240 && c <= 244 {
      n = 4
    } else {
      return false
    }
    if i+n > len(s) { return false }
    b := getbyte(s, i+1)
    if b < 128 || b > 191 || (c == 224 && b < 160) || (c == 237 && b > 159) || (c == 240 && b < 144) || (c == 244 && b > 143) { return false }
    j := 2
    while j < n {
      b = getbyte(s, i+j)
      if b < 128 || b > 191 { return false }
      j = j+1
    }
    i = i+n
  }
  return true
}

func response(string s, string instance, int sequence) string {
  if !utf8valid(s) { return "{\"id\":null,\"ok\":false,\"error\":\"invalid_request\"}\n" }
  end := value(s, 0, 0)
  if end < 0 || ws(s, end) != len(s) || getbyte(s, ws(s, 0)) != 123 { return "{\"id\":null,\"ok\":false,\"error\":\"invalid_request\"}\n" }
  i := ws(s, 0)+1
  id := "null"
  method := ""
  ids := 0
  methods := 0
  params := 0
  param_value := ""
  valid := true
  extra := 0
  principal := ""
  principals := 0
  i = ws(s, i)
  while getbyte(s, i) != 125 {
    keyend := strend(s, i)
    key := __host_slice(s, i, keyend)
    i = ws(s, keyend)
    i = ws(s, i+1)
    start := i
    i = value(s, i, 1)
    v := __host_slice(s, start, i)
    if key != "\"id\"" && key != "\"method\"" && key != "\"params\"" { extra = extra+1 }
    if key == "\"_wise_principal\"" { principal = v; principals = principals+1 }
    if key == "\"id\"" { ids = ids+1; if getbyte(s, start) != 34 { valid = false } else { id = v } }
    if key == "\"method\"" { methods = methods+1; method = v }
    if key == "\"params\"" { params = params+1; param_value = v; if getbyte(s, start) != 123 { valid = false } }
    i = ws(s, i)
    if getbyte(s, i) == 44 { i = ws(s, i+1) }
  }
  if !valid || ids != 1 || methods != 1 || params != 1 { return "{\"id\":"+id+",\"ok\":false,\"error\":\"invalid_request\"}\n" }
  if method == "\"decisions.create\"" || method == "\"decisions.history\"" {
    if extra != 1 || principals != 1 { return financeerror(id, "invalid_params") }
    if method == "\"decisions.create\"" { return decision(id, param_value, principal, sequence, "create") }
    return decision(id, param_value, principal, sequence, "history")
  }
  if method == "\"analytics.compare_periods\"" {
    if extra != 0 { return financeerror(id, "invalid_params") }
    return compareperiods(id, param_value, sequence)
  }
  if method == "\"finance.gross_profit\"" || method == "\"finance.revenue\"" || method == "\"finance.cost\"" || method == "\"finance.gross_margin\"" || method == "\"analytics.kpi\"" {
    if extra != 0 { return financeerror(id, "invalid_params") }
    return finance(id, param_value, sequence, __host_slice(method, 1, len(method)-1))
  }
  if method != "\"health.check\"" { return "{\"id\":"+id+",\"ok\":false,\"error\":\"method_not_found\"}\n" }
  return "{\"id\":"+id+",\"ok\":true,\"result\":{\"status\":\"healthy\",\"service\":\"wise\",\"runtime\":\"S\",\"build_version\":\"1.0.0\",\"process_instance_id\":\""+instance+"\"}}\n"
}

func writeall(string s) int {
  i := 0
  while i < len(s) {
    n := __sys_write_string(1, __host_slice(s, i, len(s)))
    if n <= 0 { return 1 }
    i = i+n
  }
  return 0
}

func main() int {
  random := __crypto_random(16)
  if len(random) != 17 || random[0] < 0 { return 1 }
  instance := ""
  j := 1
  while j < len(random) {
    instance = instance+__int_to_string(random[j])+"-"
    j = j+1
  }
  line := ""
  oversized := false
  sequence := 0
  while true {
    b := __sys_read_string(0, 1)
    if len(b) == 0 {
      if len(line) > 0 || oversized {
        if writeall("{\"id\":null,\"ok\":false,\"error\":\"unterminated_request\"}\n") != 0 { return 1 }
      }
      return 0
    }
    if getbyte(b, 0) == 10 {
      out := "{\"id\":null,\"ok\":false,\"error\":\"request_too_large\"}\n"
      if !oversized {
        sequence = sequence+1
        out = response(line, instance, sequence)
      }
      if writeall(out) != 0 { return 1 }
      line = ""
      oversized = false
    } else if !oversized {
      if len(line) >= 8192 {
        oversized = true
        line = ""
      } else {
        line = line+b
      }
    }
  }
  return 0
}

