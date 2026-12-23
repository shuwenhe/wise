#!/usr/bin/env python3
"""Bounded native probe; credential comes from environment or local service env file."""
import json, os, sys, time, urllib.request, urllib.error
base=os.environ.get('NEURX_BASE_URL','http://127.0.0.1:18973').rstrip('/')
model=os.environ.get('NEURX_MODEL','neurx-qwen3.6-35b-a3b')
key=os.environ.get('NEURX_API_KEY')
if not key:
    with open('/etc/neurx/neurx.env',encoding='utf8') as f:
        for line in f:
            k,sep,v=line.partition('=')
            if sep and k.strip()=='NEURX_API_KEY': key=v.strip().strip('\"\'')
if not key: raise SystemExit('missing credential')
def request(path,body=None,timeout=5,extra=None):
    headers={'Authorization':'Bearer '+key,**(extra or {})}
    if body is not None: headers['Content-Type']='application/json'; body=json.dumps(body).encode()
    with urllib.request.urlopen(urllib.request.Request(base+path,data=body,headers=headers),timeout=timeout) as response:return response.status,response.read().decode()
_,metrics=request('/metrics')
values=dict(line.split(' ',1) for line in metrics.splitlines() if line.startswith(('neurx_active_requests ','neurx_queued_requests ')))
if values.get('neurx_active_requests')!='0' or values.get('neurx_queued_requests')!='0':raise SystemExit('service not idle; probe not submitted')
rid='wise-phase22-native-probe'; start=time.monotonic()
payload={'model':model,'messages':[{'role':'user','content':'Reply with exactly: WISE_PHASE22_NATIVE_PASS'}],'temperature':0,'max_tokens':16,'stream':False}
try:
    status,raw=request('/v1/chat/completions',payload,90,{'X-NeurX-Request-ID':rid})
    result=json.loads(raw); content=result.get('choices',[{}])[0].get('message',{}).get('content','')
    report={'status':status,'elapsed_ms':round((time.monotonic()-start)*1000),'model':result.get('model'),'request_id':rid,'exact_match':content=='WISE_PHASE22_NATIVE_PASS','content':content,'usage':result.get('usage')}
    print(json.dumps(report),flush=True)
    if status!=200 or result.get('model')!=model or not report['exact_match']:sys.exit(1)
except Exception as exc:
    print(json.dumps({'status':'FAIL','elapsed_ms':round((time.monotonic()-start)*1000),'stage':'request','error_type':type(exc).__name__}),flush=True)
    try: print(json.dumps({'cancel_status':request('/v1/requests/'+rid+'/cancel',{},5)[0]}),flush=True)
    except Exception as cancel: print(json.dumps({'cancel_error_type':type(cancel).__name__}),flush=True)
    sys.exit(1)
