// @ts-nocheck throwaway: never merged
import { startBrowser } from "./browser.ts";
import { startPlace, weekOf } from "../test/place.ts";
import { benchCamp } from "./made-up.ts";
const G = "[data-action=generate]";
const place = await startPlace();
const browser = await startBrowser();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const box = `(()=>{const b=document.querySelector("${G}")?.getBoundingClientRect(),h=document.querySelector(".start-title");return {b:b&&[b.x,b.y,b.width,b.height],h:h&&[h.getBoundingClientRect().height],ready:document.fonts.status,scroll:[scrollX,scrollY],win:[innerWidth,innerHeight,document.documentElement.clientWidth],vis:[visualViewport.width,visualViewport.height,visualViewport.scale,visualViewport.offsetTop],focus:document.hasFocus()}})()`;
const TRACE = `window.ev=[];{
 const t=()=>Math.round(performance.now()*10)/10;
 const top=()=>document.querySelector("${G}")?.getBoundingClientRect().top;
 for(const k of ["pointermove","pointerdown","pointerup","pointercancel","mousedown","mouseup","click","blur","resize","scroll"])addEventListener(k,e=>ev.push([t(),k,e.target?.tagName+"."+(e.target?.className??""),e.clientX,e.clientY,"top "+top()]),true);
 document.fonts.addEventListener("loading",()=>ev.push([t(),"fonts loading"]));
 document.fonts.addEventListener("loadingdone",e=>ev.push([t(),"fonts done",e.fontfaces.map(f=>f.weight).join(),"top "+top()]));
 let last;const f=()=>{const now=top();if(now!==last){ev.push([t(),"top is",now]);last=now}requestAnimationFrame(f)};requestAnimationFrame(f);
 addEventListener("DOMContentLoaded",()=>new MutationObserver(()=>ev.push([t(),"page says",document.body.innerText.replace(/\\s+/g," ").slice(0,160)])).observe(document.body,{childList:true,subtree:true,characterData:true}));
}`;
async function one(label, { size = [320, 640], check = true, settle = 0, raw = false, css = "" }) {
  const camp = benchCamp("small");
  const name = `p-${n++}`;
  await place.campNamed(name).put(camp);
  const page = await browser.page();
  await page.headers({ "x-local-camp": name, "cf-access-jwt-assertion": place.server().access.signIn("owner@camp.example") });
  await page.first(TRACE + (css && `;addEventListener("DOMContentLoaded",()=>{const s=new CSSStyleSheet();s.replaceSync(${JSON.stringify(css)});document.adoptedStyleSheets=[s]})`));
  const { season, program, week } = weekOf(camp);
  await page.goto(`${place.server().url}/?${new URLSearchParams({ season, program, week })}`);
  await page.size(...size);
  await page.until(`document.querySelector("${G}") !== null`);
  if (check) await page.run("[...document.querySelectorAll('*')].map((e) => getComputedStyle(e).color + e.getBoundingClientRect().x).length");
  if (settle) await wait(settle);
  const before = await page.run(box);
  await page.run(`ev.push([performance.now(), "PRESSING"])`);
  if (raw) await page.press("Tab"), await page.run(`document.querySelector("${G}").focus()`), await page.press("Enter");
  else await page.click(G);
  const after = await page.run(box);
  let ok = true;
  try { await page.until("document.querySelector('.notice') !== null", 6); } catch { ok = false; }
  console.log(ok ? "HIT " : "MISS", label);
  if (!ok || label.endsWith("#0")) console.log(JSON.stringify({ before, after, end: await page.run(box) }), "\n  " + (await page.run("ev")).slice(-45).map((e) => JSON.stringify(e)).join("\n  "));
  await page.close();
}
try {
  for (const [label, how] of [
    ["as the test does", {}],
    ["settled 1.5 s first", { settle: 1500 }],
    ["heading kept on one line", { css: ".start-title{white-space:nowrap}" }],
    ["heading always two lines", { css: ".start-title{width:150px;text-align:center}" }],
    ["375 wide", { size: [375, 640] }],
    ["340 wide", { size: [340, 640] }],
    ["by keyboard", { raw: true }]
  ]) for (let i = 0; i < 5; i++) await one(`${label} #${i}`, how);
} finally { await browser.stop(); await place.stop(); }
