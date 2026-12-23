import os,json,hashlib,base64,secrets,tempfile,subprocess,socket,time,urllib.request,urllib.error,signal,sys
pid=int(sys.argv[1])
raw=open(f'/proc/{pid}/environ','rb').read().split(b'\0'); values=dict(x.split(b'=',1) for x in raw if b'=' in x); api=values[b'NEURX_API_KEY'].decode()
with open('/etc/neurx/neurx.env','r') as f:
 lines=f.read().splitlines()
settings={k.strip():v.strip().strip('"\'') for k,_,v in (x.partition('=') for x in lines if '=' in x)}
print('process_key_matches_service_file:',secrets.compare_digest(api,settings.get('NEURX_API_KEY','')),flush=True)
with tempfile.TemporaryDirectory(prefix='wise-phase12-') as d:
 token=base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip('='); tenant='00000000-0000-0000-0000-000000000001'
 kfile=os.path.join(d,'keys.json');fd=os.open(kfile,os.O_CREAT|os.O_WRONLY|os.O_EXCL,0o600)
 with os.fdopen(fd,'w') as f:json.dump({'keys':[{'id':'phase12-test','sha256':hashlib.sha256(token.encode()).hexdigest(),'tenant_id':tenant,'role':'analyst','expires_at':'2099-01-01T00:00:00Z'}]},f)
 sock=socket.socket();sock.bind(('127.0.0.1',0));port=sock.getsockname()[1];sock.close()
 env=os.environ.copy();env.update({'PORT':str(port),'WISE_AUTH_MODE':'api_key','WISE_API_KEYS_FILE':kfile,'WISE_TENANT_ID':tenant,'NEURX_BACKEND':'native','NEURX_BASE_URL':'http://127.0.0.1:18973','NEURX_MODEL':'neurx-qwen3.6-35b-a3b','NEURX_API_KEY':api})
 proc=subprocess.Popen(['node','adapters/http/server.js'],cwd='/app/shuwen/wise',env=env,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  for i in range(200):
   try:
    with socket.create_connection(('127.0.0.1',port),timeout=.2): break
   except OSError:time.sleep(.05)
  else:raise RuntimeError('WISE startup failed')
  body=json.dumps({'messages':[{'role':'user','content':'Reply with exactly: WISE_PHASE12_NATIVE_NEURX_PASS'}],'max_tokens':32,'timeout_ms':120000,'request_id':'wise-phase12-mission'}).encode()
  req=urllib.request.Request(f'http://127.0.0.1:{port}/api/v1/neurx/completions',data=body,headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'},method='POST')
  timed=json.loads(body);timed['timeout_ms']=1;timed['request_id']='wise-phase12-timeout'
  t=urllib.request.Request(f'http://127.0.0.1:{port}/api/v1/neurx/completions',data=json.dumps(timed).encode(),headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'},method='POST')
  try:
   with urllib.request.urlopen(t,timeout=10) as response: timeout_status=response.status;timeout_data=json.load(response)
  except urllib.error.HTTPError as e:timeout_status=e.code;timeout_data=json.load(e)
  print('WISE timeout status:',timeout_status,'reported_timeout:', 'timed out' in timeout_data.get('error',''),flush=True)
  if timeout_status!=502 or 'timed out' not in timeout_data.get('error',''):raise RuntimeError('timeout test failed')
  def idle():
   r=urllib.request.Request('http://127.0.0.1:18973/metrics',headers={'Authorization':'Bearer '+api})
   with urllib.request.urlopen(r,timeout=5) as x: lines=x.read().decode().splitlines()
   m=dict(line.split(' ',1) for line in lines if line.startswith(('neurx_active_requests ','neurx_queued_requests ')))
   return float(m['neurx_active_requests'])==0 and float(m['neurx_queued_requests'])==0
  deadline=time.monotonic()+60
  while not idle():
   if time.monotonic()>deadline:raise RuntimeError('timeout cleanup did not complete')
   time.sleep(.1)
  start=time.monotonic()
  try:
   with urllib.request.urlopen(req,timeout=130) as response: status=response.status;result=json.load(response)
  except urllib.error.HTTPError as e:print('WISE HTTP status:',e.code,flush=True);raise
  print('WISE HTTP status:',status,flush=True)
  print('elapsed_ms:',round((time.monotonic()-start)*1000),flush=True)
  print('backend:',result.get('_neurx_backend_type'),flush=True)
  print('model:',result.get('model'),flush=True)
  print('request_id_propagation:',result.get('_neurx_request_id')=='wise-phase12-mission' and result.get('_wise_request_id')=='wise-phase12-mission',flush=True)
  content=result.get('choices',[{}])[0].get('message',{}).get('content','')
  print('exact_phrase:',content=='WISE_PHASE12_NATIVE_NEURX_PASS',flush=True)
  if result.get('_neurx_backend_type')!='native-neurx' or result.get('model')!='neurx-qwen3.6-35b-a3b' or content!='WISE_PHASE12_NATIVE_NEURX_PASS':raise RuntimeError('real inference acceptance failed')
 finally:
  proc.terminate()
  try:proc.wait(timeout=5)
  except subprocess.TimeoutExpired:proc.kill();proc.wait()
