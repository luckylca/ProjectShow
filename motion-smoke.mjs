// ProjectShow smoke tests: Node 24 + installed Chrome, no npm dependencies.
// Usage: node motion-smoke.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const home = pathToFileURL(resolve(import.meta.dirname, "index.html")).href;
const browser = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const base = "projectshow-smoke-" + process.pid + "-" + Date.now();
const profile = join(tmpdir(), base + "-profile");
const output = join(tmpdir(), base + "-screenshots");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
await fs.mkdir(profile, { recursive: true });
await fs.mkdir(output, { recursive: true });

const chrome = spawn(browser, [
  "--headless=new", "--disable-gpu", "--no-sandbox", "--disable-extensions",
  "--no-first-run", "--disable-background-networking", "--window-size=1440,1000",
  "--remote-debugging-port=0", "--remote-allow-origins=*",
  "--user-data-dir=" + profile, home
], { stdio: "ignore" });
let ws, seq = 0;
const pending = new Map();
const errors = [];
const check = (ok, description) => { assert.ok(ok, description); console.log("PASS", description); };
async function send(method, params={}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error("CDP timeout: " + method)); }, 10000);
    pending.set(id, { resolve, reject, timeout });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const response = await send("Runtime.evaluate", { expression, returnByValue:true, awaitPromise:true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.text);
  return response.result?.value;
}
async function snap(name) {
  const data = (await send("Page.captureScreenshot", { format:"png", captureBeyondViewport:false })).data;
  const path = join(output, name);
  await fs.writeFile(path, Buffer.from(data, "base64"));
  console.log("SCREENSHOT", path);
}
async function awaitClass(name) {
  for (let i=0;i<45;i++) {
    if (await evaluate('document.body?.classList.contains("'+name+'")')) return;
    await delay(300);
  }
  throw new Error("Page motion script did not initialize: "+name);
}
try {
  let port=0;
  for (let i=0; i<100 && !port; i++) {
    try {
      port = Number((await fs.readFile(join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0]);
    } catch { await delay(100); }
    if (chrome.exitCode !== null) throw new Error("Chrome exited");
  }
  if (!port) throw new Error("Chrome debugger unavailable");
  let target;
  for (let i=0;i<40 && !target;i++) {
    try {
      const targets = await (await fetch("http://127.0.0.1:"+port+"/json")).json();
      target = targets.find(x=>x.type==="page");
    } catch { await delay(100); }
  }
  if (!target) throw new Error("Chrome tab unavailable");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{
    ws.addEventListener("open",resolve,{once:true});
    ws.addEventListener("error",reject,{once:true});
  });
  ws.addEventListener("message", (event) => {
    const msg=JSON.parse(event.data);
    if (pending.has(msg.id)) {
      const call=pending.get(msg.id);
      clearTimeout(call.timeout);
      pending.delete(msg.id);
      if (msg.error) call.reject(new Error(JSON.stringify(msg.error)));
      else call.resolve(msg.result);
    }
    if (msg.method==="Runtime.exceptionThrown") errors.push(msg.params?.exceptionDetails?.text||"unknown");
  });
  await send("Page.enable"); await send("Runtime.enable");
  await awaitClass("motion-home");
  let state = await evaluate('({body:document.body.className,cards:document.querySelectorAll(".summary-card").length,canvas:document.querySelectorAll(".motion-field").length,bar:document.querySelectorAll(".motion-progress").length,overflow:document.documentElement.scrollWidth-innerWidth})');
  console.log("HOME",JSON.stringify(state));
  console.log("PAGE",JSON.stringify(await evaluate('({ready:document.readyState,scripts:[...document.scripts].map(s=>s.src),resources:performance.getEntriesByType("resource").map(x=>x.name).filter(x=>x.includes("motion"))})')));
  check(state.body.includes("motion-home"),"Motion initialized on home");
  check(state.cards===4,"Four original project cards preserved");
  check(state.canvas===1 && state.bar===1,"Ambient field and progress created once");
  check(state.overflow<2,"No desktop horizontal overflow");
  await snap("desktop.png");

  await evaluate('window.scrollTo({top:document.documentElement.scrollHeight,behavior:"instant"}); true');
  await delay(1000);
  state=await evaluate('({y:scrollY,visible:document.querySelectorAll(".summary-card.motion-visible").length,progress:document.querySelector(".motion-progress")?.style.transform})');
  console.log("SCROLL",JSON.stringify(state));
  check(state.y>50 && state.visible>=2,"Scroll reveal exposes cards");
  check(state.progress?.startsWith("scaleX("),"Progress indicator updates");

  await evaluate('document.querySelector(".summary-card").click(); true');
  await awaitClass("motion-detail");
  state=await evaluate('({url:location.href,detail:!!document.querySelector(".detail-page"),sections:document.querySelectorAll(".detail-section").length,bar:document.querySelectorAll(".motion-progress").length})');
  console.log("DETAIL",JSON.stringify(state));
  check(state.url.endsWith("project1.html") && state.detail,"Card navigates to original project detail");
  check(state.sections>=2 && state.bar===1,"Detail content and animation present");
  await snap("detail.png");
  // Validate every original detail page and the shared motion layer.
  for (let number=2;number<=4;number++) {
    const filename="project"+number+".html";
    await send("Page.navigate",{url:new URL(filename,home).href});
    for (let wait=0;wait<40;wait++) {
      const ready=await evaluate('(location.pathname.endsWith("'+filename+'") && document.body?.classList.contains("motion-detail"))');
      if (ready) break;
      await delay(300);
    }
    const page=await evaluate('({url:location.href,detail:!!document.querySelector(".detail-page"),sections:document.querySelectorAll(".detail-section").length,title:document.querySelector("h1")?.textContent,bar:document.querySelectorAll(".motion-progress").length})');
    check(page.url.endsWith(filename) && page.detail && page.sections>0 && page.bar===1 && !!page.title,"Project "+number+" detail retains content and motion");
  }
  // Verify the existing back button, not only direct navigation.
  await evaluate('document.querySelector(".top-app-bar .icon-btn")?.click(); true');
  await awaitClass("motion-home");
  check((await evaluate('location.href')).endsWith("index.html"),"Detail back button returns home");


  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send("Page.navigate",{url:home}); await awaitClass("motion-home");
  state=await evaluate('({w:innerWidth,sw:document.documentElement.scrollWidth,cards:document.querySelectorAll(".summary-card").length,canvas:document.querySelectorAll(".motion-field").length})');
  console.log("MOBILE",JSON.stringify(state));
  check(state.w===390 && state.sw-state.w<2,"Mobile has no horizontal overflow");
  check(state.cards===4 && state.canvas===1,"Mobile content and animation present");
  await snap("mobile.png");

  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await send("Page.navigate",{url:home}); await awaitClass("motion-reduced");
  state=await evaluate('({body:document.body.className,opacity:getComputedStyle(document.querySelector(".summary-card")).opacity,canvas:document.querySelectorAll(".motion-field").length})');
  console.log("REDUCED",JSON.stringify(state));
  check(state.body.includes("motion-reduced") && state.canvas===0,"Reduced motion disables animated field");
  check(state.opacity==="1","Reduced motion keeps cards visible");
  check(errors.length===0,"No JavaScript runtime exceptions");
  console.log("SMOKE_COMPLETE",output);
} finally {
  try { ws?.close(); } catch {}
  try { chrome.kill(); } catch {}
  await delay(100);
  await fs.rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:150}).catch(()=>{});
}
