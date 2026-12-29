// Local Docker Desktop only. Run from the repository root with Node 24+, OpenSSL and cached images.
import { spawnSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as pause } from 'node:timers/promises'
const dir=fileURLToPath(new URL('.',import.meta.url))
const local=mkdtempSync(join(tmpdir(),'nx943-'))
const net='nx943-'+randomBytes(6).toString('hex')
const env={...process.env,DOCKER_CONTEXT:'desktop-linux',FIXTURE_PASSWORD:randomBytes(20).toString('hex')+'Aa9!',JWT_ACCESS_SECRET:randomBytes(48).toString('hex')}
const opts={windowsHide:true,encoding:'utf8',env,timeout:90000}
const check=(ok,label)=>{if(!ok)throw Error(label)}
function execute(cmd,args,options={}){
  const r=spawnSync(cmd,args,{...opts,...options})
  if(r.status!==0) throw Error(cmd+' '+args[0]+' failed '+(r.stderr||'').replaceAll(env.JWT_ACCESS_SECRET,'[redacted]').replaceAll(env.FIXTURE_PASSWORD,'[redacted]').slice(-500))
  return r.stdout.trim()
}
const d=(...args)=>execute('docker',args)
const ssl=s=>execute('openssl',s.split(' '),{cwd:local})
const id=n=>net+'-'+n
const containers=new Set()
const mount=(path,target)=>['-v',path+':'+target+':ro']
const hard=['--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--tmpfs','/tmp:rw,noexec,nosuid,nodev,mode=1777']
function start(n,...args){
  const c=d('run','--pull','never','--network',net,'--network-alias',n,'--name',id(n),'-d',...args)
  containers.add(n)
  return c
}
function remove(n){if(containers.has(n)){d('rm','-f','-v',id(n));containers.delete(n)}}
const exec=(n,...args)=>d('exec',id(n),...args)
const mongo=js=>exec('fixture','mongosh','--quiet','--eval',js)
const proxy=process.argv.includes('--proxy')
const edge=proxy ? net+'-edge' : net
const baseline=proxy?'nx944-debian:proxy':'nx921verify-backend:latest'
const alpine=proxy?'nx944-alpine:proxy':'nx941eval-325:musl'
const front=proxy?'nx944-frontend:proxy':'nx921verify-frontend:latest'
const runner='nx941eval-builder:musl', fixture='mongo:8.0.17'
const source=readFileSync('server/tests/knowledge.test.js','utf8').match(/function pdf\(content\)[\s\S]*?\r?\n}/)[0]+'\n'+readFileSync(join(dir,'probe.mjs'),'utf8')
const client=['run','--rm','--pull','never','--network',edge,...hard,'--user','65532:65532',...mount(join(local,'ca.pem'),'/opt/ca.pem'),'-e','NODE_EXTRA_CA_CERTS=/opt/ca.pem','-e','FIXTURE_PASSWORD','-i',runner,'node','--input-type=module','-']
async function ready(fn,label){
  for(let i=0;i<35;i++){if(fn())return;await pause(750)}
  throw Error(label)
}
function backend(image,db){
  start('backend',...hard,'--cpus','2','--memory','768m','--memory-swap','768m','--init',
    ...(proxy?['-e','TRUSTED_PROXY_IPV4=172.29.44.2']:[]),
    ...mount(join(dir,'provider.mjs'),'/opt/provider.mjs'),
    '-e','NODE_OPTIONS=--import=/opt/provider.mjs','-e','NX943_ISOLATED=true','-e','NODE_ENV=production',
    '-e','PORT=5000','-e','CLIENT_URL=https://edge.test:8443','-e','JWT_ACCESS_SECRET',
    '-e','JWT_ACCESS_EXPIRES_IN=15m','-e','REFRESH_TOKEN_EXPIRES_IN=7d',
    '-e','GEMINI_API_KEY=fixture-only','-e','MONGODB_URI=mongodb://fixture:27017/'+db+'?replicaSet=rs0',image)
}
const up=async()=>{
  await ready(()=>exec('backend','node','-e',"fetch('http://127.0.0.1:5000/health',{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(3000)}).then(r=>console.log(r.status)).catch(()=>{})")==='200','health')
  if(proxy){
    start('frontend',...hard,'--ip','172.29.44.2',
      ...mount(join(dir,'../../../client/production-listen.conf'),'/etc/nginx/nexora-listen.conf'),
      ...mount(join(local,'leaf.pem'),'/etc/nginx/tls/fullchain.pem'),
      ...mount(join(local,'leaf.key'),'/etc/nginx/tls/privkey.pem'),front)
    d('network','connect','--alias','edge.test',edge,id('frontend'))
  }else{
    start('frontend',...hard,front)
    start('edge.test',...hard,...mount(join(dir,'edge.conf'),'/etc/nginx/nginx.conf'),
      ...mount(join(local,'leaf.pem'),'/tmp/leaf.pem'),...mount(join(local,'leaf.key'),'/tmp/leaf.key'),front)
  }
  await pause(900)
}
function stop(){
  const at=Date.now()
  d('stop','--timeout','150',id('backend'))
  const state=d('inspect','--format','{{.State.ExitCode}} {{.State.OOMKilled}} {{.RestartCount}}',id('backend'))
  const logs=d('logs',id('backend'))
  check(!logs.includes(env.JWT_ACCESS_SECRET)&&!logs.includes(env.FIXTURE_PASSWORD)&&!logs.includes('Bearer '),'secret log')
  console.log('STOP',state,Date.now()-at,'ms',logs.split('\n').find(l=>l.includes('PROXY943'))||'')
  check(state==='0 false 0' && logs.includes('SIGTERM received'),'shutdown')
}
function clear(){for(const n of ['edge.test','frontend','backend']) remove(n)}
const statsCode="const fs=require('fs'),read=f=>fs.readFileSync('/sys/fs/cgroup/'+f,'utf8');setInterval(()=>console.log([Date.now(),+read('cpu.stat').match(/usage_usec (\\d+)/)[1],+read('memory.current'),+read('memory.peak'),+read('memory.events').match(/oom_kill (\\d+)/)[1]].join(',')),500)"
async function run(mode){
  let samples='', trace='', errors='', stopped=false
  const stats=spawn('docker',['exec',id('backend'),'node','-e',statsCode],opts)
  stats.stdout.on('data',b=>samples+=b)
  const proc=spawn('docker',[...client,mode],{...opts,timeout:140000})
  proc.stderr.on('data',b=>errors+=b)
  proc.stdout.on('data',b=>{
    trace+=b
    if(!stopped&&trace.includes('DRAIN943')){stopped=true;stop()}
  })
  proc.stdin.end(source)
  const code=await new Promise(resolve=>proc.on('close',resolve))
  console.log(trace.trim())
  if(code!==0)throw Error(errors.replaceAll(env.FIXTURE_PASSWORD,'[redacted]').slice(-640))
  if(proxy){
    const load=JSON.parse(trace.match(/^LOAD (.+)$/m)[1])
    check(load.ok===48 && load.errors.length===0,'production workload')
  }
  if(mode==='limitSetup'){
    console.log(execute('docker',[...client,'limit'],{input:source}))
    stop()
  } else check(stopped,'missing drain')
  const rows=samples.trim().split('\n').map(l=>l.split(',').map(Number)).filter(r=>r.length===5)
  check(rows.length>20,'cgroup samples')
  const cpu=rows.slice(1).map((r,i)=>(r[1]-rows[i][1])/(r[0]-rows[i][0])/10)
  const avg=a=>a.reduce((x,y)=>x+y)/a.length
  console.log('STATS',JSON.stringify({n:rows.length,cpu:+avg(cpu).toFixed(2),maxCpu:+Math.max(...cpu).toFixed(2),
    meanMiB:+(avg(rows.map(r=>r[2]))/1048576).toFixed(2),peakMiB:+(Math.max(...rows.map(r=>r[3]))/1048576).toFixed(2),
    oomKills:rows.at(-1)[4]}))
}
async function proxyChecks(){
  const direct="require('http').get('http://backend:5000/api/health',{headers:{host:'edge.test:8443','x-forwarded-host':'edge.test:8443','x-forwarded-proto':'https','x-forwarded-for':'192.0.2.1'}},r=>{console.log('DIRECT',r.statusCode);if(r.statusCode!==403)process.exit(1)})"
  console.log(d('run','--rm','--pull','never','--network',net,...hard,runner,'node','-e',direct))
  const input=readFileSync(join(dir,'proxy-probe.mjs'),'utf8')
  for(const family of ['4','6']){
    for(const [role,n] of [['A',10],['B',11]]){
      const ip='172.29.45.'+n, v6='fd94:44:1:'+(n===10?'100':'200')+'::'+n
      const args=[...client,role,family]
      args.splice(args.indexOf('--network'),0,'--ip',ip,'--ip6',v6)
      console.log(execute('docker',args,{input}))
      const observed='EXPRESS944 '+JSON.stringify({ip:family==='4'?ip:v6,protocol:'https',hostname:'edge.test',forwarded:false})
      check(d('logs',id('backend')).includes(observed),'missing '+observed)
      console.log(observed)
    }
  }
  await ready(()=>d('logs',id('backend')).split('CANCEL944_OK').length>=3,'cancellation propagation')
}
let network=false, edgeCreated=false
try {
  check(d('context','inspect','desktop-linux','--format','{{.Endpoints.docker.Host}}')==='npipe:////./pipe/dockerDesktopLinuxEngine','Local Docker Desktop required')
  for(const [tag,prefix] of [[baseline,proxy?'d0d4011a3d6b':'4e56e0054b33'],[alpine,proxy?'a7d9311a8f79':'b1b091de0e6f'],[front,proxy?'ba9a1855574b':'2954bbafbebd'],[runner,'3c0d4feae02c'],[fixture,'9814652e33f0']]){
    const image=JSON.parse(d('image','inspect',tag))[0]
    check(image.Id.startsWith('sha256:'+prefix)&&image.Architecture==='amd64','unexpected '+tag)
    check(!image.Config.Env?.some(v=>/^(JWT_ACCESS_SECRET|MONGODB_URI|GEMINI_API_KEY|NODE_OPTIONS)=/.test(v)),'image environment')
    console.log(tag,image.Id)
  }
  ssl('req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=NX943-CA -keyout ca.key -out ca.pem -addext basicConstraints=critical,CA:TRUE')
  ssl('req -newkey rsa:2048 -nodes -subj /CN=edge.test -keyout leaf.key -out leaf.csr')
  writeFileSync(join(local,'ext'),'subjectAltName=DNS:edge.test\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n')
  ssl('x509 -req -in leaf.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 1 -extfile ext -out leaf.pem')
  console.log(ssl('verify -CAfile ca.pem -verify_hostname edge.test leaf.pem'))
  d('network','create','--internal',...(proxy?['--subnet','172.29.44.0/28','--ip-range','172.29.44.8/29']:[]),net); network=true
  if(proxy){
    d('network','create','--internal','--ipv6','--subnet','172.29.45.0/24','--subnet','fd94:44:1::/48',edge)
    edgeCreated=true
  }
  check(d('network','inspect','--format','{{.Internal}}',net)==='true','network')
  start('fixture','--tmpfs','/data/db','--tmpfs','/data/configdb','--tmpfs','/tmp',fixture,'mongod','--replSet','rs0','--bind_ip_all')
  await pause(3000)
  mongo("rs.initiate({_id:'rs0',members:[{_id:0,host:'fixture:27017'}]})")
  await ready(()=>mongo('db.hello().isWritablePrimary')==='true','replica')
  const rounds=proxy?[baseline,alpine]:[baseline,alpine,baseline,alpine]
  for(const [i,image] of rounds.entries()){
    console.log('ROUND',i+1,image)
    backend(image,'nx943'+(i+1))
    await up()
    if(!i){
      const tls="const https=require('https');https.get('https://edge.test:8443/',process.argv[1]?{servername:'wrong.test'}:{},()=>process.exit(2)).on('error',e=>{console.log(e.code);if(!['UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','ERR_TLS_CERT_ALTNAME_INVALID'].includes(e.code))process.exit(3)})"
      console.log(d('run','--rm','--pull','never','--network',edge,...hard,runner,'node','-e',tls))
      console.log(d('run','--rm','--pull','never','--network',edge,...hard,...mount(join(local,'ca.pem'),'/opt/ca.pem'),'-e','NODE_EXTRA_CA_CERTS=/opt/ca.pem',runner,'node','-e',tls,'wrong'))
    }
    if(proxy) await proxyChecks()
    await run(!proxy&&i===0?'limitSetup':'load')
    clear()
  }
  if(!proxy){
    const t=Date.now()
    exec('fixture','mongodump','--quiet','--db=nx9434','--archive=/tmp/recovery.gz','--gzip')
    exec('fixture','mongorestore','--quiet','--archive=/tmp/recovery.gz','--gzip','--nsFrom=nx9434.*','--nsTo=nx943restore.*','--stopOnError')
    const summary=name=>mongo("const b=db.getSiblingDB('"+name+"'); print(JSON.stringify(b.getCollectionNames().sort().map(n=>[n,b[n].countDocuments(),b[n].getIndexes().map(i=>i.name).sort()])))")
    const a=summary('nx9434')
    check(a===summary('nx943restore')&&JSON.parse(a).length>5,'restore counts/indexes')
    console.log('RESTORE',JSON.parse(a).length,'collections',Date.now()-t,'ms')
    backend(baseline,'nx943restore')
    await up()
    console.log(execute('docker',[...client,'rollback'],{input:source}))
    stop()
  }
} finally {
  for(const n of [...containers].reverse())remove(n)
  if(network)d('network','rm',net)
  if(edgeCreated)d('network','rm',edge)
  rmSync(local,{recursive:true,force:true})
}
