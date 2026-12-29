// Run from client after npm run build. All API calls are intercepted locally.
import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync, brotliCompressSync } from "node:zlib";
import { preview, build } from "vite";
import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
import { cpus } from "node:os";
const { chromium } = createRequire(import.meta.url)("playwright");
const log = data => console.log(JSON.stringify(data));
const assets = {};
for (const file of readdirSync("dist/assets")) {
  const bytes = readFileSync("dist/assets/" + file);
  assets[file] = [bytes.length,gzipSync(bytes).length,brotliCompressSync(bytes).length];
}
const sum = files => files.reduce((a,k)=>a.map((n,i)=>n+assets[k][i]),[0,0,0]);
for (const ext of ["js","css","woff2"]) {
  const files = Object.keys(assets).filter(k=>k.endsWith("."+ext));
  log({ext,total:sum(files),files:Object.fromEntries(files.map(k=>[k,assets[k]]))});
}
const output = await build({logLevel:"silent",build:{write:false}});
const chunks = new Map(output.output.filter(c => c.type === "chunk").map(c => [c.fileName, c]));
const checked = new Set();
function checkImports(name, stack = []) {
  if (checked.has(name)) return;
  assert.ok(!stack.includes(name), "Circular static imports " + [...stack, name].join(" -> "));
  for (const dep of chunks.get(name)?.imports ?? []) checkImports(dep, [...stack, name]);
  checked.add(name);
}
for (const name of chunks.keys()) checkImports(name);
for (const chunk of output.output.filter(c=>c.type==="chunk" && (c.isEntry || c.code.length>50000))) {
  const lengths = {};
  for (const [path,mod] of Object.entries(chunk.modules)) {
    const name = path.split("node_modules/").at(1)?.split("/")[0] ?? "local";
    lengths[name] = (lengths[name]||0)+mod.renderedLength;
  }
  log({chunk:chunk.name,modules:Object.entries(lengths).sort((a,b)=>b[1]-a[1]).slice(0,10)});
}
const server = await preview({preview:{host:"127.0.0.1",port:5288},logLevel:"error"});
const origin = server.resolvedUrls.local[0];
const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL});
log({browser:browser.version(),node:process.version,cpu:cpus()[0].model});
const id = "1".repeat(24);
const date = "2026-03-01";
const daily = Array.from({length:7},(_,i)=>({date:"2026-03-0"+(i+1),users:i+1,activeUsers:4+i,
  conversations:10+i,userMessages:20,aiResponses:18,projects:i}));
const analytics = {daily,current:daily[0],previous:daily[0],changes:{},generatedAt:date+"T12:00:00Z",
  period:{current:{start:date,end:daily[6].date},previous:{start:"2026-02-22",end:"2026-02-28"}},
  lifetime:{users:60,disabled:5,enabled:55,messages:600,projects:30,conversations:120}};
