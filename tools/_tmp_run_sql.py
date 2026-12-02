import json
import sys
import urllib.error
import urllib.request

ref, token, path = sys.argv[1], sys.argv[2], sys.argv[3]
sql = open(path, encoding="utf-8").read()
body = json.dumps({"query": sql}).encode("utf-8")
req = urllib.request.Request(
    "https://api.supabase.com/v1/projects/%s/database/query" % ref,
    data=body,
    headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
    method="POST",
)
try:
    with urllib.request.urlopen(req, timeout=300) as res:
        print("OK", res.status)
        print(res.read().decode()[:1500])
except urllib.error.HTTPError as err:
    print("HTTP", err.code)
    print(err.read().decode()[:3000])
    sys.exit(1)
