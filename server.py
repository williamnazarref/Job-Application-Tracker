"""Single-owner access-code protected Job Application Tracker. Python 3.10+."""
from pathlib import Path
from datetime import datetime, timezone
import argparse, getpass, hashlib, hmac, json, os, secrets, sqlite3, time
from urllib.parse import urlsplit
from contextlib import contextmanager
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from starlette.concurrency import run_in_threadpool
import uvicorn

ROOT=Path(__file__).resolve().parent
DATA=Path(os.environ.get("TRACKER_DATA_DIR", str(ROOT/"data"))).resolve()
DB=DATA/"tracker.sqlite3"
ORIGIN=os.environ.get("TRACKER_PUBLIC_ORIGIN","http://127.0.0.1:8765").rstrip("/")
u=urlsplit(ORIGIN)
if u.scheme not in ("http","https") or not u.hostname or u.path or u.query or u.fragment:
    raise RuntimeError("TRACKER_PUBLIC_ORIGIN must be the exact site origin (scheme and host, no path).")
if u.scheme!="https" and u.hostname not in ("127.0.0.1","localhost","::1"):
    raise RuntimeError("A non-local deployment must use an HTTPS public origin.")
COOKIE="tracker_session"
SESSION_SECONDS=12*3600
WINDOW=15*60
MAX_BODY=64*1024*1024
KDF_ROUNDS=600_000
app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None)

@contextmanager
def connection():
    DATA.mkdir(parents=True,exist_ok=True)
    try: DATA.chmod(0o700)
    except OSError: pass
    c=sqlite3.connect(DB,timeout=15)
    c.row_factory=sqlite3.Row
    try:
        yield c
        c.commit()
    except BaseException:
        c.rollback()
        raise
    finally: c.close()

