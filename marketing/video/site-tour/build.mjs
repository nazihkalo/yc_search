// Builds index.html and compositions/*.html from the captured pages. Run: node build.mjs <path to playwright-core>
import { createRequire } from "node:module"; import { readFileSync as rd, writeFileSync as wr, mkdirSync, existsSync, copyFileSync } from "node:fs"; import { pathToFileURL } from "node:url";
const req = createRequire(new URL("../../../package.json", import.meta.url)); const cheerio = req("cheerio"), postcss = req("postcss");
const { chromium } = createRequire(import.meta.url)(process.argv[2]);
mkdirSync("compositions", { recursive: true });
const BAR = 240 / 110, bar = (n) => +(n * BAR).toFixed(3), TOTAL = bar(34);

// ---- the site's own CSS, scoped to .site
const css = postcss.parse(rd("capture/site.css", "utf8"));
css.walkAtRules((r) => { if (r.name === "font-face") r.remove(); if (r.name === "media" && /prefers|max-width|print|hover/.test(r.params)) r.remove(); });
css.walkRules((r) => { if (r.parent.type === "atrule" && /keyframes/.test(r.parent.name)) return;
  r.selectors = r.selectors.map((s) => { s = s.trim(); if (/^(:root|html|body)/.test(s)) return s.replace(/^(:root|html|body)/, ".site"); return ".site " + s; }); });
