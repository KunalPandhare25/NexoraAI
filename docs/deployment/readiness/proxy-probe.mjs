// Executed on stdin by run.mjs --proxy. Only synthetic traffic on the internal bridges.
import { request } from 'node:https'
import assert from 'node:assert/strict'
const [role, family] = process.argv.slice(2)
const origin = 'https://edge.test:8443'
let count = 0

async function check(path, expected, headers = {}, data = {}) {
  count++
  const status = await new Promise((resolve, reject) => {
    const req = request(origin + '/api/' + path, {
      servername: 'edge.test', family: Number(family), method: path.startsWith('auth/') ? 'POST' : 'GET',
      signal: AbortSignal.timeout(5000),
      headers: {
        origin, 'content-type':'application/json',
        'x-forwarded-host':'wrong.test', 'x-forwarded-proto':'http,https',
        'x-forwarded-for':'192.0.2.' + count + ', 172.29.44.2',
        forwarded:'for=192.0.2.1;proto=http;host=wrong.test',
        ...(count === 1 && {'x-probe':'944'}), ...headers
      }
    }, res => {
      assert.equal(res.socket.remoteFamily, 'IPv' + family)
      res.resume()
      res.on('end', () => resolve(res.statusCode))
    })
    req.on('error', reject)
    req.end(path.startsWith('auth/') ? JSON.stringify(data) : undefined)
  })
  assert.equal(status, expected, role+' IPv'+family+' attempt '+count+' got '+status)
}

await check('health', 200)
if (role === 'A') {
  // Malformed credentials exercise both limiters without creating accounts.
  for (let i=0; i<10; i++) await check(i%2 ? 'auth/login' : 'auth/register',400)
  await check('auth/login',429)
  await check('auth/register',429)
  while (count < 100) await check('health',200)
  await check('health',429)
  console.log('IPv'+family,'A login/register 429, API request 101 returned 429')
} else {
  const login = {email:'client-b-'+family+'@example.com',password:process.env.FIXTURE_PASSWORD}
  await check('auth/register',201,{}, {...login,fullName:'Fixture Client'})
  await check('auth/login',200,{},login)
  await check('health',403,{host:'wrong.test'})
  const controller = new AbortController()
  const r = await fetch(origin+'/api/ai/guest/chat/stream', {
    method:'POST', signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]),
    headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({messages:[{role:'user',content:'CANCEL944'}]})
  })
  assert.equal(r.status,200)
  const reader=r.body.pipeThrough(new TextDecoderStream()).getReader()
  let text=''
  while(!text.includes('event: text-delta')){
    const chunk=await reader.read()
    assert.equal(chunk.done,false)
    text+=chunk.value
  }
  assert.ok(!text.includes('generation-completed'))
  controller.abort()
  console.log('IPv'+family,'B health 200, registration 201, login 200, wrong Host 403, cancellation sent')
}
