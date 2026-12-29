import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import jwt from "jsonwebtoken";
import { aggregate, find } from "mingo";
import { auditText, changeAccount } from "../src/routes/adminUsers.js";
import env from "../src/config/env.js";
import { createApp } from "../src/app.js";
import { createAuthService } from "../src/services/auth.service.js";
import { reportQuery } from "../src/routes/security.routes.js";
import Event, { threshold, retention, windowMinutes } from "../src/models/SecurityEvent.js";
import { monitorSecurity, diagnostics } from "../src/services/security.js";

const ref = "123456789012345678901234";
test("strict schema, retention, rate enforcement, bounded deduplication and failure isolation", async () => {
  const rows = [];
  let time = Date.now();
  const monitor = monitorSecurity(row => rows.push(row), () => time);
  function hit(handler) {
    const res = Object.assign(new EventEmitter(), { statusCode: 429, hasHeader: () => true });
    const req = { ip: "192.0.2.1", path: "/shares/private", body: { password: "private" } };
    handler(req,res,()=>{});
    res.emit("finish");
    req.security("rate_limit");
  }
  for (let i=0;i<threshold+1;i++) { hit(monitor); await Promise.resolve(); }
  assert.equal(rows.length,threshold+2);
  assert.equal(rows.filter(r=>r.category==="alert").length,1);
  time += windowMinutes*60000;
  for (let i=0;i<threshold;i++) { hit(monitor); await Promise.resolve(); }
  assert.equal(rows.filter(r=>r.category==="alert").length,2);
  assert.doesNotMatch(JSON.stringify(rows),/private|192\.0|password/);
  await new Event(rows[0]).validate();
  await assert.rejects(new Event({...rows[0], severity:"Info"}).validate());
  assert.throws(()=>new Event({...rows[0], token:"private"}));
  assert.equal(Event.schema.indexes()[0][1].expireAfterSeconds, retention*86400);
  hit(monitorSecurity(()=>{throw Error("private")}));
  assert.ok(diagnostics.failures);
});

test("report bounds and literal search", () => {
  for (const q of [{days:"90"}, {page:"0"}, {from:"2025-01-01",to:"2025-04-01"},
    {severity:["High"]},{type:"__proto__"},{account:"x"},{order:"1"},{debug:"true"}])
    assert.throws(()=>reportQuery(q));
  const q = reportQuery({search:"login failed",page:"2",severity:"Warning",order:"asc",account:ref});
  assert.deepEqual(q.filter.$and[0].$or[0].type.$in,["login_failed","repeated_login_failed"]);
  assert.equal(q.filter.account,ref);
  assert.equal(q.page,2);
  assert.equal(q.sort.createdAt,1);
  const now = Date.UTC(2026, 0, 1);
  const past = { from:"2020-01-01", to:"2020-01-02" };
  assert.equal(+reportQuery(past,false,true,false,now).filter.createdAt.$gte, now-retention*86400000);
  assert.equal(+reportQuery(past,true,true,false,now).filter.createdAt.$gte, Date.parse(past.from));
});

