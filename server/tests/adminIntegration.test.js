import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import jwt from "jsonwebtoken";
import { aggregate, find } from "mingo";
import { createApp } from "../src/app.js";
import env from "../src/config/env.js";
import { createAuthService } from "../src/services/auth.service.js";
import { createGeminiService } from "../src/services/gemini.service.js";
import { usageReport } from "../src/services/usageReport.js";
import { geminiCheck } from "../src/services/monitoring/checks.js";
import { settings } from "../src/config/monitoring.js";

function collection(rows = []) {
  function query(filter, one = false) {
    const cursor = find(rows, filter);
    return {
      sort(order) { cursor.sort(order); return this; },
      skip(offset) { cursor.skip(offset); return this; },
      limit(count) { cursor.limit(count); return this; },
      session() { return this; }, maxTimeMS() { return this; },
      lean() { return one ? cursor.all()[0] : cursor.all(); },
    };
  }
  return {
    find: filter => query(filter), findOne: filter => query(filter,true),
    aggregate: pipeline => ({ option: () => aggregate(rows, pipeline, { collectionResolver: () => [] }) }),
    countDocuments: filter => ({ hint() { return this; }, maxTimeMS: () => find(rows,filter).all().length }),
    create(items) {
      for (const entry of items) rows.push({ ...entry, _id: String(rows.length+1).padStart(24,"0"), createdAt: new Date() });
    },
  };
}

test("registration, login, suspension, reactivation and revocation flow through protected reports", async t => {
  const admin = { _id:"a".repeat(24), fullName:"Operator", role:"admin", isActive:true, createdAt:new Date(0) };
  const rows = [admin], actions = [], events = [];
  const target = "b".repeat(24);
  const users = collection(rows);
  users.updateOne = (filter, update) => {
    const row = find(rows,filter).all()[0];
    Object.assign(row,update.$set);
    row.sessionVersion += update.$inc?.sessionVersion ?? 0;
    return { modifiedCount:1 };
  };
  const models = { users, events:collection(events), actions:collection(actions), transaction:work=>work({}),
    sessions:{ updateMany:async()=>({}) }, projects:collection(), projectFiles:collection(),
    conversations:collection(), messages:collection(), savedMessages:collection(), sharedConversations:collection() };
  const service = createAuthService({
    UserModel:{
      findById:id=>rows.find(r=>r._id===id),
      create(input) {
        const row = { ...input, _id:target, createdAt:new Date(), sessionVersion:0, isActive:true, save:async()=>{} };
        rows.push(row);
        return row;
      },
      findOne:({email})=>({select:()=>rows.find(r=>r.email===email)}),
    },
    RefreshSessionModel:{ create:async row=>row, exists:async filter=>filter.userId===admin._id },
  });
  const server = createApp({service,adminModels:models,securityWrite:r=>models.events.create([r])}).listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await once(server,"listening");
  const sign = expiresIn => jwt.sign({sub:admin._id},env.jwtAccessSecret,
    {issuer:"nexora-ai",audience:"nexora-ai-api",expiresIn});
  const token = sign("5m");
  async function request(path, {method="GET",body,bearer=token,status=200}={}) {
    const response = await fetch("http://127.0.0.1:"+server.address().port+"/api/"+path,{
      method, headers:{authorization:"Bearer "+bearer,"content-type":"application/json","x-csrf-token":"f".repeat(48)},
      body:JSON.stringify(body),
    });
    assert.equal(response.status,status,path);
    const json = await response.json();
    if (path.startsWith("admin/")) assert.doesNotMatch(JSON.stringify(json),/password|PRIVATE|tokenHash|accessToken/i);
    return json.data;
  }
  await request("admin/me",{bearer:sign(-1),status:401});
  const credentials = {email:"fixture@example.org",password:"PRIVATE-password"};
  await request("auth/register",{method:"POST",status:201,body:{...credentials,fullName:"Fixture Member"}});
  const login = () => request("auth/login",{method:"POST",body:credentials});
  const initial = await login();
  const stats = await request("admin/analytics?range=7");
  assert.equal(stats.current.users,1);
  assert.equal(stats.lifetime.enabled,2);
  const change = (isActive,reason) => request("admin/users/"+target+"/status",
    {method:"PATCH",body:{confirmed:true,isActive,reason}});
  await change(false,"Synthetic review");
  assert.equal((await request("admin/users?status=suspended")).users[0].id,target);
  assert.equal((await request("admin/analytics")).lifetime.disabled,1);
  await request("auth/login",{method:"POST",body:credentials,status:401});
  await change(true);
  assert.equal((await request("admin/analytics")).lifetime.enabled,2);
  await request("auth/me",{bearer:initial.accessToken,status:401});
  const active = await login();
  await request("auth/me",{bearer:active.accessToken});
  await request("admin/users/"+target+"/revoke-sessions",{method:"POST",body:{confirmed:true}});
  await request("auth/me",{bearer:active.accessToken,status:401});
  const audit = await request("admin/audit-logs?order=asc");
  assert.deepEqual(audit.rows.map(r=>r.action),["suspend","reactivate","revoke"]);
  const report = await request("admin/security/overview");
  assert.equal(report.totals.actions,3);
  assert.equal(report.totals.login,2);
  assert.equal(report.totals.failed,1);
  assert.equal(report.categories.authentication,4);
  assert.equal(report.totals.events,events.length);
  admin.role="user";
  await request("admin/security/overview",{status:403});
});

test("provider outcomes reach both AI usage and Gemini health without prompt content", async () => {
  const rows = [];
  let fail = false;
  const service = createGeminiService({apiKey:"fixture",model:"fixture-model",logger:{},
    writeUsage:event=>rows.push(event),generateContent:async()=>{
      if (fail) throw Object.assign(Error("PRIVATE"),{status:503});
      return {text:"PRIVATE reply",usageMetadata:{totalTokenCount:17}};
    }});
  const generate = () => service.generateGuestReply([{role:"user",content:"PRIVATE input"}]);
  await generate();
  fail=true;
  await assert.rejects(generate());
  const model = collection(rows);
  const now = new Date(Date.now()+1);
  const report = await usageReport({},model,now);
  assert.equal(report.current.requests,2);
  assert.equal(report.current.successful,1);
  assert.equal(report.current.failed,1);
  assert.equal(report.current.totalTokens,17);
  assert.equal(report.current.totalTokensCoverage,50);
  const check = await geminiCheck(model,{...settings,minimum:2,warn:20,critical:80},now);
  assert.equal(check.status,"degraded");
  assert.equal(check.failures,1);
  assert.doesNotMatch(JSON.stringify([report,check]),/PRIVATE/);
});

test("oversized AI reports fail explicitly instead of returning a partial model table", async () => {
  const now = new Date("2026-12-12T12:00:00Z");
  const rows = Array.from({length:1001}, (_,i) => ({
    model:"fixture-"+i, startedAt:new Date(+now-1000), status:"successful", durationMs:10,
  }));
  await assert.rejects(usageReport({},collection(rows),now), { statusCode:422 });
});
