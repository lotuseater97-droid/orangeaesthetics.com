# Synthetic subprocess fixture for Node protocol tests.
import json
import sys
import time
mode=sys.argv[1] if len(sys.argv)>1 else ""
print(json.dumps({"ready":True,"synthetic":True,"missing":{"en":[],"es":[]}}),flush=True)
for line in sys.stdin:
    r=json.loads(line)
    if r["lang"]=="es":
        time.sleep(2)
    else:
        print(json.dumps({"id":r["id"],"ok":True,"result":{"text":"callback","confidence":0.91,"synthetic":True}}),flush=True)
