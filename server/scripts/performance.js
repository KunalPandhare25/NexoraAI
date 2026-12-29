// Standalone process only. Never connect Mongoose or start the monitoring daemon.
import { once } from "node:events";
import { monitorEventLoopDelay, PerformanceObserver } from "node:perf_hooks";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { cpus } from "node:os";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { aggregate, find } from "mingo";

if (!process.argv[2]) {
  const runs = [1,5,10,25].map(level => {
    // Each process gets a fresh rate-limit window and a fresh heap.
    const child = spawnSync(process.execPath, ["--expose-gc",process.argv[1],String(level)],
      { encoding:"utf8", windowsHide:true });
    if (child.status !== 0) throw Error(child.stderr || "Fixture failed");
    return JSON.parse(child.stdout.trim().split(/\r?\n/).at(-1));
  });
  const output = process.env.BENCH_OUTPUT || `backend-${randomUUID()}.json`;
  writeFileSync(output, JSON.stringify({node:process.version,cpu:cpus()[0].model,runs},null,2)+"\n", {flag:"wx"});
  console.log(output);
  console.table(runs.map(({routes,...run})=>run));
  process.exit(0);
}
const concurrency = Number(process.argv[2]);
assert.ok([1,5,10,25].includes(concurrency));
Object.assign(process.env, { NODE_ENV:"test", PORT:"5300", CLIENT_URL:"http://127.0.0.1",
  MONGODB_URI:"mongodb://127.0.0.1:1/fixture", JWT_ACCESS_SECRET:randomBytes(32).toString("hex"),
  JWT_ACCESS_EXPIRES_IN:"5m", REFRESH_TOKEN_EXPIRES_IN:"1d", GEMINI_API_KEY:"", DOTENV_CONFIG_QUIET:"true" });
mongoose.set("bufferCommands",false);
const legacy = process.env.BENCH_LOOKUP === "legacy";
const profile = process.env.BENCH_PROFILE === "1";
let cost = {};
const gc = [];
const observer = new PerformanceObserver(list => gc.push(...list.getEntries()));
const {createApp} = await import("../src/app.js");
const id = n => n.toString(16).padStart(24,"0");
const userId = id(1);
const make = (n,offset,fields) => Array.from({length:n},(_,i)=>{
  const createdAt = new Date(Date.now() - i*60000);
  return {_id:id(offset+i),userId,createdAt,updatedAt:createdAt,...fields(i,createdAt)};
});
const rows = {
  User:make(1,1,()=>({role:"admin",email:"fixture@example.org",fullName:"Fixture",isActive:true,sessionVersion:0})),
  Project:make(8,20,i=>({name:"Project "+i,description:"Synthetic"})),
  Conversation:make(16,100,(i,date)=>({title:"Study "+i,isArchived:false,isPinned:false,
    projectId:i%2?id(20+i%8):null,lastMessageAt:date})),
  Message:make(320,200,i=>({conversationId:id(100+i%16),role:i%32<16?"user":"assistant",
    status:"complete",content:"Sample "+i+" "+"synthetic text ".repeat(24)})),
  Bookmark:make(16,600,i=>({conversationId:id(100+i),messageId:id(200+i),note:"Example"})),
  AIUsageEvent:make(48,700,(i,startedAt)=>({startedAt,model:"gemini-test",provider:"gemini",
    audience:"authenticated",status:"successful",purpose:"chat",durationMs:100+i})),
  SecurityEvent:make(32,800,()=>({category:"authentication",type:"login",severity:"info"})),
};
const collections = Object.fromEntries(Object.entries(rows).map(([model,list])=>[mongoose.model(model).collection.name,list]));
const cast = value => value instanceof mongoose.Types.ObjectId ? String(value)
  : Array.isArray(value) ? value.map(cast)
  : value?.constructor === Object ? Object.fromEntries(Object.entries(value).map(([k,v])=>[k,cast(v)])) : value;
let queries=0, aggregations=0, aggregateMs=0, hydrated=0;
mongoose.Query.prototype.exec = async function() {
  const started = profile && performance.now();
  try {
  queries++;
  const cursor = find(rows[this.model.modelName] ?? [], cast(this.getFilter()),this.projection()??{});
  if (this.op==="countDocuments") return cursor.all().length;
  assert.ok(["find","findOne"].includes(this.op));
  const {sort,skip,limit} = this.getOptions();
  if (sort) cursor.sort(sort);
  if (skip) cursor.skip(skip);
  if (limit || this.op==="findOne") cursor.limit(this.op==="findOne"?1:limit);
  const result = cursor.all().map(row=>{
    if (this.mongooseOptions().lean) return row;
    hydrated++;
    return this.model.hydrate(row);
  });
  return this.op==="findOne"?result[0]??null:result;
  } finally {
    if (profile) record(this.model.modelName+"."+this.op,started);
  }
};
function record(key,started) {
  cost[key]=(cost[key]??0)+performance.now()-started;
}
mongoose.Aggregate.prototype.exec = async function() {
  queries++; aggregations++;
  const start=performance.now();
  try {
    const source=rows[this.model().modelName]??[];
    const pipeline=cast(this.pipeline());
    const options={collectionResolver:name=>collections[name]??[]};
    const join=pipeline.at(-1)?.$lookup;
    // Mingo applies a correlated lookup pipeline to the whole foreign collection.
    // Execute the equality join first, then the exact pipeline on each matching set.
    if (!legacy && join?.pipeline && join.as==="window") {
      const {pipeline:stages,...equality}=join;
      const groups=aggregate(source,[...pipeline.slice(0,-1),{$lookup:equality}],options);
      for (const group of groups) group.window=aggregate(group.window,stages,options);
      return groups;
    }
    return aggregate(source,pipeline,options);
  } finally {
    aggregateMs+=performance.now()-start;
    if (profile) record(this.model().modelName+".aggregate",start);
  }
};
const token=jwt.sign({sub:userId},process.env.JWT_ACCESS_SECRET,{issuer:"nexora-ai",audience:"nexora-ai-api",expiresIn:"5m"});
const paths=["auth/me","conversations","conversations/"+id(100)+"/messages","projects","conversations/search","bookmarks",
  "admin/overview","admin/analytics?range=7","admin/ai-analytics?range=7","admin/system/health","admin/security/events","admin/security/overview"];
