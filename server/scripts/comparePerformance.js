// Isolated replay only. No checkout, application files or database are modified.
import { registerHooks } from "node:module";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { cpus } from "node:os";
import assert from "node:assert/strict";

const [,file,stage="matched",level,variant] = process.argv;
if (level) {
  // Reconstruct the historical read paths in this fixture process only.
  registerHooks({load(url,context,next) {
    const result=next(url,context);
    if (!/\/(auth\.service|adminAnalytics|admin\.routes)\.js$/.test(url)) return result;
    let source=String(result.source).replaceAll("\r\n","\n");
    if (url.endsWith("/auth.service.js") && ["baseline","hydrate","plain"].includes(variant)) {
      source=source.replace(/const lookup = UserModel.findById\(payload.sub,[\s\S]*?updatedAt"\);/,
        'const lookup = UserModel.findById(payload.sub);');
      if (variant!=="plain") source=source.replace(/const user = await \(lookup.lean[\s\S]*?applyDefaults\?\.\(user\);/,
        "const user = await lookup;");
    }
    if (url.endsWith("/adminAnalytics.js") && ["baseline","split"].includes(variant)) {
      source=source.replace("[counts, [accounts]", "[counts, statuses")
        .replace('entities.filter(key => key !== "users")','entities')
        .replace('        count(model),','        key === "users" ? null : count(model),')
        .replace(/run\(models.users, \[\{ \$project:[\s\S]*?statuses: /,"run(models.users, ")
        .replace("    } }],\n      { createdAt: 1, isActive", "      { createdAt: 1, isActive")
        .replace(/  const \{ daily, statuses \} = accounts[\s\S]*?counts.push.*\n/,"");
    }
    if (url.endsWith("/admin.routes.js") && ["baseline","direct"].includes(variant)) {
      source=source.replace(/await report\(\(\) => ((?:usageReport|analytics)\([^)]*\))\)/g, "await $1")
        .replace('await report(() => Promise.all','await Promise.all').replace('    ])));','    ]));');
    }
    return {...result,source};
  }});
  process.argv[2]=level;
  await import("./performance.js");
} else {
  assert.ok(["profile","compare","matched"].includes(stage));
  const profile=stage==="profile";
  const variants=profile ? ["baseline","phase72","hydrate","plain","split","direct"] : ["baseline","phase72"];
  const runs=[];
  for (let round=0; round<variants.length*(profile?1:2); round++) {
    for (const n of profile?[25]:[1,5,10,25]) {
      for (const name of [...variants.slice(round%variants.length),...variants.slice(0,round%variants.length)]) {
        const child=spawnSync(process.execPath,["--expose-gc",file,stage,String(n),name],{
          windowsHide:true,encoding:"utf8",env:{...process.env,BENCH_PROFILE:profile?"1":"0",
            BENCH_LOOKUP:stage==="compare"?"legacy":"matched"}});
        if (child.status!==0) throw Error(child.stderr || "Fixture failed");
        const {routes,micro,...sample}=JSON.parse(child.stdout.trim().split(/\r?\n/).at(-1));
        assert.equal(sample.queries,["baseline","split"].includes(name)?343:336);
        assert.equal(sample.aggregations,["baseline","split"].includes(name)?119:112);
        assert.equal(sample.total,84);
        assert.equal(sample.concurrency,n);
        assert.equal(sample.legacy,stage==="compare");
        assert.equal(sample.hydrated,["baseline","hydrate"].includes(name)?84:0);
        runs.push({round,name,...sample});
      }
    }
    console.log(stage,round+1);
  }
  const output=process.env.BENCH_OUTPUT || `comparison-${randomUUID()}.json`;
  writeFileSync(output,JSON.stringify({node:process.version,cpu:cpus()[0].model,stage,runs},null,2)+"\n",{flag:"wx"});
  console.log(output);
}
