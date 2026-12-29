import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { interfaceScales } from "../src/services/appearance.js";

export async function checkDownload(page, name) {
  const [file] = await Promise.all([page.waitForEvent("download"),
    page.getByRole("button", { name: "Export CSV", exact: true }).click()]);
  assert.equal(file.suggestedFilename(), "nexora-" + name + ".csv");
  assert.match(await readFile(await file.path(), "utf8"), /,.*\r\n.*Zoë/);
}

export async function reviewAdmin(page, module) {
  const original = page.viewportSize();
  const active = page.locator('nav[aria-label="Administration"] a[aria-current="page"]');
  assert.equal(await active.count(), 1);
  const initial = await page.locator("html").getAttribute("data-theme");
  const savedScale = await page.evaluate(() => document.documentElement.style.getPropertyValue("--interface-scale"));
  const problems = [];
  for (const theme of [initial, initial === "light" ? "dark" : "light"]) {
    if (theme !== initial) await page.getByLabel("Switch to " + theme + " theme").click();
    await page.locator('html[data-theme="' + theme + '"]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1920,1440,1024,768,390,320]) {
      await page.setViewportSize({ width, height: 900 });
      for (const scale of interfaceScales) {
        const overflow = await page.evaluate(async value => {
          document.documentElement.style.setProperty("--interface-scale", value + "%");
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return [...document.querySelectorAll("html,.admin-shell,.admin-shell aside,main,.admin-heading,.admin-cards>div,.ud-filters,.analytics-grid figure, .admin-heading button")]
            .filter(el => el.scrollWidth > el.clientWidth + 2)
            .map(el => el.className || el.tagName);
        }, scale);
        if (overflow.length) problems.push([theme,width,scale,...overflow]);
      }
      await page.evaluate(() => document.documentElement.style.setProperty("--interface-scale","100%"));
      if (process.env.FINAL_ADMIN_SHOTS && [1440,768,390].includes(width)) {
        const height = width === 1440 ? await page.locator(".admin-body").evaluate(el => el.offsetHeight + 145) : width === 768 ? 1024 : 844;
        await page.setViewportSize({width, height});
        await page.waitForFunction(() => [...document.querySelectorAll(".analytics-plot svg.recharts-surface")]
          .every(el => Math.abs(el.closest(".analytics-plot").clientWidth - el.getBoundingClientRect().width) < 3));
        await page.evaluate(() => {
          document.querySelector(".admin-shell main").scrollTo(0,0);
          // The profile name is collapsed on small screens. Label the capture only.
          if (innerWidth < 1000) document.querySelector(".admin-shell header strong").textContent = "Synthetic data";
        });
        await page.screenshot({ path: "../docs/admin/final/" + module + "-" + theme + "-" + width + ".png", animations:"disabled" });
        await page.evaluate(() => { document.querySelector(".admin-shell header strong").textContent = "Administration"; });
      }
    }
  }
  await page.evaluate(value => document.documentElement.style.setProperty("--interface-scale", value), savedScale);
  await page.setViewportSize(original);
  await page.getByLabel("Switch to " + initial + " theme").click();
  assert.deepEqual(problems, [], module + " overflow " + JSON.stringify(problems));
}
