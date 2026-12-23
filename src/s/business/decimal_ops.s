// Exact signed cents, represented as canonical base-10 strings; no binary floats.
func dtrim(string x) string {
  i := 0
  while i < len(x)-1 && getbyte(x, i) == 48 { i = i+1 }
  return __host_slice(x, i, len(x))
}

func dabs(string x) string {
  if getbyte(x, 0) == 45 { return __host_slice(x, 1, len(x)) }
  return x
}

func dneg(string x) string {
  if x == "0" { return x }
  if getbyte(x, 0) == 45 { return __host_slice(x, 1, len(x)) }
  return "-"+x
}

func dcmp(string a, string b) int {
  if len(a) < len(b) { return -1 }
  if len(a) > len(b) { return 1 }
  if a < b { return -1 }
  if a > b { return 1 }
  return 0
}

func dplus(string a, string b) string {
  i := len(a)-1
  j := len(b)-1
  carry := 0
  out := ""
  while i >= 0 || j >= 0 || carry > 0 {
    x := carry
    if i >= 0 { x = x + getbyte(a, i)-48 }
    if j >= 0 { x = x + getbyte(b, j)-48 }
    out = __int_to_string(x%10)+out
    carry = x/10
    i = i-1
    j = j-1
  }
  return dtrim(out)
}

func dminus(string a, string b) string {
  i := len(a)-1
  j := len(b)-1
  borrow := 0
  out := ""
  while i >= 0 {
    x := getbyte(a, i)-48-borrow
    y := 0
    if j >= 0 { y = getbyte(b, j)-48 }
    borrow = 0
    if x < y { x = x+10; borrow = 1 }
    out = __int_to_string(x-y)+out
    i = i-1
    j = j-1
  }
  return dtrim(out)
}

func dadd(string a, string b) string {
  na := getbyte(a, 0) == 45
  nb := getbyte(b, 0) == 45
  aa := dabs(a)
  bb := dabs(b)
  out := ""
  if na == nb {
    out = dplus(aa, bb)
    if na { out = dneg(out) }
  } else {
    c := dcmp(aa, bb)
    if c >= 0 {
      out = dminus(aa, bb)
      if na { out = dneg(out) }
    } else {
      out = dminus(bb, aa)
      if nb { out = dneg(out) }
    }
  }
  if len(dabs(out)) > 24 { return "!" }
  return out
}

func dparse(string s) string {
  n := len(s)
  if n < 1 || n > 24 { return "!" }
  i := 0
  neg := false
  if getbyte(s, 0) == 45 {
    neg = true
    i = 1
    if i == n { return "!" }
  }
  integer := 0
  frac := 0
  dot := false
  out := ""
  while i < n {
    c := getbyte(s, i)
    if c == 46 {
      if dot || integer == 0 { return "!" }
      dot = true
    } else {
      if c < 48 || c > 57 { return "!" }
      if dot {
        frac = frac+1
        if frac > 2 { return "!" }
      } else {
        integer = integer+1
        if integer > 18 { return "!" }
      }
      out = out+__host_slice(s, i, i+1)
    }
    i = i+1
  }
  if integer == 0 || (dot && frac == 0) { return "!" }
  while frac < 2 {
    out = out+"0"
    frac = frac+1
  }
  out = dtrim(out)
  if neg { out = dneg(out) }
  return out
}

func dformat(string s) string {
  neg := getbyte(s, 0) == 45
  x := dabs(s)
  while len(x) < 3 { x = "0"+x }
  n := len(x)
  out := __host_slice(x, 0, n-2)+"."+__host_slice(x, n-2, n)
  if neg { return "-"+out }
  return out
}

// Rounded to two percentage decimal places, half away from zero. Zero revenue is null.
func dmargin(string profit, string revenue) string {
  if revenue == "0" { return "null" }
  negative := (getbyte(profit, 0) == 45) != (getbyte(revenue, 0) == 45)
  numerator := dabs(profit)+"0000"
  denominator := dabs(revenue)
  rem := "0"
  q := ""
  i := 0
  while i < len(numerator) {
    rem = dtrim(rem+__host_slice(numerator, i, i+1))
    digit := 0
    while dcmp(rem, denominator) >= 0 {
      rem = dminus(rem, denominator)
      digit = digit+1
    }
    q = q+__int_to_string(digit)
    i = i+1
  }
  q = dtrim(q)
  if dcmp(dplus(rem, rem), denominator) >= 0 { q = dplus(q, "1") }
  if len(q) > 28 { return "!" }
  if negative { q = dneg(q) }
  return dformat(q)
}
