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
const tally = {};
async function one(label, { names = false, throttle = 1, settle = 0, turn = false, oldHeading = false }) {
  let camp = benchCamp("small");
  if (names) camp = { ...camp, season: { ...camp.season, name: "S".repeat(255) }, program: { ...camp.program, name: "P".repeat(255) }, week: { ...camp.week, name: "W".repeat(255) } };
  const name = `p-${n++}`;
  await place.campNamed(name).put(camp);
  const page = await browser.page();
  await page.headers({ "x-local-camp": name, "cf-access-jwt-assertion": place.server().access.signIn("owner@camp.example") });
  await page.first(TRACE);
  if (throttle > 1) await page.slow(throttle);
  const { season, program, week } = weekOf(camp);
  await page.goto(`${place.server().url}/?${new URLSearchParams({ season, program, week })}`);
  await page.size(320, 640);
  await page.until(`document.querySelector("${G}") !== null`);
  if (oldHeading) await page.run(`document.querySelector(".start-title").textContent = "Let Shoresh propose one"`);
  if (settle) await wait(settle);
  if (turn) { await page.size(640, 320); await page.size(320, 640); }
  let how = "hit";
  try { await page.click(G); } catch (error) { how = "landed elsewhere"; }
  if (how === "hit") try { await page.until("document.querySelector('.notice') !== null", 10); } catch { how = "PRESSED BUT NOTHING"; }
  tally[label] ??= {}; tally[label][how] = (tally[label][how] ?? 0) + 1;
  if (how !== "hit") {
    const ev = await page.run("ev");
    const down = ev.findLastIndex((e) => e[1] === "pointerdown");
    const since = ev.slice(0, down).findLast((e) => e[1] === "top is" || e[1] === "fonts done" || e[1] === "resize");
    console.log(label, how, "last before the press:", JSON.stringify(since), "press:", JSON.stringify(ev[down]));
  }
  await page.close();
}
try {
  for (let i = 0; i < 25; i++)
    for (const throttle of [1, 4]) {
      await one(`phone, x${throttle}`, { throttle });
      await one(`phone, earlier heading, x${throttle}`, { throttle, oldHeading: true });
      await one(`longest names, x${throttle}`, { throttle, names: true });
      await one(`font in, turned just before the press, x${throttle}`, { throttle, settle: 700, turn: true });
    }
} finally { await browser.stop(); await place.stop(); }
console.log("TALLY", JSON.stringify(tally, null, 1));
