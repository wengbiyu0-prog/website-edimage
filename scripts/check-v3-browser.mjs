import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || "playwright");
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/api/health", (route) => route.fulfill({ json: { ai: { configured: true } } }));
    await page.route("**/api/access/validate", (route) => route.fulfill({ json: { ok: true, mode: "developer", grant: "test-grant" } }));
    let n = 0;
    let failOnce = true;
    await page.route("**/api/narrative", async (route) => {
      const body = route.request().postDataJSON();
      if (body.action === "advance" && failOnce) { failOnce = false; return route.fulfill({ status: 422, json: { error: "测试失败：进度保留" } }); }
      n++;
      const text = "母亲把手机推到桌子中央。屏幕上是昨晚的来电，我没有碰它。她等了一会儿，将椅子往后挪了挪。";
      await route.fulfill({ json: { version: "3.0.0", token: `token-${n}`, mode: "echo", scenes: Array(n).fill(text), path: n > 1 ? ["询问昨晚的来电"] : [], undoRemaining: 2, scene: { status: body.end ? "ending" : n === 2 ? "decision" : "reading", choices: n === 2 ? [{ id: "c1", label: "当着母亲的面播放留言" }, { id: "c2", label: "把手机推回去" }] : [], customAllowed: false }, final: body.action === "finalize" ? { title: "留言", body: text.repeat(5) } : null, totalStoryCompletions: body.action === "finalize" ? 30 : undefined } });
    });
    await page.goto(process.env.TEST_URL || "http://localhost:3097");
    await page.locator('[name="narrativeMode"][value="echo"]').check();
    await page.locator("#ideaInput").fill("母亲的手机亮了");
    await page.locator("#startBtn").click();
    await page.locator("#accessCodeInput").fill("test-code");
    await page.locator("#accessSubmitBtn").click();
    await page.locator('[data-screen="story"].active').waitFor();
    assert.equal(await page.locator("#choices button").count(), 0);
    assert.equal(await page.locator("[data-requires-input]").isDisabled(), true);
    for (const theme of ["amber", "mist", "archive", "blueapple", "redcanyon"]) {
      await page.evaluate((value) => setTheme(value), theme);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true, `overflow ${width} ${theme}`);
    }
    await page.screenshot({ path: `/private/tmp/edimage-v3-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "等待下一条消息", exact: true }).click();
    await page.getByText("测试失败：进度保留", { exact: true }).last().waitFor();
    assert.equal(await page.locator("#choices button").count(), 0);
    await page.getByRole("button", { name: "重试", exact: true }).click();
    await page.getByRole("button", { name: "当着母亲的面播放留言", exact: true }).waitFor();
    assert.equal(await page.locator("#v3Input").count(), 0);
    await page.locator("#finishEarlyBtn").click();
    await page.getByRole("button", { name: "整理成篇", exact: true }).click();
    await page.locator('[data-screen="result"].active').waitFor();
    assert.equal(await page.locator("#resultTitle").innerText(), "留言");
    assert.match(await page.locator("#pathCounter").innerText(), /0030/);
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px: modes, access, reading, retry, decision, finalize, five skins, no overflow`);
    await page.close();
  }
} finally { await browser.close(); }