test("all report endpoints require current admin identity and allowlist output", async t => {
  const user = { _id:ref, isActive:true, role:"user" };
  const service = createAuthService({UserModel:{findById:async()=>user}});
  const row = { _id:ref, createdAt:new Date(Date.now()-10000), type:"login", source:"private",
    route:"<script>", severity:"Info", description:"private", account:ref, action:"promote", target:ref, reason:' =1,"test"' };
  const model = audit => ({
    aggregate:pipeline=>({option:()=>aggregate([row],pipeline)}),
    findOne:()=>({sort(){return this},maxTimeMS(){return this},lean:()=>row}),
    find(filter){
      const cursor = find(audit ? [row] : Array(22).fill(row), filter);
      return {sort(s){cursor.sort(s);return this},skip(n){cursor.skip(n);return this},
        limit(n){cursor.limit(n);return this},maxTimeMS(){return this},lean:()=>cursor.all()};
    }
  });
  const recorded = [];
  const server = createApp({service, securityWrite:r=>recorded.push(r),adminModels:{
    events:model(false), actions:model(true), users:{find:()=>({limit(){return this},maxTimeMS(){return this},lean:()=>[]})}
  }}).listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>server.close());
  const token = jwt.sign({sub:ref,role:"admin"},env.jwtAccessSecret,{audience:"nexora-ai-api",issuer:"nexora-ai",expiresIn:"1m"});
  const get = (path,auth=true)=>fetch("http://127.0.0.1:"+server.address().port+"/api/admin/"+path,
    {headers:auth?{authorization:"Bearer "+token}:{}});
  const paths = ["security/overview","security/events","security/events/"+ref,"audit-logs","security/export.csv","audit-logs/export.csv"];
  for (const path of paths) {
    assert.equal((await get(path,false)).status,401);
    assert.equal((await get(path)).status,403);
  }
  user.role="admin";
  user.isActive=false;
  for (const path of paths) assert.equal((await get(path)).status,401);
  user.isActive=true;
  for (const path of paths) {
    const res=await get(path);
    assert.equal(res.status,200);
    assert.match(res.headers.get("cache-control"),/private, no-store/);
    if (path.endsWith(".csv")) {
      assert.equal(res.headers.get("access-control-expose-headers"), "Content-Disposition");
      assert.match(res.headers.get("content-disposition"),/filename="?nexora-(security|audit-logs)-\d{4}-\d\d-\d\d_\d{4}-\d\d-\d\d\.csv"?$/);
    }
    const body=await res.text();
    assert.doesNotMatch(body,/private|script>|password|source"/);
    if (path.startsWith("audit")) assert.match(body,/CLI operator.*Historical account/);
    if (path==="audit-logs/export.csv") assert.match(body,/"' =1,""test"""/);
    if (path==="security/overview") assert.equal(JSON.parse(body).data.totals.login,1);
  }
  assert.ok(recorded.some(r=>r.type==="admin_denied"));
  const page = await (await get("security/events?search=login&severity=Info&page=2")).json();
  assert.equal(page.data.rows.length,2);
  assert.equal((await (await get("audit-logs?search=test")).json()).data.rows.length,1);
  assert.equal((await get("security/events?days=91")).status,400);
  user.sessionVersion=1;
  assert.equal((await get("security/events")).status,401);
});

test("audit insert failures abort the transaction and sensitive text is redacted", async () => {
  for (const text of ["192.0.2.10", "password=example", "mongodb://example", "Bearer example"])
    assert.equal(auditText(text),"[redacted]");
  let committed = false;
  const session = {};
  await assert.rejects(changeAccount({
    async transaction(work) { await work(session); committed = true; },
    users: {
      findOne:()=>({session:()=>({lean:()=>({role:"user",isActive:false})})}),
      updateOne:()=>({modifiedCount:1})
    },
    actions:{create(rows,opts){assert.equal(opts.session,session);throw Error("write failed")}}
  },"actor",ref,{confirmed:true,isActive:true},false),/write failed/);
  assert.equal(committed,false);
});

test("successful login, protected fields and anonymous restoration use sanitized events", async t => {
  const rows=[];
  const server=createApp({securityWrite:r=>rows.push(r),service:{
    login:async()=>({user:{id:ref},accessToken:"private",refreshToken:"private",csrfToken:"private",refreshExpiresAt:new Date(Date.now()+10000)}),
    getCsrfToken:async()=>{throw Object.assign(Error("Invalid session"),{statusCode:401})}
  }}).listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>server.close());
  const base="http://127.0.0.1:"+server.address().port+"/api/auth/";
  const login=extra=>fetch(base+"login",{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({email:"private@example.org",password:"private-password",...extra})});
  assert.equal((await login({})).status,200);
  assert.equal((await login({role:"admin"})).status,400);
  assert.equal((await fetch(base+"csrf")).status,401);
  assert.deepEqual(rows.map(r=>r.type),["login","protected_fields"]);
  assert.doesNotMatch(JSON.stringify(rows),/private|password|email/i);
});
