#!/usr/bin/env python3
"""Sequential bounded benchmark against the existing native service; no model is loaded here."""
import argparse,json,os,threading,time,urllib.request,urllib.error,subprocess,re
from tokenizers import Tokenizer
parser=argparse.ArgumentParser();parser.add_argument('--lengths',default='23,64,128,256,476');parser.add_argument('--repeats',type=int,default=2);parser.add_argument('--timeout',type=int,default=120);args=parser.parse_args()
base=os.environ.get('NEURX_BASE_URL','http://127.0.0.1:18973').rstrip('/');model=os.environ.get('NEURX_MODEL','neurx-qwen3.6-35b-a3b'); key=os.environ.get('NEURX_API_KEY')
if not key:
    for line in open('/etc/neurx/neurx.env',encoding='utf8'):
        k,sep,v=line.partition('=')
        if sep and k.strip()=='NEURX_API_KEY':key=v.strip().strip('\"\'')
if not key:raise SystemExit('credential unavailable')
def request(path,payload=None,timeout=5,extra=None):
    h={'Authorization':'Bearer '+key,**(extra or {})};body=None
    if payload is not None:h['Content-Type']='application/json';body=json.dumps(payload).encode()
    with urllib.request.urlopen(urllib.request.Request(base+path,data=body,headers=h),timeout=timeout) as res:return res.status,res.read().decode()
def idle():
    _,data=request('/metrics');v=dict(x.split(' ',1) for x in data.splitlines() if x.startswith(('neurx_active_requests ','neurx_queued_requests ')));return v.get('neurx_active_requests')=='0' and v.get('neurx_queued_requests')=='0'
t0=time.monotonic();tok=Tokenizer.from_file('/app/shuwen/model/Qwen3.6-35B-A3B/tokenizer.json');print(json.dumps({'event':'tokenizer_loaded','ms':round((time.monotonic()-t0)*1000)}),flush=True)
for length in [int(x) for x in args.lengths.split(',')]:
  # The native chat wrapper contributes additional tokens; report server usage separately.
  prompt='Reply yes.';goal=max(1,length-12)
  while len(tok.encode(prompt).ids)<goal:prompt+=' example'
  for rep in range(args.repeats):
    if not idle():raise SystemExit('service not idle; refusing competing request')
    start=time.monotonic();t=time.monotonic();count=len(tok.encode(prompt).ids);encode_ms=round((time.monotonic()-t)*1000,3);rid='wise23-%d-%d-%d'%(int(time.time()),length,rep);peaks={'vram_mib':0,'system_used_kib':0};running=True
    def monitor():
      while running:
       try:
        raw=subprocess.check_output(['nvidia-smi','--query-gpu=memory.used','--format=csv,noheader,nounits'],text=True,timeout=2);peaks['vram_mib']=max(peaks['vram_mib'],int(raw.strip().splitlines()[0]));m={x.split(':')[0]:int(x.split()[1]) for x in open('/proc/meminfo') if x.startswith(('MemTotal:','MemAvailable:'))};peaks['system_used_kib']=max(peaks['system_used_kib'],m['MemTotal']-m['MemAvailable'])
       except Exception:pass
       time.sleep(1)
    thread=threading.Thread(target=monitor,daemon=True);thread.start();row={'target':length,'repeat':rep+1,'request_id':rid,'local_prompt_tokens':count,'local_tokenizer_ms':encode_ms,'max_tokens':1}
    try:
      status,raw=request('/v1/chat/completions',{'model':model,'messages':[{'role':'user','content':prompt}],'temperature':0,'max_tokens':1,'stream':False},args.timeout,{'X-NeurX-Request-ID':rid});data=json.loads(raw);row.update(status=status,model=data.get('model'),usage=data.get('usage'),elapsed_ms=round((time.monotonic()-start)*1000))
    except Exception as err:
      row.update(status='FAIL',error_type=type(err).__name__,elapsed_ms=round((time.monotonic()-start)*1000))
      try:row['cancel_status']=request('/v1/requests/'+rid+'/cancel',{},5)[0]
      except Exception as cancel:row['cancel_error']=type(cancel).__name__
    finally:running=False;thread.join(timeout=3);row['sampled_peaks']=peaks
    print(json.dumps(row),flush=True)
    if row['status']!=200:
      deadline=time.monotonic()+180
      while time.monotonic()<deadline:
        if idle():print(json.dumps({'event':'idle_after_cancellation','request_id':rid}),flush=True);break
        time.sleep(2)
      else:print(json.dumps({'event':'cleanup_pending','request_id':rid}),flush=True)
      raise SystemExit('benchmark stopped after failure to avoid prolonged shared-service load')