def initialize():
    with connection() as c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS access (id INTEGER PRIMARY KEY CHECK(id=1), salt BLOB NOT NULL, digest BLOB NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions (token_hash BLOB PRIMARY KEY, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS attempts (bucket TEXT PRIMARY KEY, started INTEGER NOT NULL, count INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS tracker (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, state TEXT);
        INSERT OR IGNORE INTO tracker(id,revision,state) VALUES(1,0,NULL);
        """)
    try: DB.chmod(0o600)
    except OSError: pass

def digest_code(code,salt):
    return hashlib.pbkdf2_hmac("sha256",code.encode("utf-8"),salt,KDF_ROUNDS)

def configure_code(code,days,replace=False):
    code=code.strip()
    if not 16<=len(code)<=256: raise ValueError("Access code must contain 16–256 characters after trimming.")
    if not 1<=days<=3650: raise ValueError("Expiry must be 1–3650 days.")
    initialize()
    salt=secrets.token_bytes(32);digest=digest_code(code,salt);expiry=int(time.time())+days*86400
    with connection() as c:
        c.execute("BEGIN IMMEDIATE")
        if not replace and c.execute("SELECT id FROM access WHERE id=1").fetchone():
            raise ValueError("An access code already exists. Use rotate-code to replace it.")
        c.execute("INSERT OR REPLACE INTO access(id,salt,digest,expires) VALUES(1,?,?,?)",(salt,digest,expiry))
        c.execute("DELETE FROM sessions")
        c.execute("DELETE FROM attempts")
    return expiry

def configured():
    initialize()
    with connection() as c: return c.execute("SELECT 1 FROM access WHERE id=1").fetchone() is not None

def sha_token(t): return hashlib.sha256(t.encode("ascii")).digest()

def session_valid(token):
    if not token or not 20<=len(token)<=128 or not token.isascii(): return False
    now=int(time.time())
    with connection() as c:
        row=c.execute("SELECT s.expires AS session_exp,a.expires AS code_exp FROM sessions s CROSS JOIN access a WHERE s.token_hash=? AND a.id=1",(sha_token(token),)).fetchone()
        return bool(row and row["session_exp"]>now and row["code_exp"]>now)

def reserve_attempt(c,bucket,now,limit):
    row=c.execute("SELECT started,count FROM attempts WHERE bucket=?",(bucket,)).fetchone()
    if row and now-row["started"]<WINDOW:
        if row["count"]>=limit: return False
        c.execute("UPDATE attempts SET count=count+1 WHERE bucket=?",(bucket,))
    else: c.execute("INSERT OR REPLACE INTO attempts(bucket,started,count) VALUES(?,?,1)",(bucket,now))
    return True

def verify_login(code,client):
    now=int(time.time());bucket="ip:"+client
    with connection() as c:
        c.execute("BEGIN IMMEDIATE")
        c.execute("DELETE FROM attempts WHERE started<?",(now-WINDOW,))
        # Reserve before hashing, to limit parallel attempts too.
        for b,limit in ((bucket,8),("global",40)):
            if not reserve_attempt(c,b,now,limit):
                return "limited",None,0
        auth=c.execute("SELECT salt,digest,expires FROM access WHERE id=1").fetchone()
    salt=auth["salt"] if auth else b"\x00"*32
    wanted=auth["digest"] if auth else b"\x00"*32
    got=digest_code(code,salt)
    if not hmac.compare_digest(got,wanted) or not auth or auth["expires"]<=now:
        return "invalid",None,0
    token=secrets.token_urlsafe(32)
    with connection() as c:
        c.execute("BEGIN IMMEDIATE")
        # Recheck in case the code was rotated during hashing.
        auth_now=c.execute("SELECT digest,expires FROM access WHERE id=1").fetchone()
        if not auth_now or not hmac.compare_digest(auth_now["digest"],wanted) or auth_now["expires"]<=int(time.time()):
            return "invalid",None,0
        expiry=min(int(time.time())+SESSION_SECONDS,auth_now["expires"])
        c.execute("DELETE FROM sessions WHERE expires<=?",(now,))
        c.execute("INSERT INTO sessions(token_hash,expires) VALUES(?,?)",(sha_token(token),expiry))
        c.execute("DELETE FROM attempts WHERE bucket=?",(bucket,))
    return "ok",token,expiry-int(time.time())

def err(status,message): return JSONResponse({"error":message},status_code=status)
def authorized(req): return session_valid(req.cookies.get(COOKIE))
def same_origin(req,needs_json=True):
    if req.headers.get("origin")!=ORIGIN or req.headers.get("x-tracker-request")!="1": return False
    if needs_json and req.headers.get("content-type","").split(";")[0].strip().lower()!="application/json": return False
    return True

async def read_json(req,limit):
    content=bytearray()
    async for chunk in req.stream():
        if len(content)+len(chunk)>limit: raise OverflowError("Request too large")
        content.extend(chunk)
    return json.loads(content)

@app.middleware("http")
async def security_headers(req,call_next):
    # Host validation prevents alternate origins; reverse proxy must preserve the public Host.
    if req.headers.get("host","").lower()!=u.netloc.lower():
        return err(400,"Unexpected host.")
    res=await call_next(req)
    res.headers["Cache-Control"]="no-store"
    res.headers["X-Content-Type-Options"]="nosniff"
    res.headers["Referrer-Policy"]="no-referrer"
    res.headers["X-Frame-Options"]="DENY"
    res.headers["Content-Security-Policy"]="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    if u.scheme=="https": res.headers["Strict-Transport-Security"]="max-age=86400"
    return res

@app.get("/")
def index(req:Request):
    return RedirectResponse("/tracker" if authorized(req) else "/login",status_code=303)

@app.get("/login")
def login(req:Request):
    if authorized(req): return RedirectResponse("/tracker",status_code=303)
    return FileResponse(ROOT/"assets/login.html",media_type="text/html")

@app.get("/assets/login.css")
def login_css(): return FileResponse(ROOT/"assets/login.css",media_type="text/css")

@app.get("/assets/login.js")
def login_js(): return FileResponse(ROOT/"assets/login.js",media_type="application/javascript")

@app.get("/tracker")
def tracker(req:Request):
    if not authorized(req): return RedirectResponse("/login",status_code=303)
    return FileResponse(ROOT/"assets/tracker.html",media_type="text/html")

@app.get("/assets/tracker.js")
def tracker_js(req:Request):
    if not authorized(req): return err(401,"Sign in required.")
    return FileResponse(ROOT/"assets/tracker.js",media_type="application/javascript")

@app.post("/api/login")
async def api_login(req:Request):
    if not same_origin(req): return err(403,"Request not permitted.")
    try:
        payload=await read_json(req,4096)
        raw=payload.get("code") if isinstance(payload,dict) else None
        code=raw.strip() if isinstance(raw,str) else ""
    except (ValueError,OverflowError): return err(400,"Invalid request.")
    if not code or len(code)>256: return err(401,"Invalid or expired access code.")
    # Do not trust unconfigured forwarding headers; remote proxies may share a rate bucket.
    status,token,seconds=await run_in_threadpool(verify_login,code,req.client.host if req.client else "unknown")
    if status=="limited": return JSONResponse({"error":"Too many attempts. Try again later."},status_code=429,headers={"Retry-After":str(WINDOW)})
    if status!="ok": return err(401,"Invalid or expired access code.")
    response=JSONResponse({"ok":True})
    response.set_cookie(COOKIE,token,max_age=seconds,httponly=True,secure=u.scheme=="https",samesite="strict",path="/")
    return response

@app.post("/api/logout")
def logout(req:Request):
    if not same_origin(req,False): return err(403,"Request not permitted.")
    token=req.cookies.get(COOKIE)
    if token and token.isascii():
        with connection() as c: c.execute("DELETE FROM sessions WHERE token_hash=?",(sha_token(token),))
    res=JSONResponse({"ok":True});res.delete_cookie(COOKIE,path="/",secure=u.scheme=="https",httponly=True,samesite="strict");return res

@app.get("/api/state")
def get_state(req:Request):
    if not authorized(req): return err(401,"Sign in required.")
    with connection() as c: row=c.execute("SELECT revision,state FROM tracker WHERE id=1").fetchone()
    return {"revision":row["revision"],"state":json.loads(row["state"]) if row["state"] else None}

def validate_state(state):
    if not isinstance(state,dict) or not isinstance(state.get("apps"),list): raise ValueError("Invalid tracker state.")
    for a in state["apps"]:
        if not isinstance(a,dict) or not isinstance(a.get("company"),str) or not a["company"].strip() or not isinstance(a.get("role"),str) or not a["role"].strip(): raise ValueError("Invalid application record.")
    if not isinstance(state.get("checks",{}),dict) or not isinstance(state.get("weeklyMetrics",{}),dict): raise ValueError("Invalid tracker state.")
    return json.dumps(state,ensure_ascii=False,allow_nan=False,separators=(",",":"))

def write_state(token,revision,state_json):
    # Verify authorization again inside the write transaction to respect code rotation/logout.
    now=int(time.time())
    with connection() as c:
        c.execute("BEGIN IMMEDIATE")
        row=c.execute("SELECT 1 FROM sessions s CROSS JOIN access a WHERE a.id=1 AND s.token_hash=? AND s.expires>? AND a.expires>?",(sha_token(token),now,now)).fetchone()
        if not row: return 401,None
        result=c.execute("UPDATE tracker SET revision=revision+1,state=? WHERE id=1 AND revision=?",(state_json,revision))
        if result.rowcount!=1:return 409,None
        return 200,revision+1

@app.put("/api/state")
async def put_state(req:Request):
    if not same_origin(req): return err(403,"Request not permitted.")
    if not await run_in_threadpool(authorized,req):return err(401,"Sign in required.")
    try:
        payload=await read_json(req,MAX_BODY)
        if not isinstance(payload,dict) or type(payload.get("revision")) is not int or payload["revision"]<0: raise ValueError("Invalid revision")
        state_json=validate_state(payload.get("state"))
    except OverflowError:return err(413,"Backup too large for this server.")
    except (ValueError,TypeError,RecursionError):return err(400,"Invalid tracker data.")
    status,revision=await run_in_threadpool(write_state,req.cookies.get(COOKIE),payload["revision"],state_json)
    if status==409:return err(409,"Server data changed. Reload before saving.")
    if status==401:return err(401,"Sign in required.")
    return {"revision":revision}

def main():
    parser=argparse.ArgumentParser(description="Job Application Tracker")
    sub=parser.add_subparsers(dest="command",required=True)
    for command in ("init-code","rotate-code"):
        p=sub.add_parser(command);p.add_argument("--days",type=int,default=365);p.add_argument("--choose",action="store_true",help="Enter your own code privately (16–256 characters)")
    run=sub.add_parser("serve");run.add_argument("--host",default="127.0.0.1");run.add_argument("--port",type=int,default=8765)
    args=parser.parse_args();initialize()
    if args.command in ("init-code","rotate-code"):
        if args.choose:
            code=getpass.getpass("Enter access code: ");again=getpass.getpass("Confirm access code: ")
            if code.strip()!=again.strip():raise SystemExit("Codes do not match.")
        else:code=secrets.token_urlsafe(24)
        try:expiry=configure_code(code,args.days,replace=args.command=="rotate-code")
        except ValueError as e:raise SystemExit(str(e))
        print("\nAccess code configured. Expires "+datetime.fromtimestamp(expiry,timezone.utc).strftime("%Y-%m-%d %H:%M UTC")+".")
        if not args.choose:print("YOUR PRIVATE ACCESS CODE (shown once): "+code)
        print("Keep it in your password manager. It is not shown on the login page.")
    elif args.command=="serve":
        if not configured():raise SystemExit("No access code configured. Run python server.py init-code first.")
        print("Open "+ORIGIN+" in your browser.")
        uvicorn.run(app,host=args.host,port=args.port,proxy_headers=False,access_log=False)

if __name__=="__main__": main()
else: initialize()
