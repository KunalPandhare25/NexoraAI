import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { createServer } from "vite";
import { interfaceScales } from "../src/services/appearance.js";

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)("playwright"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}

test("authentication layouts, motion preferences and pending request feedback", {
  skip: !chromium && "Requires Playwright", timeout: 120000,
}, async t => {
  const server = await createServer({
    server: { host: "127.0.0.1", port: 5198 },
    define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") },
    logLevel: "error",
  });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const user = { fullName: "Alex Morgan", email: "alex@example.org", id: "test" };
  let pending;
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname.split("/").pop();
    if (path === "refresh") return route.fulfill({ status: 401, json: {} });
    if (pending?.action === path) {
      pending.calls++;
      if (!await pending.promise) return route.fulfill({ status: 400, json: { message: "Test failure" } });
    }
    return route.fulfill({ json: { data: { user, conversations: [], projects: [], pagination: {} } } });
  });

  async function submit(button, action, success) {
    pending = { ...Promise.withResolvers(), action, calls: 0 };
    const spinner = button.locator(".loading-spinner");
    await button.waitFor();
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect.getTiming().iterations === 1).map(a => a.finished)));
    const initial = await button.boundingBox();
    await button.click();
    try {
      await spinner.waitFor();
      assert.ok(await button.isDisabled());
      assert.deepEqual(await button.boundingBox(), initial);
      const box = await spinner.boundingBox();
      assert.ok(Math.abs(box.width - box.height) < 1 && box.width <= 24);
      assert.equal(await spinner.evaluate(el => getComputedStyle(el).animationName), "spinner-turn");
      await button.evaluate(el => el.click());
    } finally {
      pending.resolve(success);
    }
    await spinner.waitFor({ state: "detached" });
    assert.equal(pending.calls, 1);
    pending = null;
    if (!success) {
      await page.getByText("Test failure").waitFor();
      assert.ok(await button.isEnabled());
    }
  }

  for (const route of ["login", "register"]) {
    for (const theme of ["light", "dark"]) {
      for (const scale of interfaceScales) {
        if (page.url() !== "about:blank") await page.evaluate(({ theme, scale }) => {
          localStorage.setItem("nexora-theme", theme);
          localStorage.setItem("nexora-scale", String(scale));
        }, { theme, scale });
        else await page.addInitScript(() => {
          if (!localStorage.getItem("nexora-scale")) localStorage.setItem("nexora-scale", "90");
        });
        const reduced = scale === 150;
        await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
        await page.goto(server.resolvedUrls.local[0] + route);
        await page.locator(".auth-submit").waitFor();
        await page.evaluate(() => document.fonts.ready);
        for (const width of [1366, 850, 390, 320]) {
          await page.setViewportSize({ width, height: width === 320 ? 568 : 850 });
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const layout = await page.evaluate(() => {
            const root = document.documentElement;
            const story = document.querySelector(".auth-story");
            const rect = document.querySelector(".auth-page").getBoundingClientRect();
            return {
              scale: root.style.getPropertyValue("--interface-scale"), theme: root.dataset.theme,
              fits: root.scrollWidth <= innerWidth && rect.width === innerWidth && rect.height >= innerHeight || [root.scrollWidth, innerWidth, rect.width, rect.height, innerHeight],
              preview: Boolean(document.querySelector(".auth-story__preview").offsetWidth),
              orbit: getComputedStyle(story, "::before").animationName,
              fields: [...document.querySelectorAll("input, .auth-submit")].every(el => {
                const box = el.getBoundingClientRect();
                return box.left >= 0 && box.right <= innerWidth && box.bottom <= root.scrollHeight + 1;
              }),
            };
          });
          assert.deepEqual(layout, { scale: scale + "%", theme, fits: true, preview: width > 820,
            orbit: reduced ? "none" : "auth-orbit", fields: true }, route + " " + theme + " " + scale + " " + width);
          if (process.env.AUTH_SHOTS && scale === 100 && [1366, 390].includes(width)) {
            const name = route + (width === 390 ? "-mobile-" : "-") + theme;
            await page.screenshot({ path: "../docs/auth-restoration/" + name + ".png",
              fullPage: true, animations: "disabled" });
          }
        }
      }
    }
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 1366, height: 1000 });
    await page.evaluate(() => localStorage.setItem("nexora-scale", "100"));
    await page.reload();
    await page.locator('[name=email]').fill(user.email);
    await page.locator('[name=password]').fill("Example-only-42");
    await page.getByLabel("Show password", { exact: true }).first().click();
    assert.equal(await page.locator('[name=password]').getAttribute("type"), "text");
    await page.getByLabel("Hide password", { exact: true }).first().click();
    if (route === "register") {
      await page.locator('[name=fullName]').fill(user.fullName);
      await page.locator('[name=confirmPassword]').fill("Example-only-42");
      await page.locator(".password-strength").waitFor();
    }
    const button = page.locator(".auth-submit");
    await submit(button, route, false);
    await submit(button, route, true);
    await page.waitForURL("**/chat");
    await page.locator(".profile-trigger").click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await submit(page.locator(".auth-signout"), "logout", true);
    await page.locator(".profile-trigger").waitFor({ state: "detached" });
  }
});
