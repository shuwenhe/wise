package main
// Standalone proof for exact, non-negative two-decimal input amounts; not connected to HTTP or PostgreSQL.
extern "intrinsic" func __sys_read_string(int fd, int n) string
extern "intrinsic" func __sys_write_string(int fd, string data) int
extern "intrinsic" func __host_byte_at(string text, int index) int
extern "intrinsic" func __host_slice(string text, int start, int end) string
extern "intrinsic" func __int_to_string(int value) string
func digits(string amount) string {
  n := len(amount)
  if n < 4 || n > 21 || __host_byte_at(amount,n-3) != 46 { return "" }
  i := 0
  out := ""
  while i < n {
    if i != n-3 {
      c := __host_byte_at(amount,i)
      if c < 48 || c > 57 { return "" }
      out = out + __host_slice(amount,i,i+1)
    }
    i = i+1
  }
  i = 0
  while i < len(out)-1 && __host_byte_at(out,i) == 48 { i = i+1 }
  return __host_slice(out,i,len(out))
}
func subtract(string revenue, string cost) string {
  a := digits(revenue); b := digits(cost)
  if a == "" || b == "" { return "error" }
  negative := false
  if len(a) < len(b) || (len(a) == len(b) && a < b) { tmp := a; a = b; b = tmp; negative = true }
  i := len(a)-1; j := len(b)-1; borrow := 0; out := ""
  while i >= 0 {
    x := __host_byte_at(a,i)-48-borrow
    y := 0
    if j >= 0 { y = __host_byte_at(b,j)-48 }
    borrow = 0
    if x < y { x = x+10; borrow = 1 }
    out = __int_to_string(x-y)+out
    i = i-1; j = j-1
  }
  while len(out) < 3 { out = "0"+out }
  i = 0
  while i < len(out)-3 && __host_byte_at(out,i) == 48 { i = i+1 }
  out = __host_slice(out,i,len(out)-2)+"."+__host_slice(out,len(out)-2,len(out))
  if negative { out = "-"+out }
  return out
}
func answer(string line) string {
  i := 0
  while i < len(line) && __host_byte_at(line,i) != 32 { i = i+1 }
  if i == len(line) { return "error" }
  return subtract(__host_slice(line,0,i),__host_slice(line,i+1,len(line)))
}
func main() int {
  line := ""
  while true {
    c := __sys_read_string(0,1)
    if len(c) == 0 { if len(line) > 0 { return 1 }; return 0 }
    if __host_byte_at(c,0) == 10 { out := answer(line)+"\n"; if __sys_write_string(1,out) != len(out) { return 1 }; line = "" }
    else { if len(line) >= 64 { return 1 }; line = line+c }
  }
  return 0
}
