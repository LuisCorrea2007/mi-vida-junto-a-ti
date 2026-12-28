"""Actual PostgREST HTTP requests to local disposable PostgreSQL only."""
import base64, datetime as dt, hashlib, hmac, json, os, pathlib, subprocess, sys, time, urllib.error, urllib.request, uuid
BASE = "http://127.0.0.1:18946"
A = "a1111111-1111-4111-8111-111111111111"
B = "a2222222-2222-4222-8222-222222222222"
C = "a3333333-3333-4333-8333-333333333333"
SPACE = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001"
assert os.environ["PGHOST"].startswith("/tmp/ne-scheduled-http.") and os.environ["PGUSER"] == "syntheticqa"
key = pathlib.Path(sys.argv[1]).read_text().strip().encode()
def enc(value):
    return base64.urlsafe_b64encode(value).rstrip(b"=")
def token(actor, role="authenticated", signing_key=key):
    header=enc(b'{"alg":"HS256","typ":"JWT"}')
    claims=enc(json.dumps({"sub":actor,"role":role,"iat":int(time.time()),"exp":int(time.time())+600},separators=(",",":")).encode())
    body=header+b"."+claims
    return (body+b"."+enc(hmac.new(signing_key,body,hashlib.sha256).digest())).decode()
def http(path, actor=None, args=None, method=None, extra=None, bearer=None):
    headers={"Accept":"application/json"}
    if actor or bearer:
        headers["Authorization"]="Bearer "+(bearer or token(actor))
    if extra:headers.update(extra)
    data=None if args is None else json.dumps(args).encode()
    if data is not None:headers["Content-Type"]="application/json"
    req=urllib.request.Request(BASE+path,data=data,headers=headers,method=method or ("POST" if data is not None else "GET"))
    try:
        with urllib.request.urlopen(req,timeout=10) as resp: status,raw=resp.status,resp.read()
    except urllib.error.HTTPError as error: status,raw=error.code,error.read()
    return status,json.loads(raw) if raw else None
def rpc(name,actor,args=None,expected=200):
    status,body=http("/rpc/scheduled_note_"+name+"_v1",actor,args or {})
    if status!=expected:raise AssertionError(f"{name} actor={actor[-4:]} status {status} expected {expected}")
    return body
def denied(path,actor=None,args=None,extra=None,bearer=None):
    status,body=http(path,actor,args,extra=extra,bearer=bearer)
    assert status in (400,401,403,404,406,409),f"expected denial {path} status={status}"
    assert "QA_PRIVATE_WAL_CANARY" not in json.dumps(body)
def psql(sql):
    return subprocess.check_output(["psql","-X","-v","ON_ERROR_STOP=1","-Atqc",sql],text=True).strip()
def current_members():
    return psql("SELECT id||'|'||created_at::text FROM couple_members WHERE user_id='"+B+"'").split("|",1)
# Raw table and private schema inaccessible, even by authorized owner.
denied("/scheduled_notes_v1",A)
denied("/scheduled_notes_v1",A,extra={"Accept-Profile":"ne_note_private"})
denied("/rpc/scheduled_note_binding_v1",args={})
denied("/rpc/scheduled_note_binding_v1",A,args={},bearer=token(A,signing_key=b"wrong-key-for-synthetic-control-012345"))
status,api=http("/",A)
assert status==200 and "ne_note_private" not in json.dumps(api) and '"/scheduled_notes_v1"' not in json.dumps(api)
binding=rpc("binding",A)
assert binding["recipient_id"]==B and binding["owner_member_id"]!=binding["recipient_member_id"]
instant=(dt.datetime.now(dt.timezone.utc)+dt.timedelta(days=2)).replace(second=0,microsecond=0)
local=instant.replace(tzinfo=None).isoformat(timespec="minutes")
options=rpc("time",A,{"local_time":local,"zone_name":"UTC"})
assert len(options)==1 and options[0]["offset_minutes"]==0
request={"request_id":str(uuid.uuid4()),"owner_member":binding["owner_member_id"],"recipient_member":binding["recipient_member_id"],
         "local_time":local,"zone_name":"UTC","instant":options[0]["instant"],"note_title":"QA private title",
         "note_content":"QA_PRIVATE_WAL_CANARY","note_category":"amor"}
created=rpc("create",A,request)
note=created["id"]
assert created["revision"]==1 and rpc("create",A,request)==created
assert rpc("get",A,{"note_id":note})["content"]=="QA_PRIVATE_WAL_CANARY"
assert len(rpc("list",A,{"box":"owned"})["items"])==1
assert rpc("get",B,{"note_id":note}) is None
assert rpc("list",B,{"box":"received"})["items"]==[]
assert rpc("get",C,{"note_id":note}) is None
assert rpc("list",C,{"box":"received"})["items"]==[]
denied("/rpc/scheduled_note_create_v1",C,{**request,"request_id":str(uuid.uuid4())})
denied("/note_replies",B,{"id":str(uuid.uuid4()),"note_id":note,"user_id":B,"content":"synthetic child probe"})
status,legacy=http("/notes?select=id,scheduled_date",B)
assert status==200 and len(legacy)==3,"legacy semantics changed"
print("PASS real HTTP owner/idempotency; before-date recipient and outsider denied; anon/JWT/private schema/child denied; legacy visible")
# Soft cancellation stays author-owned; explicit publish now uses real DB clock.
second=rpc("create",A,{**request,"request_id":str(uuid.uuid4()),"note_title":"QA cancellation"})["id"]
assert rpc("transition",A,{"note_id":second,"expected_revision":1,"action":"cancel"})["revision"]==2
assert rpc("get",B,{"note_id":second}) is None
assert rpc("transition",A,{"note_id":note,"expected_revision":1,"action":"publish_now"})["revision"]==2
assert rpc("get",B,{"note_id":note})["content"]=="QA_PRIVATE_WAL_CANARY"
assert len(rpc("list",B,{"box":"received"})["items"])==1
denied("/rpc/scheduled_note_transition_v1",B,{"note_id":note,"expected_revision":2,"action":"cancel"})
print("PASS actual HTTP due recipient only; cancel remains private; owner-only transition")
# Revoke then rejoin same account and same space, new generation; finally restore
# exact synthetic fixture membership row so legacy fingerprint remains identical.
member_id,created_at=current_members()
assert member_id==binding["recipient_member_id"]
psql("DELETE FROM couple_members WHERE user_id='"+B+"'")
try:
    assert rpc("get",B,{"note_id":note}) is None
    assert rpc("list",B,{"box":"received"})["items"]==[]
    assert rpc("get",A,{"note_id":note})["status"]=="link_changed"
    psql("INSERT INTO couple_members(couple_id,user_id) VALUES('"+SPACE+"','"+B+"')")
    assert rpc("binding",A)["recipient_member_id"]!=member_id
    assert rpc("get",B,{"note_id":note}) is None
    psql("DELETE FROM couple_members WHERE user_id='"+B+"'")
    psql("INSERT INTO couple_members(couple_id,user_id) VALUES('"+SPACE+"','"+C+"')")
    assert rpc("get",C,{"note_id":note}) is None
finally:
    psql("DELETE FROM couple_members WHERE user_id IN ('"+B+"','"+C+"')")
    psql("INSERT INTO couple_members(id,couple_id,user_id,created_at) VALUES('"+member_id+"','"+SPACE+"','"+B+"','"+created_at+"')")
print("PASS actual HTTP revocation, same-pair rejoin generation and new-pair isolation")