const server=createApp({securityWrite:async()=>{}}).listen(0,"127.0.0.1");
await once(server,"listening");
const base="http://127.0.0.1:"+server.address().port+"/api/";
const delay=monitorEventLoopDelay({resolution:1});
const round=n=>Math.round(n*100)/100;
function stats(samples) {
  const sorted=samples.slice().sort((a,b)=>a-b);
  const p=q=>round(sorted[Math.ceil(q*sorted.length)-1]);
  return {avg:round(sorted.reduce((a,b)=>a+b,0)/samples.length),median:p(.5),p95:p(.95)};
}
async function micro() {
  const {rankMemory}=await import("../src/services/projectMemory.js");
  const {rankPassages}=await import("../src/services/knowledge/retrieval.js");
  const {createGeminiService}=await import("../src/services/gemini.service.js");
  let events=0;
  const provider=createGeminiService({apiKey:"fixture",model:"fixture",logger:{},
    generateContent:async()=>({text:"reply",usageMetadata:{totalTokenCount:9}}),writeUsage:()=>events++});
  const words=["synthetic","sample","research","unknown"];
  const chunks=rows.Message.slice(0,96).map(({content},i)=>({content:content.repeat(3),
    chunkIndex:i,fileId:"file",offset:i*1500,line:1}));
  const files=[{_id:"file",originalName:"fixture.txt",sourceKey:"fixture"}];
  const tasks={
    memory:()=>rankMemory(rows.Message.slice(0,80),rows.Conversation,words),
    passages:()=>rankPassages(chunks,files,words),
    mockedAI:()=>provider.generateGuestReply([{role:"user",content:"Example"}]),
  };
  const result={};
  for (const [name,task] of Object.entries(tasks)) {
    const times=[];
    for(let i=0;i<35;i++){
      const start=performance.now();
      const value=await task();
      if(i>=5) times.push(performance.now()-start);
      if(name!=="mockedAI") assert.ok(value.length);
    }
    result[name]=stats(times);
  }
  assert.equal(events,35);
  return result;
}
async function call(path) {
  const start=performance.now();
  const res=await fetch(base+path,{headers:{authorization:"Bearer "+token,"content-type":"application/json"},
    ...(path.endsWith("/search")&&{method:"POST",body:JSON.stringify({q:"sample"})})});
  const json=await res.json();
  if (!res.ok) console.error(path,res.status,json.message);
  return {ms:performance.now()-start,ok:res.ok,data:json.data};
}
try {
  const routes={};
  for (const path of paths) {
    const before=queries;
    const result=await call(path);
    assert.ok(result.ok,path);
    if (path==="conversations") assert.equal(result.data.conversations.length,16);
    if (path.endsWith("/messages")) assert.equal(result.data.messages.length,20);
    if (path==="admin/overview") assert.equal(result.data.messages,320);
    if (path.endsWith("/search")) {
      const hits=result.data.results.flatMap(chat=>chat.matches.map(hit=>
        rows.Message.find(row=>row._id===hit.messageId)?.conversationId!==chat.conversationId));
      assert.ok(hits.length);
      routes.searchMismatches=hits.filter(Boolean).length;
      if (!legacy) assert.equal(routes.searchMismatches,0);
    }
    routes[path]={queries:queries-before,samples:[]};
  }
  queries=aggregations=aggregateMs=hydrated=0;
  cost={}; // Exclude warmup from per-model timings too.
  global.gc();
  const memory=()=>{const {heapUsed,rss}=process.memoryUsage();return [heapUsed,rss];};
  const initial=memory();
  delay.enable();
  await new Promise(resolve=>setTimeout(resolve,5));
  const {searchMismatches}=routes;
  delete routes.searchMismatches;
  if (profile) observer.observe({entryTypes:["gc"]});
  const cpu=process.cpuUsage(),start=performance.now();
  let next=0,errors=0;
  const total=paths.length*7;
  await Promise.all(Array.from({length:concurrency},async()=>{
    while(next<total) {
      const path=paths[next++%paths.length];
      const result=await call(path);
      if (!result.ok) errors++;
      routes[path].samples.push(result.ms);
    }
  }));
  const elapsed=performance.now()-start;
  const usage=process.cpuUsage(cpu);
  const end=memory();
  await new Promise(resolve=>setTimeout(resolve,5));
  delay.disable();
  observer.disconnect();
  const samples=Object.values(routes).flatMap(r=>r.samples);
  for(const route of Object.values(routes)) {
    Object.assign(route,stats(route.samples));
    delete route.samples;
  }
  global.gc();
  console.log(JSON.stringify({concurrency,total,errors,elapsed,legacy,searchMismatches,
    ...(profile && {cost,gcMs:gc.filter(e=>e.startTime>=start && e.startTime<start+elapsed).reduce((n,e)=>n+e.duration,0)}),
    ...stats(samples),rps:round(total*1000/elapsed),
    queries,hydrated,aggregations,aggregateMs:round(aggregateMs),cpuPercent:round((usage.user+usage.system)/elapsed/10),
    loopP95:round(delay.percentile(95)/1e6),initial,end,afterGC:memory(),routes,micro:await micro()}));
  assert.equal(errors,0);
} finally {server.close();server.closeAllConnections();}