function fixture(n) {
  return Array.from({length:n},(_,i)=>({
    conversationId:id,id:String(i+1).padStart(24,"0"),status:"complete",createdAt:date,
    ...(i%2 ? {role:"assistant",versionGroupId:String(i).padStart(24,"0"),version:1,
      content:"## Review "+i+"\n\n"+("A **synthetic** comparison of approaches with inline `examples` and constraints. ".repeat(8))+
        (i%10===1?"\n\n|Case|Score|\n|---|---|\n|A|3|\n|B|8|\n\n```js\nconst score = 8;\n```":"")}
    : {role:"user",content:"Compare these results "+i,attachments:i%10===0?[{name:"data.csv",mimeType:"text/csv",size:1024}]:[]})
  }));
}
const frame = page => page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
async function run(path,n,guest=false) {
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(30000);
  const requests = new Set(), calls = {};
  const messages = fixture(n);
  page.on("pageerror",e=>console.error(e.message));
  await page.route("**/*",route=>{
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith("/api/")) {
      if (!url.href.startsWith(origin)) return route.abort();
      if (url.pathname.endsWith(".js")) requests.add(url.pathname.split("/").pop());
      return route.continue();
    }
    const key = url.pathname.slice(5);
    calls[key]=(calls[key]||0)+1;
    if (guest) return route.fulfill({status:401,json:{}});
    const user={id:"fixture",role:"admin",fullName:"Synthetic Test",email:"fixture@example.org"};
    const data = key==="admin/analytics"?analytics:key==="admin/me"?{role:"admin"}:
      {user,projects:[],conversations:[{id,title:"Fixture",createdAt:date}],messages:key.endsWith("/messages")?messages:[],
        pagination:{total:n,page:1,hasNextPage:false}};
    return route.fulfill({json:{data}});
  });
  await page.addInitScript(()=>{
    window.showSaveFilePicker=undefined;
    const real=window.fetch;
    window.fetch=(url,opts)=>{
      if (!String(url).endsWith("/chat/stream")) return real(url,opts);
      const stream=new ReadableStream({start(controller){
        const emit=(event,data)=>controller.enqueue(new TextEncoder().encode("event: "+event+"\ndata: "+JSON.stringify(data)+"\n\n"));
        window.pushPart=()=>emit("text-delta",{delta:"fixture "});
        window.finishParts=()=>{
          emit("generation-completed",{message:{role:"assistant",content:"fixture done",status:"complete"}});
          controller.close();
        };
      }});
      return Promise.resolve(new Response(stream,{headers:{"Content-Type":"text/event-stream"}}));
    };
  });
  await page.goto(origin+path);
  const ready=path==="login"?"input[type=password]":path==="admin"?".admin-cards":guest?"#chat-message":".chat-message__markdown";
  await page.locator(ready).first().waitFor();
  const result={path,n,guest,ready:Math.round(await frame(page))};
  if(path==="admin") await page.locator(".analytics-plot svg").nth(5).waitFor();
  if(n) {
    await page.locator(".chat-message").nth(n-1).waitFor();
    await page.locator(".chat-code-block").first().waitFor();
  }
  await page.evaluate(()=>document.fonts.ready);
  result.settled=Math.round(await frame(page));
  const js=[...requests].filter(k=>assets[k]);
  Object.assign(result,{js:sum(js),largest:Math.max(...js.map(k=>assets[k][0])),files:js,calls});
  if(process.env.CHECK_SPLITS){
    if (n) assert.equal(calls.conversations, 1);
    if (path === "login") assert.ok(!js.some(k => /DashboardPage|AppShell|ProjectPage/.test(k)));
    if(path!=="admin") assert.ok(!js.some(k=>/AdminLayout|Analytics|recharts|ComposedChart|CartesianChart/.test(k)));
    if(guest) assert.ok(!js.some(k=>/MessageMarkdown|CodeBlock|pdfmake|exportPdf/.test(k)));
  }
  if(guest && path==="chat"){
    const start=performance.now();
    await page.getByLabel("Switch to dark theme").first().click();
    await frame(page);
    result.theme=Math.round(performance.now()-start);
  }
  if(path==="admin"){
    const cdp=await page.context().newCDPSession(page);
    result.navigation=[];
    for(let i=0;i<4;i++){
      await page.getByRole("navigation").getByText(i%2?"Overview":"Platform analytics",{exact:true}).click();
      await page.locator(".analytics-plot svg").nth(5).waitFor();
      await frame(page);
      await cdp.send("HeapProfiler.collectGarbage");
      result.navigation.push(await cdp.send("Memory.getDOMCounters"));
    }
  }
  if(n===2) {
    let start=performance.now();
    await page.getByLabel(/^Actions for /).first().click();
    await page.getByRole("menuitem",{name:"Export Chat"}).click();
    await page.getByLabel("File format").waitFor();
    await frame(page);
    result.dialog=Math.round(performance.now()-start);
    start=performance.now();
    const [file]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"Save",exact:true}).click()]);
    assert.equal(readFileSync(await file.path()).subarray(0,5).toString(),"%PDF-");
    result.pdf=Math.round(performance.now()-start);
    await page.getByRole("dialog").waitFor({state:"hidden"});
    const cdp=await page.context().newCDPSession(page);
    const sample=async()=>{
      await cdp.send("HeapProfiler.collectGarbage");
      return {...await cdp.send("Memory.getDOMCounters"),heap:(await cdp.send("Runtime.getHeapUsage")).usedSize,workers:page.workers().length};
    };
    result.resources=[await sample()];
    for(let i=0;i<6;i++){
      await page.getByLabel(/^Actions for /).first().click();
      await page.getByRole("menuitem",{name:"Export Chat"}).click();
      await page.getByLabel("File format").waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({state:"hidden"});
      if(i%3===2) result.resources.push(await sample());
    }
  }
  if(n>=50){
    const cdp=await page.context().newCDPSession(page);
    await cdp.send("HeapProfiler.collectGarbage");
    result.heap=(await cdp.send("Runtime.getHeapUsage")).usedSize;
    Object.assign(result,await page.evaluate(async()=>{
      const list=document.querySelector(".chat-conversation");
      const next=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())));
      const scroll=[],typing=[],parts=[];
      let t=await next();
      for(let i=0;i<15;i++){
        list.scrollTop=list.scrollHeight*i/14;
        const time=await next();scroll.push(time-t);t=time;
      }
      const input=document.querySelector("#chat-message");
      const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set;
      const code=document.querySelector(".chat-code-block");
      for(let i=0;i<5;i++){
        t=performance.now();
        set.call(input,input.value+"a");
        input.dispatchEvent(new Event("input",{bubbles:true}));
        await next();typing.push((await next())-t);
      }
      const stable=code===document.querySelector(".chat-code-block");
      document.querySelector(".chat-composer__send").click();
      for(let i=0;i<120&&!window.pushPart;i++) await next();
      if(!window.pushPart) throw Error("Stream did not start");
      for(let i=0;i<6;i++){
        t=performance.now();window.pushPart();
        for(let j=0;j<120&&!document.querySelector(".chat-message:last-of-type")?.textContent.includes("fixture ".repeat(i+1).trim());j++)await next();
        if(!document.querySelector(".chat-message:last-of-type")?.textContent.includes("fixture ".repeat(i+1).trim()))throw Error("Delta missing");
        parts.push((await next())-t);
      }
      const streamStable = code === document.querySelector(".chat-code-block");
      window.finishParts();
      const median=a=>Math.round(a.sort((a,b)=>a-b)[Math.floor(a.length/2)]);
      return {scroll:median(scroll),typing:median(typing),parts:median(parts),stable,streamStable};
    }));
    if (process.env.CHECK_SPLITS) {
      assert.equal(result.streamStable, true, "Stream replaced a completed code block");
      assert.equal(result.stable, true, "Typing replaced a completed code block");
    }
    await page.getByText("fixture done",{exact:true}).first().waitFor();
  }
  log(result);
  await page.close();
}
try {
  for(const path of ["login","chat","admin"]) await run(path,0,path!=="admin");
  for(const n of [2,50,100,250,500]) await run("chat",n);
} finally {await browser.close();await server.close();}
