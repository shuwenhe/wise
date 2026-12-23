#!/usr/bin/env python3
"""Join benchmark IDs with native lifecycle timestamps; no request content or credentials."""
import json,re,subprocess,sys
rows=[json.loads(x) for x in open(sys.argv[1] if len(sys.argv)>1 else '/tmp/wise-phase23-benchmark.jsonl')]
log=subprocess.check_output(['journalctl','-u','neurx-serve.service','--since','-2 hours','--no-pager','-o','cat'],text=True).splitlines()
for row in rows:
 if 'request_id' not in row or 'target' not in row:continue
 rid=row['request_id'];index=next((i for i,x in enumerate(log) if 'request_id='+rid+' ' in x and 'state=CREATED' in x),None)
 if index is None:print(json.dumps({'request_id':rid,'server_timing':'unavailable'}));continue
 created=re.search(r'timestamp_ms=(\d+)',log[index]);sequence=log[index:index+100];queue=next((re.search(r'request=(\d+) queue_enter_ms=(\d+) queue_start_ms=(\d+)',s) for s in sequence if 'queue_enter_ms=' in s),None)
 if not queue:print(json.dumps({'request_id':rid,'server_timing':'incomplete'}));continue
 num,enter,start=map(int,queue.groups());first=next((re.search(r'first_token_ready_ms=(\d+)',s) for s in sequence if s.startswith('request='+str(num)+' first_token_ready_ms=')),None);finish=next((re.search(r'finish_ms=(\d+)',s) for s in sequence if s.startswith('request='+str(num)+' finish_ms=')),None)
 out={'request_id':rid,'target':row['target'],'repeat':row['repeat'],'admission_to_queue_ms':enter-int(created.group(1)) if created else None,'queue_ms':start-enter,'run_to_first_token_ms':int(first.group(1))-start if first else None,'run_to_finish_ms':int(finish.group(1))-start if finish else None};print(json.dumps(out))
