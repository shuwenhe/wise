import os,json,time,urllib.request,urllib.error,threading,concurrent.futures,subprocess,sys
pid=int(sys.argv[1]);raw=open(f'/proc/{pid}/environ','rb').read().split(b'\0');key=dict(x.split(b'=',1) for x in raw if b'=' in x)[b'NEURX_API_KEY'].decode();base='http://127.0.0.1:18973'
def request(path,body=None,request_id=None):
 headers={'Authorization':'Bearer '+key};data=None
 if body is not None:headers['Content-Type']='application/json';data=json.dumps(body).encode()
 if request_id:headers['X-NeurX-Request-ID']=request_id
 req=urllib.request.Request(base+path,data=data,headers=headers,method='POST' if body is not None or path.endswith('/cancel') else 'GET')
 try:
  with urllib.request.urlopen(req,timeout=125) as r:return r.status,r.read().decode()
 except urllib.error.HTTPError as e:return e.code,e.read().decode()
def metrics():
 status,text=request('/metrics');assert status==200
 return {k:float(v) for k,v in (line.split(' ',1) for line in text.splitlines() if line.startswith(('neurx_active_requests ','neurx_queued_requests ')))}
def wait(pred,secs=20):
 deadline=time.monotonic()+secs
 while time.monotonic()<deadline:
  m=metrics()
  if pred(m):return
  threading.Event().wait(.1)
 raise RuntimeError('metrics barrier timed out')
def memory():
 out=subprocess.check_output(['nvidia-smi','--query-compute-apps=pid,used_memory','--format=csv,noheader,nounits'],text=True)
 return next((line.split(',')[1].strip() for line in out.splitlines() if line.split(',')[0].strip()==str(pid)),'missing')
initial=metrics();assert initial.get('neurx_active_requests')==0 and initial.get('neurx_queued_requests')==0
print('GPU resident memory before MiB:',memory(),flush=True)
body={'model':'neurx-qwen3.6-35b-a3b','messages':[{'role':'user','content':'Reply with exactly: CANCELLATION_TEST'}],'temperature':0,'max_tokens':64,'stream':False}
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
 running=pool.submit(request,'/v1/chat/completions',body,'wise-phase12-running-cancel')
 wait(lambda m:m['neurx_active_requests']==1)
 queued=pool.submit(request,'/v1/chat/completions',body,'wise-phase12-queued-cancel')
 wait(lambda m:m['neurx_queued_requests']>=1)
 qstatus,_=request('/v1/requests/wise-phase12-queued-cancel/cancel');print('queued cancellation accepted:',qstatus,flush=True)
 qterminal=queued.result(timeout=30)[0];print('queued terminal HTTP:',qterminal,flush=True)
 rstatus,_=request('/v1/requests/wise-phase12-running-cancel/cancel');print('running cancellation accepted:',rstatus,flush=True)
 rterminal=running.result(timeout=60)[0];print('running terminal HTTP:',rterminal,flush=True)
 assert qstatus==202 and rstatus==202 and qterminal==409 and rterminal==409
wait(lambda m:m['neurx_active_requests']==0 and m['neurx_queued_requests']==0,60)
health=request('/health')[0];ready=request('/ready')[0]
print('health after cancellation:',health,flush=True)
print('ready after cancellation:',ready,flush=True)
assert health==200 and ready==200
print('GPU resident memory after MiB:',memory(),flush=True)
