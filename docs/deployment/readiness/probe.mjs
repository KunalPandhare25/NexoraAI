// Passed on stdin with the generated PDF helper by run.mjs.
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
const origin = 'https://edge.test:8443'
const base = origin + '/api/'
const check = (ok, label) => { if (!ok) throw Error(label) }
const login = {email:'test943@example.com', password:process.env.FIXTURE_PASSWORD}
let session, cookie
async function request(path, data, extra={}, expected) {
  const form = data instanceof FormData
  const headers = {origin, ...(session && {authorization:'Bearer '+session.accessToken,
    'x-csrf-token':session.csrfToken}), ...(cookie && path.startsWith('auth/') && {cookie}),
    ...(!form && data && {'content-type':'application/json'}), ...extra}
  const r = await fetch(base+path, {method:data?'POST':'GET', headers,
    body:form?data:JSON.stringify(data), redirect:'error', signal:AbortSignal.timeout(25000)})
  check(expected ? r.status===expected : r.ok, path.split('/')[0]+' status '+r.status)
  return r
}
async function json(path,data) {return (await (await request(path,data)).json()).data}
async function authenticate(path,data) {
  const r = await request(path,data)
  const lines = r.headers.getSetCookie()
  check(lines.length===2 && ['nexora_refresh','nexora_csrf'].every(n=>lines.some(l=>l.startsWith(n+'='))) &&
    lines.every(l=>['Secure','HttpOnly','SameSite=None','Path=/api/auth'].every(a=>l.split('; ').includes(a)) &&
    !/domain=/i.test(l)), 'cookie flags')
  const next = lines.map(l=>l.split(';')[0]).join('; ')
  check(next!==cookie,'rotation')
  cookie=next
  session=(await r.json()).data
  check(session.accessToken && session.csrfToken,'session')
}
async function stream(conversationId, content='Question', drain=false) {
  const r=await request('ai/chat/stream',{conversationId,requestId:randomUUID(),content})
  check(r.headers.get('content-type')?.includes('text/event-stream'),'SSE type')
  let text='', live=false
  for await(const chunk of r.body) {
    text+=Buffer.from(chunk).toString()
    if(!live && text.includes('event: text-delta') && !text.includes('event: generation-completed')){
      live=true
      if(drain) console.log('DRAIN943')
    }
  }
  check(live && text.includes('Fixture') && text.includes('event: generation-completed'),'SSE completion')
}
const mode=process.argv[2]
if(mode==='limit'){
  const r=await request('health',undefined,{},429)
  console.log('SECOND_CLIENT',r.status)
} else if(mode==='rollback'){
  await authenticate('auth/login',login)
  const data=await json('projects')
  check(JSON.stringify(data).includes('Project943'),'restored project')
  console.log('ROLLBACK_LOGIN_PROJECT_OK')
} else {
  const h=await request('health',undefined,{'x-probe':'943','x-forwarded-host':'wrong.test',
    'x-forwarded-for':'192.0.2.8',forwarded:'for=192.0.2.8'})
  check((await h.json()).environment==='production' && h.headers.get('access-control-allow-origin')===origin &&
    h.headers.get('access-control-allow-credentials')==='true' && h.headers.has('strict-transport-security') &&
    h.headers.get('cache-control').includes('no-store'),'production headers')
  check((await fetch(origin+'/.env')).status===404,'dotfile')
  const bad=await request('auth/register',{...login,fullName:'Test User'},{origin:'https://wrong.test'},403)
  check(!bad.headers.has('access-control-allow-origin'),'CORS')
  await request('auth/register',{...login,fullName:'Test User'})
  await authenticate('auth/login',login)
  const old=cookie
  await request('auth/refresh',{}, {'x-csrf-token':''},403)
  await request('auth/refresh',{}, {'x-csrf-token':'invalid'},403)
  await request('auth/refresh',{}, {origin:'https://wrong.test'},403)
  await authenticate('auth/refresh',{})
  check(cookie.split(';')[0]!==old.split(';')[0],'first cookie rotation')
  const project=(await json('projects',{name:'Project943'})).project
  const chats=[]
  for(let j=0;j<2;j++) chats.push((await json('conversations',{title:'Test '+j})).conversation.id)
  console.log('AUTH_TLS_OK')
  const times={pdf:[],sse:[],read:[]}, errors=[]
  const start=performance.now()
  async function time(k,fn){
    const at=performance.now()
    try{await fn();times[k].push(performance.now()-at)}
    catch(e){errors.push([k,e.message.slice(0,70)])}
  }
  for(let w=0;w<8;w++){
    const jobs=[]
    for(let j=0;j<2;j++){
      jobs.push(time('pdf',async()=>{
        const form=new FormData()
        form.set('file',new Blob([pdf('Document '+w+' '+j)],{type:'application/pdf'}),'notes'+w+j+'.pdf')
        const file=(await json('projects/'+project.id+'/files',form)).file
        check(file.status==='ready','PDF indexing')
      }),time('sse',()=>stream(chats[j])),time('read',()=>json('projects')))
    }
    await Promise.all(jobs)
    if(w<7) await wait(Math.max(0,start+(w+1)*4000-performance.now()))
  }
  const seconds=(performance.now()-start)/1000
  const all=Object.values(times).flat()
  const p95=a=>Math.round(a.sort((a,b)=>a-b)[Math.ceil(.95*a.length)-1])
  console.log('LOAD',JSON.stringify({seconds:+seconds.toFixed(2),ok:all.length,rps:+(all.length/seconds).toFixed(3),
    p95:p95(all),pdf:p95(times.pdf),sse:p95(times.sse),read:p95(times.read),errors}))
  if(mode==='limitSetup'){
    let i=0
    for(;i<101;i++){
      const r=await fetch(base+'health',{headers:{'x-forwarded-for':'192.0.2.'+(i+1)}})
      await r.text()
      if(r.status===429)break
      check(r.ok,'limit setup')
    }
    check(i<101,'missing rate limit')
    console.log('LIMIT_AFTER',i)
  }else await stream(chats[0],'DRAIN943',true)
}
