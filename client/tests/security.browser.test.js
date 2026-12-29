import { reviewAdmin, checkDownload } from "./adminChecks.js";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { createServer } from "vite";
import { interfaceScales } from "../src/services/appearance.js";

let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); }
catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("synthetic security reports, keyboard details, export and responsive themes", {
  skip: !chromium && "Requires Playwright", timeout: 90000,
}, async t => {
  const server = await createServer({ server: { host: "127.0.0.1", port: 5216 }, logLevel: "error",
    define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") } });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1460, height: 1900 } });
  page.setDefaultTimeout(15000);
  await page.clock.install({ time: new Date("2026-12-22T12:00:00Z") });
  const user = { id: "fixture", role: "admin", fullName: "Synthetic Data", email: "mock@example.org" };
  const timeline = [36,52,41,68,54,84,65].map((events,i) => ({
    time: new Date(Date.UTC(2026,11,15+i,12)), events, login: [23,31,24,44,33,54,41][i],
    failed: [2,4,3,5,3,9,4][i], actions: [1,2,0,4,2,1,3][i]
  }));
  const overview = { timeline, totals: { events:400, login:250, failed:30, actions:13, limited:18,
    unauthorized:14, sessions:61, high:9 }, prior: { events:372, login:222, failed:27, actions:10,
    limited:19, unauthorized:16, sessions:58, high:8 }, diagnostics:{ failures:0 },
    categories:{ authentication:284, session:61, account:9, access:14, validation:10, traffic:18, alert:4 },
    severity:{ Info:314, Warning:77, High:8, Critical:1 } };
  const payload = "<img src=x onerror=alert(1)>";
  const event = { id:"synthetic", type:"login", category:"authentication", account:"Fixture", outcome:"success",
    severity:"Info", timestamp:timeline[0].time, description:payload, metadata:"hidden" };
  let failExport = false;
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const send = data => route.fulfill({ json: { data } });
    if (url.pathname.endsWith("/admin/me")) return send({ role:"admin" });
    if (url.pathname.endsWith("/security/overview")) return send(overview);
    if (url.pathname.endsWith("/security/events")) return send({ rows:[event], filters:{severity:["Info"]}, page:1 });
    if (url.pathname.endsWith("/audit-logs")) return send({ rows:[{...event,action:"suspend",reason:payload}],page:1 });
    if (failExport && url.pathname.endsWith(".csv")) return route.fulfill({ status:503, json:{message:"PRIVATE"} });
    if (url.pathname.endsWith(".csv")) {
      const module = url.pathname.split("/").at(-2);
      const name = "nexora-" + module + "-2026-12-15_2026-12-22.csv";
      return route.fulfill({body: "id,type\r\n1,Zo\u00eb",contentType:"text/csv",
        headers: { "content-disposition": "attachment; filename=" + (module === "security" ? name : '"' + name + '"') }});
    }
    return send({ user, projects:[], conversations:[], pagination:{} });
  });
  const button = name => page.getByRole("button", { name, exact:true });
  await page.goto(server.resolvedUrls.local[0]+"admin/audit-logs");
  await page.locator(".analytics-plot svg").nth(4).waitFor();
  await reviewAdmin(page, "audit-logs");
  for (const label of Object.keys(overview.categories))
    await page.locator(".analytics-plot").getByText(label,{exact:true}).waitFor();
  for (const theme of ["light","dark"]) {
    if (await page.locator("html").getAttribute("data-theme") !== theme) await button("Switch to "+theme+" theme").click();
    await page.locator('html[data-theme="'+theme+'"]').waitFor();
    await page.evaluate(()=>document.fonts.ready);
    if (process.env.SECURITY_SHOTS) {
      await page.setViewportSize({width:1460,height:await page.locator(".admin-body").evaluate(el=>el.offsetHeight+145)});
      await page.screenshot({path:"../docs/admin/security-synthetic-"+theme+".png",animations:"disabled"});
    }
  }
  for (const width of [390,768,1280]) {
    await page.setViewportSize({width,height:840});
    for (const scale of interfaceScales) {
      await page.evaluate(value=>document.documentElement.style.setProperty("--interface-scale",value+"%"),scale);
      await page.waitForFunction(()=>[...document.querySelectorAll(".analytics-plot svg")].every(svg=>
        svg.getBoundingClientRect().width <= svg.closest(".analytics-plot").clientWidth+1));
      assert.ok(await page.locator("main").evaluate(el=>el.scrollWidth<=el.clientWidth),width+" "+scale);
    }
  }
  await page.setViewportSize({width:390,height:840});
  await button("Security Events").click();
  await button("Details").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText(payload).waitFor();
  assert.equal(await dialog.locator("img").count(),0);
  assert.doesNotMatch(await dialog.innerText(),/hidden/);
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
  await checkDownload(page, "security-2026-12-15_2026-12-22");
  await button("Administrative Actions").click();
  await page.getByText(payload).waitFor();
  await checkDownload(page, "audit-logs-2026-12-15_2026-12-22");
  failExport = true;
  await button("Export CSV").click();
  await page.getByText(/CSV export failed/).waitFor();
  assert.equal(await page.getByText("PRIVATE").count(),0);
});