css.walkDecls((d) => { if (/^(transition|animation)/.test(d.prop)) d.remove(); });
css.walkDecls((d) => { if (/--font-archivo/.test(d.prop)) d.remove(); else d.value = d.value.replace(/var\(--font-archivo\)/g, '"Archivo"'); });
const SITE_CSS = css.toString().replace(/,?\s*["']?archivo fallback["']?/gi, "") + `
.site{--font-archivo:"Archivo";width:1440px;position:relative;background:var(--paper);color:var(--ink);font:15px/1.45 "Archivo",sans-serif;font-variant-numeric:tabular-nums}
.site .top{position:relative}.site .skip{display:none}.site main{min-height:0}
.site dialog.command{position:absolute;left:400px;top:64px;margin:0;width:640px;max-height:none;z-index:20;display:block}
.site .command-box{max-height:none}.site .typed{height:52px;padding:0 16px;font-size:17px;line-height:52px;border-bottom:1px solid var(--rule)}
.site .search .typed{height:40px;line-height:38px;border:1px solid var(--ink);border-radius:3px;padding:0 12px;font-size:16px;background:var(--paper)}`;
const FONT = `@font-face{font-family:"Archivo";src:url("assets/fonts/archivo-var.woff2") format("woff2");font-weight:100 900;font-stretch:62% 125%}`;

// ---- pages
const used = new Set();
function page(name, edit, theme = "light") {
  const $ = cheerio.load(`<div class="site" data-theme="${theme}">${rd(`capture/p-${name}.html`, "utf8")}</div>`, null, false);
  $("script,link,style,next-route-announcer,footer,.skip,[hidden]").remove(); if (name !== "search") $("dialog").remove();
  $("[id]").removeAttr("id"); $("[aria-controls],[aria-labelledby],[aria-describedby],[aria-activedescendant],label[for]").each((_, e) => ["aria-controls", "aria-labelledby", "aria-describedby", "aria-activedescendant", "for"].forEach((a) => $(e).removeAttr(a)));
  $("a").each((_, e) => { $(e).attr("data-href", $(e).attr("href")); ["href", "target", "rel"].forEach((a) => $(e).removeAttr(a)); $(e).attr("style", ($(e).attr("style") || "")); });
  edit?.($);
  $("img").each((_, e) => { const d = new URL($(e).attr("src"), "https://x").searchParams.get("domain"); const f = `assets/logos/${d}.png`; if (!d || !existsSync(f)) { console.log("no logo", name, d); $(e).remove(); return; } used.add(d); $(e).attr("src", f); ["loading", "decoding"].forEach((a) => $(e).removeAttr(a)); });
  return $.html();
}
const typed = ($, el, text, k) => $(el).replaceWith(`<div class="typed">${[...text].map((c, i) => `<span data-k="${k}${i}">${c}</span>`).join("")}</div>`);
const has = ($, sel, text) => $(sel).filter((_, e) => $(e).text().trim().startsWith(text)).first();
const P = {
  search: page("search", ($) => { typed($, $("dialog input"), "openai", "ch"); $("dialog li").each((i, e) => $(e).attr("data-k", "r" + i)); $("dialog li").last().attr("data-hit", "").attr("aria-selected", "false"); const dlg = $("dialog").remove(); $(".site").append('<div data-k="shade" data-layout-allow-occlusion style="position:absolute;inset:0;background:#00000073;z-index:19"></div>').append(dlg.attr("data-layout-allow-occlusion", "")); $(".block").slice(1).remove(); }),
  openai: page("openai", ($) => { $(".stack tbody tr").each((i, e) => $(e).attr("data-k", "t" + i)); $(".evidence a").filter((_, e) => $(e).attr("data-href") === "https://www.databricks.com/customers/openai").attr("data-k", "src"); has($, ".stack a", "Application Databases").attr("data-k", "appdb"); $(".overlap li").each((i, e) => $(e).attr("data-k", "o" + i)); }),
  cat: page("filter", ($) => { $(".panel").attr("data-k", "panel"); has($, ".panel a", "AI & Machine").attr("data-k", "ai"); }),
  ai: page("sector"),
  supabase: page("supabase", ($) => { $(".gap-track").attr("data-layout-allow-occlusion", ""); $(".ledger tbody tr").slice(14).remove(); $("details").last().remove(); }),
  anthropic: page("anthropic", ($) => { $(".ledger tbody tr").slice(20).remove(); }),
  picker: page("picker", ($) => { typed($, $(".picker input"), "ramp", "ch"); $(".compare tbody tr").slice(16).remove(); }),
  compare: page("compare", ($) => { $(".compare tbody tr").slice(18).remove(); }),
  compareD: page("compare", ($) => { $(".compare tbody tr").slice(18).remove(); }, "dark"),
  home: page("home", null, "dark"),
};

// ---- measure targets at the page's own size
const want = {
  search: { hit: "[data-hit]", hitLogo: "[data-hit] .logo", box: "dialog", open: ".search-open" },
  openai: { logo: ".entity .logo", h1: "h1", src: "[data-k=src]", appdb: "[data-k=appdb]", overlap: ".overlap", o0: "[data-k=o0]", table: ".stack" },
  cat: { h1: "h1", btn: ".filter button", ai: "[data-k=ai]", panel: ".panel", ledger: "main .browse > :last-child", chart: ".founding", svg: ".founding-plot svg", legend: ".founding-legend li:nth-child(2)" },
  ai: { ledger: "main .browse > :last-child" },
  supabase: { logo: ".entity .logo", pair: ".pair-list", track: ".pair-list .gap-track", h1: "h1", rows: ".ledger" },
  anthropic: { logo: ".entity .logo", h1: "h1", svg: ".history svg", hist: ".history" },
  picker: { input: ".picker .typed", ramp: ".picker li", table: ".compare", nav: ".top nav a" },
  compare: { table: ".compare", toggle: ".theme-toggle", word: ".wordmark", s0: ".compare .shared" },
  home: { gap: ".gap", track: ".gap .gap-track", cats: ".browse", h1: "h1" },
};
const b = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); const R = {};
for (const [k, sel] of Object.entries(want)) {
  wr("measure.tmp.html", `<!doctype html><style>${FONT}${SITE_CSS}</style><body style="margin:0">${P[k]}`);
  await p.goto(pathToFileURL("measure.tmp.html").href); await p.evaluate(() => document.fonts.ready);
  R[k] = await p.evaluate((sel) => Object.fromEntries(Object.entries(sel).map(([n, s]) => { const e = document.querySelector(s); if (!e) return [n, null]; const r = e.getBoundingClientRect(); return [n, { x: r.x, y: r.y + scrollY, w: r.width, h: r.height }]; })), sel);
}
R.cat.vendors = await (async () => { wr("measure.tmp.html", `<!doctype html><style>${FONT}${SITE_CSS}</style><body style="margin:0">${P.ai}`); await p.goto(pathToFileURL("measure.tmp.html").href); await p.evaluate(() => document.fonts.ready);
  return p.evaluate(() => { const e = [...document.querySelectorAll("main .browse a")].filter((a) => a.textContent.trim() === "Supabase" && a.closest(".rail") === null)[0]; const r = (e.querySelector(".logo") || e).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }); })();
wr("measure.tmp.html", `<!doctype html><style>${FONT}${SITE_CSS}</style><body style="margin:0">${P.supabase}`); await p.goto(pathToFileURL("measure.tmp.html").href); await p.evaluate(() => document.fonts.ready);
R.supabase.anth = await p.evaluate(() => { const e = [...document.querySelectorAll("main a")].filter((a) => a.textContent.includes("Anthropic") && a.dataset.href === "/vendor/anthropic").map((a) => a.querySelector(".logo") || a)[0]; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
await b.close(); wr("data.json", JSON.stringify(R, null, 1));
for (const [k, v] of Object.entries(R)) for (const [n, r] of Object.entries(v)) if (!r) { console.log("MISSING", k, n); process.exitCode = 1; };

const at = (cx, cy, s) => ({ x: Math.min(0, Math.max(1920 - 1440 * s, 960 - cx * s)), y: Math.min(0, 445 - cy * s), scale: s });
const L = R.cat.ledger, BASE = { x: 0, y: 0, scale: 4 / 3 };
const CAM = { search: at(720, 300, 1.72), appdb: at(520, R.openai.appdb.y, 1.9), ai: at(864, R.ai.ledger.y + 240, 1.7), anth: at(1200, R.supabase.anth.y - 10, 1.75) };
const from = (r, c) => ({ cur: { x: c.x + (r.x + r.w / 2) * c.scale - 6, y: c.y + (r.y + r.h / 2) * c.scale - 4 }, el: { x: (c.x + r.x * c.scale) * 0.75, y: (c.y + r.y * c.scale) * 0.75, h: r.h * c.scale * 0.75 } });
R.IN = { company: from(R.search.hit, CAM.search), companyLogo: from(R.search.hitLogo, CAM.search), category: from(R.openai.appdb, CAM.appdb), tool: from(R.cat.vendors, CAM.ai), history: from(R.supabase.anth, CAM.anth), compare: from(R.picker.nav, BASE), home: from(R.compare.word, BASE) };
R.CAM = CAM;
const HELP = `
const q = (s) => "." + ID + " " + s, H = 890;
const at = (cx, cy, s) => ({ x: Math.min(0, Math.max(1920 - 1440 * s, 960 - cx * s)), y: Math.min(0, H / 2 - cy * s), scale: s });
const BASE = { x: 0, y: 0, scale: 4 / 3 };
const mid = (r) => [r.x + r.w / 2, r.y + r.h / 2];
const scr = (r, c) => { const [x, y] = mid(r); return { x: c.x + x * c.scale - 6, y: c.y + y * c.scale - 4 }; };
const tl = gsap.timeline({ paused: true });
let camNow = BASE, curNow = { x: 1500, y: 960 };
tl.set(q(".cam"), BASE, 0);
const cam = (t, to, d = 0.9, e = "power2.inOut") => { tl.fromTo(q(".cam"), camNow, { ...to, duration: d, ease: e, immediateRender: false }, t); camNow = to; };
const cur = (t, r, d = 0.6) => { const to = scr(r, camNow); tl.fromTo(q(".cur"), curNow, { ...to, duration: d, ease: "power3.inOut", immediateRender: false }, t); curNow = to; };
const curIn = (from) => { curNow = from; tl.set(q(".cur"), from, 0); };
const click = (t) => { tl.fromTo(q(".cur svg"), { scale: 1 }, { scale: 0.78, duration: 0.07, ease: "power2.in", transformOrigin: "10% 5%", immediateRender: false }, t - 0.07); tl.to(q(".cur svg"), { scale: 1, duration: 0.18, ease: "power2.out" }, t);
  tl.fromTo(q(".ring"), { scale: 0.2, opacity: 1 }, { scale: 1, opacity: 0, duration: 0.45, ease: "expo.out", immediateRender: false }, t); };
const rise = (sel, t, st = 0.045, d = 0.45, y = 22) => tl.fromTo(q(sel), { opacity: 0, y }, { opacity: 1, y: 0, duration: d, ease: "expo.out", stagger: st }, t);
const grow = (sel, t, st = 0.05, d = 0.8) => tl.fromTo(q(sel), { scaleX: 0, transformOrigin: "0% 50%" }, { scaleX: 1, duration: d, ease: "expo.out", stagger: st }, t);
// A shared element: starts where it was clicked on the previous page, lands in its place here.
const fly = (sel, to, from, t = 0, d = 0.65) => { tl.set(q(sel), { zIndex: 9, position: "relative" }, 0); tl.fromTo(q(sel), { x: from.x - to.x, y: from.y - to.y, scale: from.h / to.h, transformOrigin: "0% 0%" }, { x: 0, y: 0, scale: 1, duration: d, ease: "expo.inOut" }, t); };
const wipe = (sel, t, d = 0.5) => tl.fromTo(q(sel), { clipPath: "inset(-10% 100% -20% 0%)" }, { clipPath: "inset(-10% 0% -20% 0%)", duration: d, ease: "expo.out" }, t);
`;
const CUR = `<div class="cur"><div class="ring"></div><svg viewBox="0 0 24 30" width="54" height="68"><path d="M2 2 L2 23.5 L7.6 18.6 L11.2 27 L15 25.4 L11.4 17.2 L19 16.6 Z" fill="#151a16" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg></div>`;
const scenes = [];
const scene = (id, from, to, html, js, { cursor = true, extra = "" } = {}) => {
  const d = +(bar(to) - bar(from)).toFixed(3); scenes.push({ id, start: bar(from), d });
  wr(`compositions/${id}.html`, `<template>
<style>${FONT}
#root{position:absolute;inset:0;overflow:hidden;background:#fff;font-family:"Archivo",sans-serif}
.${id} .win{position:absolute;left:0;top:0;width:1920px;height:890px;overflow:hidden;background:#fff}
.${id} .cam{position:absolute;left:0;top:0;width:1440px;transform-origin:0 0}
.${id} .layer{position:absolute;left:0;top:0}
.${id} .cur{position:absolute;left:0;top:0;width:54px;height:68px;z-index:30}.${id} .ring{position:absolute;left:-49px;top:-48px;width:110px;height:110px;border-radius:50%;border:9px solid #ffe14a;box-shadow:0 0 0 4px #151a16;opacity:0}.${id} .cur svg{position:absolute;left:0;top:0}
${SITE_CSS}${extra}</style>
<div id="root" data-composition-id="${id}" data-width="1920" data-height="1080"><div id="${id}-clip" class="clip ${id}" data-start="0" data-duration="${d}" data-track-index="1" style="position:absolute;inset:0" data-layout-allow-overflow data-layout-allow-overlap>
<div class="win" data-layout-allow-overflow>${html}${cursor ? CUR : ""}</div></div></div>
<script>(() => { const ID = "${id}", R = ${JSON.stringify(R)}, D = ${d}; ${HELP}
${js}
window.__timelines["${id}"] = tl; })();</script>
</template>`);
};
const cam = (...l) => `<div class="cam">${l.join("")}</div>`;

scene("search", 0, 3, cam(P.search), `
curIn({ x: 1500, y: 700 });
cam(2.35, R.CAM.search, 0.7);
tl.set(q("dialog"), { opacity: 0 }, 0); tl.set(q("[data-k=shade]"), { opacity: 0 }, 0);
tl.fromTo(q("[data-k=shade]"), { opacity: 0 }, { opacity: 1, duration: 0.2, immediateRender: false }, 2.5);
tl.fromTo(q("dialog"), { opacity: 0, y: -40, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, duration: 0.4, ease: "expo.out", immediateRender: false }, 2.5);
for (let i = 0; i < 6; i++) tl.fromTo(q("[data-k=ch" + i + "]"), { opacity: 0 }, { opacity: 1, duration: 0.01 }, 2.85 + i * 0.1);
rise("dialog li", 3.5, 0.05, 0.4, 14);
cur(4.2, R.search.hit, 0.85);
tl.set(q("[data-k=r1]"), { backgroundColor: "transparent" }, 4.95); tl.set(q("[data-hit]"), { backgroundColor: "#ffe14a" }, 4.95);
click(6.05);`);

scene("company", 3, 9, cam(P.openai) + `<img class="src" data-layout-allow-occlusion src="assets/source-databricks.png" alt="">`, `
curIn(R.IN.company.cur);
fly(".entity .logo", R.openai.logo, R.IN.companyLogo.el, 0, 0.5);
wipe("h1", 0.1); rise(".entity p, .entity .role-switch, .entity .button", 0.15, 0.04);
rise(".split h2", 0.2, 0.05); rise("[data-k^=t]", 0.2, 0.045, 0.45, 18); rise(".split > :last-child li", 0.4, 0.03);
cam(1.5, at(793, R.openai.src.y - 20, 2.05), 1.1); cur(2.3, R.openai.src, 0.8); click(3.3);
tl.fromTo(q(".src"), { yPercent: 105 }, { yPercent: 0, duration: 0.55, ease: "expo.out" }, 3.36);
tl.fromTo(q(".src"), { scale: 1 }, { scale: 1.06, duration: 2.6, ease: "none", transformOrigin: "0% 60%", immediateRender: false }, 3.36);
tl.to(q(".src"), { yPercent: 105, duration: 0.35, ease: "power3.in" }, 5.95);
const ov = at(558, R.openai.overlap.y + 120, 1.72); cam(6.25, ov, 1.0, "power3.inOut");
rise("[data-k^=o]", 6.75, 0.07); grow(".overlap-bar > span", 6.95, 0.07);
cam(9.95, R.CAM.appdb, 0.95, "power3.inOut"); cur(10.7, R.openai.appdb, 0.7); click(12.4);`,
{ extra: `.company .src{position:absolute;left:0;top:0;width:1920px;height:1200px;object-fit:cover;object-position:top;z-index:20}` });

scene("category", 9, 16, cam(`<div class="layer all">${P.cat}</div>`, `<div class="layer aiv">${P.ai}</div>`), `
curIn(R.IN.category.cur);
tl.set(q(".aiv"), { opacity: 0 }, 0); tl.set(q(".all [data-k=panel]"), { opacity: 0 }, 0);
fly(".all h1", R.cat.h1, R.IN.category.el, 0, 0.5); tl.set(q(".all h1"), { width: "max-content" }, 0);
rise(".all .intro p, .all .filter > button", 0.15, 0.05); rise(".all .rail > *", 0.15, 0.03);
rise(".all .ranking > li", 0.03, 0.05); grow(".all .measure .bar", 0.35, 0.06, 0.9);
cam(1.3, at(864, R.cat.ledger.y + 240, 1.7), 1.1);
const ch = at(R.cat.svg.x + R.cat.svg.w / 2, R.cat.chart.y + 296, 1.5); cam(4.15, ch, 1.0, "power3.inOut");
tl.fromTo(q(".all .column [data-slot]"), { scaleY: 0, svgOrigin: "0 272" }, { scaleY: 1, duration: 0.8, ease: "expo.out", stagger: { amount: 0.9 } }, 4.8);
tl.fromTo(q(".all .column .n"), { opacity: 0 }, { opacity: 1, duration: 0.3, stagger: 0.07 }, 5.2);
cur(5.9, R.cat.legend, 0.7);
tl.to(q(".all .column [data-slot]:not([data-slot='2'])"), { opacity: 0.15, duration: 0.2 }, 6.65);
tl.to(q(".all .column [data-slot]"), { opacity: 1, duration: 0.2 }, 9.0);
const fl = at(520, 420, 1.65); cam(9.25, fl, 0.95, "power3.inOut"); cur(9.9, R.cat.btn, 0.55); click(10.6);
tl.fromTo(q(".all [data-k=panel]"), { opacity: 0, y: -16 }, { opacity: 1, y: 0, duration: 0.3, ease: "expo.out", immediateRender: false }, 10.66);
const pn = at(R.cat.ai.x + 200, R.cat.ai.y - 60, 1.65); cam(10.9, pn, 0.6); cur(11.0, R.cat.ai, 0.6); click(11.85);
tl.set(q(".all"), { opacity: 0 }, 11.95); tl.set(q(".aiv"), { opacity: 1 }, 11.95);
const lr = R.CAM.ai; cam(11.95, lr, 0.75, "power3.out");
rise(".aiv .ranking > li", 11.98, 0.05); grow(".aiv .measure .bar", 12.1, 0.05, 0.8);
cur(13.3, R.cat.vendors, 0.75); click(D - 0.2);`);

scene("tool", 16, 20, cam(P.supabase), `
curIn(R.IN.tool.cur);
fly(".entity .logo", R.supabase.logo, R.IN.tool.el, 0, 0.5);
wipe("h1", 0.1); rise(".entity p, .entity .role-switch", 0.15, 0.05); rise(".history, .founding", 0.05, 0.05);
const pr = at(520, R.supabase.pair.y + 138, 1.75); cam(1.15, pr, 1.1, "power3.inOut");
const pct = R.supabase.track.w / 100;
document.querySelectorAll(q(".pair-list li")).forEach((li, i) => { const o = li.querySelector(".gap-dot.all"), y = li.querySelector(".gap-dot.here"), k = li.querySelector(".gap-link"); const dx = (parseFloat(o.style.left) - parseFloat(y.style.left)) * pct, t = 1.9 + i * 0.08;
  tl.fromTo(y, { x: dx }, { x: 0, duration: 0.9, ease: "expo.out" }, t); tl.fromTo(k, { scaleX: 0, transformOrigin: "0% 50%" }, { scaleX: 1, duration: 0.9, ease: "expo.out" }, t); });
rise(".pair-list li > a, .pair-list .gap-counts", 1.7, 0.03);
const mc = R.CAM.anth; cam(5.0, mc, 0.9); cur(5.7, R.supabase.anth, 0.8); click(D - 0.2);`);

scene("history", 20, 23, cam(P.anthropic), `
curIn(R.IN.history.cur);
fly(".entity .logo", R.anthropic.logo, R.IN.history.el, 0, 0.5);
wipe("h1", 0.1); rise(".entity p, .entity .role-switch", 0.15, 0.05);
const g = R.anthropic.svg;
cam(0.8, at(g.x + g.w / 2, g.y + g.h / 2 - 30, 1.42), 0.7); cam(1.75, at(g.x + g.w - 380, g.y + g.h / 2 - 8, 2.5), 1.3);
document.querySelectorAll(q(".history .column .n")).forEach((n, i) => tl.fromTo(n, { opacity: 0 }, { opacity: 1, duration: 0.2 }, i < 3 ? 1.1 + i * 0.12 : 1.75 + (i - 3) * 0.5));
document.querySelectorAll(q(".history .column path")).forEach((n, i) => tl.fromTo(n, { scaleY: 0, svgOrigin: "0 212" }, { scaleY: 1, svgOrigin: "0 212", duration: 0.6, ease: "expo.out" }, 1.6 + i * 0.5));
cur(1.0, { x: 1230, y: g.y + 330, w: 1, h: 1 }, 0.7);
cam(4.95, BASE, 0.75, "power3.inOut"); cur(5.35, R.picker.nav, 0.75); click(D - 0.2);`);

scene("compare", 23, 27, cam(`<div class="layer one">${P.picker}</div>`, `<div class="layer two">${P.compare}</div>`) + `<div class="dk">${cam(P.compareD).replace('class="cam"', 'class="cam"')}</div>`, `
curIn(R.IN.compare.cur);
tl.set(q(".two"), { opacity: 0 }, 0); tl.set(q(".one .picker ul"), { opacity: 0 }, 0);
tl.fromTo(q(".dk"), { clipPath: "circle(0px at 1842px 40px)" }, { clipPath: "circle(2200px at 1842px 40px)", duration: 0.9, ease: "power2.inOut", immediateRender: true }, 6.55);
wipe(".one h1", 0); rise(".one .intro p, .one .picker, .one .compare tr", 0.05, 0.035);
cur(0.35, R.picker.input, 0.6); click(1.05);
for (let i = 0; i < 4; i++) tl.fromTo(q(".one [data-k=ch" + i + "]"), { opacity: 0 }, { opacity: 1, duration: 0.01 }, 1.2 + i * 0.1);
tl.fromTo(q(".one .picker ul"), { opacity: 0, y: -12 }, { opacity: 1, y: 0, duration: 0.25, ease: "expo.out", immediateRender: false }, 1.7);
cur(1.85, R.picker.ramp, 0.4); click(2.4);
tl.set(q(".one"), { opacity: 0 }, 2.46); tl.set(q(".two"), { opacity: 1 }, 2.46);
tl.fromTo(q(".two .compare tr > :nth-child(3)"), { opacity: 0, x: 90 }, { opacity: 1, x: 0, duration: 0.5, ease: "expo.out", stagger: 0.04 }, 2.46);
cam(2.6, at(620, R.compare.table.y + 230, 1.62), 1.0);
tl.fromTo(q(".two .shared"), { backgroundSize: "0% 100%" }, { backgroundSize: "100% 100%", duration: 0.4, ease: "expo.out", stagger: 0.07 }, 3.3);
cam(4.0, at(620, R.compare.table.y + 640, 1.62), 1.2); cam(5.3, BASE, 0.8, "power3.inOut"); cur(5.6, R.compare.toggle, 0.75); click(6.5); cur(7.45, R.compare.word, 0.8); click(D - 0.2);`,
{ extra: `.compare .two .shared,.compare .dk .shared{background-color:transparent!important;background-image:linear-gradient(var(--mark),var(--mark));background-repeat:no-repeat;background-size:100% 100%}.compare .dk{position:absolute;inset:0;z-index:12;overflow:hidden}` });

scene("home", 27, 30, cam(P.home), `
curIn(R.IN.home.cur);
wipe("h1", 0); rise(".hero p, .hero .search, .stats div, .ways a", 0.05, 0.04);
cam(0.75, at(500, R.home.gap.y + 120, 1.95), 0.95, "power3.inOut"); cur(0.6, { x: 760, y: R.home.gap.y + 300, w: 1, h: 1 }, 0.9);
const pct = R.home.track.w / 100;
document.querySelectorAll(q(".gap .gap-list li")).forEach((li, i) => { const o = li.querySelector(".gap-dot.old"), y = li.querySelector(".gap-dot.young"), k = li.querySelector(".gap-link"); const dx = (parseFloat(o.style.left) - parseFloat(y.style.left)) * pct, t = 1.35 + (i % 8) * 0.07;
  tl.fromTo(y, { x: dx }, { x: 0, duration: 0.9, ease: "expo.out" }, t); tl.fromTo(k, { scaleX: 0, transformOrigin: dx < 0 ? "0% 50%" : "100% 50%" }, { scaleX: 1, duration: 0.9, ease: "expo.out" }, t); });
cam(3.55, at(858, R.home.cats.y + 245, 1.62), 1.7, "power3.inOut");`);

// ---- the question band: full frame, then a strip, then full frame again
const TOOLS = cheerio.load(P.openai)(".split h2").first().text().trim(); if (!/^\d+ tools$/.test(TOOLS)) throw new Error(`Unexpected tool count: ${TOOLS}`);
const QS = [[bar(3), `${TOOLS}. Says who?`], [bar(3) + 6.3, "Who builds like OpenAI?"], [bar(3) + 10.1, "And for a database?"], [bar(9) + 0.6, "What do most companies pick?"], [bar(9) + 4.3, "And the new ones?"], [bar(9) + 9.4, "Just AI companies?"], [bar(16) + 0.1, "Who’s on Supabase?"], [bar(16) + 1.5, "What do they pair it with?"], [bar(20) + 0.1, "How fast did Anthropic spread?"], [bar(23) + 0.1, "What do Linear and Ramp share?"], [bar(27) + 0.1, "What splits the generations?"], [bar(30) - 3.0, "What does everyone use?"]];
const E = bar(30), $h = cheerio.load(P.home), stats = $h(".stats dd").map((_, e) => $h(e).text()).get();
wr("compositions/band.html", `<template><style>${FONT}
#root{position:absolute;inset:0;overflow:hidden;font-family:"Archivo",sans-serif;color:#eef1ee}
#ink{position:absolute;left:0;top:-12px;width:1920px;height:1092px;background:#151a16;transform-origin:50% 100%;border-top:12px solid #3a423c;box-sizing:border-box}
.bq{position:absolute;left:96px;top:890px;height:190px;overflow:hidden;width:1728px}.bq span{display:block;font-size:88px;line-height:190px;font-weight:800;font-stretch:78%;letter-spacing:-.015em;white-space:nowrap}
#q0{position:absolute;left:96px;top:890px;font-size:88px;line-height:190px;font-weight:800;font-stretch:78%;letter-spacing:-.015em;white-space:nowrap;transform-origin:0 50%}
#q0 .acc,#claim .acc{color:#ffe14a}#q0 .w{display:inline-block}
#claim{position:absolute;left:96px;top:300px;font-size:200px;font-weight:800;font-stretch:76%;line-height:1.08;letter-spacing:-.02em}#claim .l{display:block;overflow:hidden;white-space:nowrap}#claim .l span{display:block}
#mark{position:absolute;left:96px;top:330px;width:330px;height:330px}#name{position:absolute;left:496px;top:318px;font-size:150px;font-weight:800;font-stretch:78%;line-height:1;letter-spacing:-.02em;white-space:nowrap}
#url{position:absolute;left:496px;top:500px;font-size:84px;font-weight:700;font-stretch:84%;line-height:1;color:#ffe14a;white-space:nowrap}#line{position:absolute;left:496px;top:622px;font-size:42px;font-weight:500;line-height:1.2;color:#c3cac5;white-space:nowrap}
#claim,#name,#url,#line,#q0{margin:0}</style>
<div id="root" data-composition-id="band" data-width="1920" data-height="1080">
<div id="ink-clip" class="clip" data-start="0" data-duration="${TOTAL}" data-track-index="1" style="position:absolute;inset:0"><div id="ink" data-layout-allow-occlusion></div></div>
<h1 id="q0-clip" class="clip" data-start="0" data-duration="${bar(3)}" data-track-index="2" style="margin:0"><span id="q0">${"What does OpenAI run on?".split(" ").map((w, i) => `<span class="w${w === "OpenAI" ? " acc" : ""}" id="qw${i}">${w}</span>`).join(" ")}</span></h1>
${QS.map(([t, s], i) => { const end = i + 1 < QS.length ? QS[i + 1][0] : E; return `<div id="bq${i + 1}" class="clip bq" data-start="${t.toFixed(3)}" data-duration="${(end - t).toFixed(3)}" data-track-index="2"><span id="bs${i + 1}">${s}</span></div>`; }).join("\n")}
<h2 id="claim" class="clip" data-start="${E}" data-duration="3.6" data-track-index="2"><span class="l"><span id="c0">Look up any company.</span></span><span class="l"><span id="c1" class="acc">Check every source.</span></span></h2>
<div id="card" class="clip" data-start="${(E + 3.6).toFixed(3)}" data-duration="${(TOTAL - E - 3.6).toFixed(3)}" data-track-index="2" style="position:absolute;inset:0">
<svg id="mark" viewBox="0 0 32 32" aria-hidden="true"><rect id="m0" x="3" y="4" width="26" height="7" rx="1" fill="#ffe14a"/><rect id="m1" x="3" y="12.5" width="17.5" height="7" rx="1" fill="#eef1ee"/><rect id="m2" x="3" y="21" width="10.5" height="7" rx="1" fill="#eef1ee"/></svg>
<p id="name">What Companies Use</p><p id="url">whatcompaniesuse.com</p><p id="line">${stats[0]} companies · ${stats[1]} tools · ${stats[2]} sourced links</p></div></div>
<script>(() => { const tl = gsap.timeline({ paused: true });
const S0 = 190 / 1080;
tl.set("#ink", { scaleY: 1 }, 0);
tl.fromTo("#q0", { y: -445, scale: 1.82 }, { y: 0, scale: 1, duration: 0.75, ease: "power4.inOut" }, 1.75);
for (let i = 2; i < 5; i++) tl.fromTo("#qw" + i, { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.35, ease: "expo.out" }, 0.05 + i * 0.13);
tl.fromTo("#ink", { scaleY: 1 }, { scaleY: S0, duration: 0.75, ease: "power4.inOut" }, 1.75);
${QS.map((_, i) => `tl.fromTo("#bs${i + 1}", { yPercent: 100 }, { yPercent: 0, duration: 0.45, ease: "expo.out" }, ${(QS[i][0]).toFixed(3)});`).join("\n")}
tl.fromTo("#ink", { scaleY: S0 }, { scaleY: 1, duration: 0.55, ease: "power4.inOut", immediateRender: false }, ${(E - 0.5).toFixed(3)});
tl.fromTo("#bs${QS.length}", { opacity: 1 }, { opacity: 0, duration: 0.2, immediateRender: false }, ${(E - 0.5).toFixed(3)});
["#c0", "#c1"].forEach((s, i) => { tl.fromTo(s, { yPercent: 105 }, { yPercent: 0, duration: 0.6, ease: "expo.out" }, ${E} + 0.08 + i * 0.55); tl.to(s, { yPercent: -105, duration: 0.25, ease: "power3.in" }, ${(E + 3.3).toFixed(3)}); });
["#m0", "#m1", "#m2"].forEach((s, i) => tl.fromTo(s, { scaleX: 0, transformOrigin: "0% 50%" }, { scaleX: 1, duration: 0.6, ease: "expo.out" }, ${(E + 3.65).toFixed(3)} + i * 0.1));
tl.fromTo("#name", { clipPath: "inset(0% 100% -20% 0%)" }, { clipPath: "inset(0% 0% -20% 0%)", duration: 0.5, ease: "expo.out" }, ${(E + 3.9).toFixed(3)});
tl.fromTo("#url", { clipPath: "inset(0% 100% -20% 0%)" }, { clipPath: "inset(0% 0% -20% 0%)", duration: 0.55, ease: "power3.out" }, ${(E + 4.25).toFixed(3)});
tl.fromTo("#line", { opacity: 0 }, { opacity: 1, duration: 0.3 }, ${(E + 4.75).toFixed(3)});
window.__timelines["band"] = tl; })();</script></template>`);

// Sound: every effect sits on something visible. lead = where the file peaks.
const at0 = (n, t) => bar(n) + t, dur = (n, m) => bar(m) - bar(n), LEAD = { click: 0.072, "key-press": 0.077, "whoosh-short": 0.162, pop: 0.119, "impact-bass-1": 0.073 }, LEN = { click: 0.36, "key-press": 0.4, "whoosh-short": 0.57, pop: 0.7, "impact-bass-1": 2.1 };
const hits = [
  ...[at0(0, 6.05), at0(3, 3.3), at0(3, 12.4), at0(9, 10.6), at0(9, 11.85), bar(16) - 0.2, bar(20) - 0.2, bar(23) - 0.2, at0(23, 1.05), at0(23, 2.4), at0(23, 6.5), bar(27) - 0.2].map((t) => ["click", t, 0.9]),
  ...[0, 1, 2, 3, 4, 5].map((i) => ["key-press", 2.85 + i * 0.1, 0.55]), ...[0, 1, 2, 3].map((i) => ["key-press", at0(23, 1.2 + i * 0.1), 0.55]),
  ...[2.1, at0(3, 3.5), at0(3, 6.7), at0(9, 4.65), at0(23, 6.95), bar(30) - 0.2].map((t) => ["whoosh-short", t, 0.3]),
  ["pop", at0(3, 3.9), 0.3], ["impact-bass-1", at0(20, 3.15), 0.26], ["impact-bass-1", bar(30) + 0.1, 0.22]];
const audio = [{ id: "music", src: "assets/audio/music.wav", start: 0.527, d: 73.655, track: 10, volume: 0.8 }, ...hits.map(([f, t, v], i) => ({ id: `fx${i}`, src: `assets/audio/${f}.mp3`, start: +(t - LEAD[f]).toFixed(3), d: LEN[f], track: 11 + (i % 6), volume: v }))];
wr("index.html", `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>What Companies Use: site tour</title><script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>html,body{margin:0;background:#151a16}#root{position:relative;width:1920px;height:1080px;overflow:hidden;background:#151a16}</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${TOTAL}" data-width="1920" data-height="1080">
${scenes.map((s) => `<div id="${s.id}" data-composition-id="${s.id}" data-composition-src="compositions/${s.id}.html" data-start="${s.start}" data-duration="${s.d}" data-track-index="1" data-track-kind="graphics" data-width="1920" data-height="1080" style="z-index:1"></div>`).join("\n")}
<div id="band" data-composition-id="band" data-composition-src="compositions/band.html" data-start="0" data-duration="${TOTAL}" data-track-index="2" data-track-kind="graphics" data-width="1920" data-height="1080" style="z-index:5"></div>
${audio.map((a) => `<audio id="${a.id}" src="${a.src}" data-start="${a.start}" data-duration="${a.d}" data-track-index="${a.track}" data-volume="${a.volume}"></audio>`).join("\n")}
</div><script>window.__timelines = window.__timelines || {}; window.__timelines["main"] = gsap.timeline({ paused: true });</script></body></html>`);
console.log("built", TOTAL, scenes.map((s) => `${s.id}@${s.start}+${s.d}`).join(" "), used.size, "logos");
