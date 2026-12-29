// Test-only preload. Mount read-only on the internal rehearsal network.
import { registerHooks } from 'node:module'
import { channel } from 'node:diagnostics_channel'
const e = process.env
if (e.NODE_ENV !== 'production' || e.GEMINI_API_KEY !== 'fixture-only' ||
    e.CLIENT_URL !== 'https://edge.test:8443' ||
    !/^mongodb:\/\/fixture:27017\/nx943(?:[1-4]|restore)\?replicaSet=rs0$/.test(e.MONGODB_URI) ||
    e.NX943_ISOLATED !== 'true') throw Error('Fixture configuration refused')
registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== '@google/genai') return next(specifier, context)
    return {shortCircuit:true, url:'data:text/javascript,' + encodeURIComponent(`
      export class GoogleGenAI {
        models = {
          async generateContent() { return { text: "Fixture answer" } },
          async *generateContentStream(options) {
            if (JSON.stringify(options).includes("CANCEL944"))
              options.config.abortSignal.addEventListener("abort",()=>console.log("CANCEL944_OK"),{once:true})
            yield { text: "Fixture " }
            await new Promise(r => setTimeout(r, JSON.stringify(options).includes("DRAIN943") ? 6000 : 650))
            yield { text: "answer" }
          }
        }
      }`)}
  }
})
// Observe only synthetic routing metadata. Never log request bodies or tokens.
channel('http.server.request.start').subscribe(({request:r}) => {
  if (r.headers['x-probe'] === '943') console.log('PROXY943', JSON.stringify({
    proto:r.headers['x-forwarded-proto'], host:r.headers['x-forwarded-host'],
    xff:!!r.headers['x-forwarded-for'], forwarded:!!r.headers.forwarded
  }))
})
channel('http.server.response.finish').subscribe(({request:r}) => {
  if (r.headers['x-probe'] === '944' && r.secure) console.log('EXPRESS944', JSON.stringify({
    ip:r.ip, protocol:r.protocol, hostname:r.hostname, forwarded:!!r.headers.forwarded
  }))
})
