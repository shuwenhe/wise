package main
extern "intrinsic" func __sys_read_string(int fd,int n) string
extern "intrinsic" func __sys_write_string(int fd,string s) int
extern "intrinsic" func __host_byte_at(string s,int i) int
extern "intrinsic" func __host_slice(string s,int a,int b) string
extern "intrinsic" func __int_to_string(int x) string
func getbyte(string s,int i) int { return __host_byte_at(s,i) }
func main() int {
 line:=""
 while true { c:=__sys_read_string(0,1); if len(c)==0 { return 0 }; if getbyte(c,0)==10 { i:=0; while i<len(line) && getbyte(line,i)!=32 { i=i+1 }; a:=dparse(__host_slice(line,0,i)); b:=dparse(__host_slice(line,i+1,len(line))); out:="error error\n"; if a!="!" && b!="!" { p:=dadd(a,dneg(b)); if p!="!" { out=dformat(p)+" "+dmargin(p,a)+"\n" } }; _:=__sys_write_string(1,out); line="" } else { line=line+c } }
 return 0
}
