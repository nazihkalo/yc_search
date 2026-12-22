// Saves the live DOM of every state the film shows. Run: node capture.mjs <path to playwright-core>
import { createRequire } from "node:module"; import { writeFileSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)(process.argv[2]);
const S = "https://whatcompaniesuse.com", b = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: "light" });
const save = async (p, name) => writeFileSync(`capture/${name}.html`, await p.evaluate(() => { document.querySelectorAll("script,template").forEach((e) => e.remove()); document.querySelectorAll("a[title]").forEach((e) => e.removeAttribute("title")); document.querySelectorAll("input").forEach((i) => i.setAttribute("value", i.value)); return document.body.innerHTML; }));
const only = process.argv.slice(3); const go = async (path, act, name) => { if (only.length && !only.includes(name)) return; const p = await ctx.newPage(); try { await p.goto(S + path, { waitUntil: "load", timeout: 60000 }); await p.waitForTimeout(800); if (act) await act(p); if (name) await save(p, name); console.log("ok", name); } catch (e) { console.log("FAIL", name, e.message.slice(0, 200)); process.exitCode = 1; } await p.close(); };
const jobs = [
  () => go("/", null, "p-home"),
  () => go("/", async (p) => { await p.click(".search-open"); await p.keyboard.type("openai", { delay: 40 }); await p.locator("dialog li small").filter({ hasText: /^\d+ tools$/ }).first().waitFor({ timeout: 30000 }); await p.waitForTimeout(300); }, "p-search"),
  () => go("/company/openai", null, "p-openai"), () => go("/category/app-db", null, "p-appdb"),
  () => go("/category/app-db", async (p) => { await p.click(".filter button"); await p.waitForSelector(".filter .panel a", { timeout: 15000 }); await p.screenshot({ path: "capture/filter.png" }); }, "p-filter"),
  () => go("/category/app-db?cohort=sector%3Aai", null, "p-sector"), () => go("/vendor/supabase", null, "p-supabase"), () => go("/vendor/anthropic", null, "p-anthropic"),
  () => go("/compare?c=linear-x3596", async (p) => { await p.click(".picker input"); await p.keyboard.type("ramp", { delay: 40 }); await p.waitForSelector(".picker li small", { timeout: 30000 }); await p.waitForTimeout(300); await p.screenshot({ path: "capture/picker.png" }); }, "p-picker"),
  () => go("/compare?c=linear-x3596&c=ramp-x202", null, "p-compare"),
];
await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await jobs.shift()(); }));
const p = await ctx.newPage();
try { await p.goto("https://www.databricks.com/customers/openai", { waitUntil: "domcontentloaded", timeout: 20000 }); await p.waitForTimeout(3000);
  await p.addStyleTag({ content: "#onetrust-consent-sdk,#onetrust-banner-sdk{display:none!important}" }); await p.screenshot({ path: "assets/source-databricks.png" }); console.log("ok source"); } catch (e) { console.log("FAIL source", e.message.slice(0, 200)); }
await b.close();
