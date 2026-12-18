// Tests for element-filter.html. Run from the repo root: node tests/run-tests.js   (no npm packages needed)
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "element-filter.html"), "utf8");
const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join("\n");
const sleep = ms => new Promise(r => setTimeout(r, ms));
let count = 0;
const ok = (c, name) => { assert.ok(c, name); count++; };

// ---- Minimal DOM ----------------------------------------------------------
function makeNode(tag) {
  const n = {
    tagName: String(tag || "div").toUpperCase(), children: [], textContent: "", innerHTML: "", className: "",
    value: "", disabled: false, selected: false, on: {}, style: {},
    classList: { set: new Set(), toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); }, contains(c) { return this.set.has(c); } },
    addEventListener(e, f) { this.on[e] = f; },
    appendChild(c) { this.children.push(c); if (c.tagName === "OPTION" && c.selected) this.value = c.value; else if (this.tagName === "SELECT" && this.children.length === 1) this.value = c.value; return c; },
    replaceChildren(...c) { this.children = c.flatMap(x => x.tagName === "#FRAG" ? x.children : [x]); this.innerHTML = ""; },
    querySelectorAll(sel) {
      const tags = sel.split(",").map(s => s.trim().toUpperCase()), out = [];
      const walk = x => x.children.forEach(c => { if (tags.includes(c.tagName)) out.push(c); walk(c); });
      walk(this); return out;
    },
    text() { return this.textContent + this.children.map(c => c.text()).join(" "); }
  };
  return n;
}

// ---- Test data ------------------------------------------------------------
function element(number, o = {}) {
  return { properties: [{ name: "ABD - ELEMENT", properties: Object.entries({
    "01. Name": o.name || "WAND", "02a. Number": number, "03a. Material": o.material || "C30/37",
    "04a. Type": o.type || "Prefab", "05b. Length": o.length != null ? o.length : 3000,
    "08. Weight": 111, "08b. Weight assembly": 7500 }).map(([name, value]) => ({ name, value })) }] };
}

function start({ models, objects = {}, selection = [], permission = "t".repeat(60), files = [] } = {}) {
  models = models || [{ id: "m1", name: "VAJA (Aalst) - model Deblaere", objects }];
  const nodes = {}, calls = [], windows = [];
  const node = id => nodes[id] = nodes[id] || makeNode("div");
  const byModel = Object.fromEntries(models.map(m => [m.id, m.objects || {}]));
  let sel = selection;
  const API = {
    extension: { requestPermission: async () => permission },
    project: { getProject: async () => ({ id: "p1", name: "P", location: "europe" }) },
    viewer: {
      getModels: async () => models.map(m => ({ id: m.id, versionId: m.id, name: m.name })),
      getObjects: async () => models.map(m => ({ modelId: m.id, objects: Object.keys(m.objects || {}).map(id => ({ id: +id })) })),
      getObjectProperties: async (m, ids) => { calls.push(["props", m, ids.length]); return ids.map(id => ({ id, ...byModel[m][id] })); },
      getSelection: async () => sel,
      setSelection: async (s) => { calls.push(["setSelection", s]); sel = s.modelObjectIds; },
      isolateEntities: async (e) => { calls.push(["isolate", e]); },
      setCamera: async () => {},
      setObjectState: async (s, st) => { calls.push(["state", s, st]); },
      removeSectionBox: async () => { calls.push(["removeBox"]); },
      addSectionBox: async (b) => { calls.push(["addBox", b]); },
      getObjectBoundingBoxes: async (m, ids) => ids.map(id => ({ id, boundingBox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 0.2, z: 3 } } }))
    } };
  const tree = { p1: { rootId: "root" }, root: [{ id: "f1", type: "FOLDER", name: "04. PREFAB&LEVERANCIERS" }],
    f1: [{ id: "f2", type: "FOLDER", name: "01. DEBLAERE - Stuktekeningen" }], f2: files };
  const fetch = async (url) => {
    const m = url.match(/\/(projects|folders)\/([^/?]+)/);
    return { ok: true, status: 200, json: async () => tree[m[2]] || [] };
  };
  const window = { parent: {}, open: () => { const w = { closed: false, location: {}, document: { write() {} }, close() { this.closed = true; } }; windows.push(w); return w; } };
  const ctx = vm.createContext({ console: { error() {}, warn() {}, log: console.log }, setTimeout, clearTimeout, fetch, window,
    document: { getElementById: node, createElement: makeNode, createDocumentFragment: () => makeNode("#frag") },
    TrimbleConnectWorkspace: { connect: async (p, f) => API } });
  vm.runInContext(code, ctx);
  return { node, calls, windows, run: s => vm.runInContext(s, ctx), ef: () => ctx.window.ElementFilter };
}

(async () => {
  // ---- Files ----
  const m = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  ok(["title", "url", "icon"].every(k => m[k]) && /^https:\/\/abdtimo\.github\.io\//.test(m.url) && /^https:\/\/abdtimo\.github\.io\//.test(m.icon), "manifest URLs absolute and lower case");
  ok(m.url.endsWith("/element-filter.html") && m.icon.endsWith("/element-filter-icon.svg"), "manifest points to element-filter");
  ok(fs.existsSync(path.join(root, "element-filter-icon.svg")), "icon file exists");
  ok(m.title === "Element filter" && /<title>Element filter<\/title>/.test(html) && /<h1>Element filter<\/h1>/.test(html), "title is Element filter");
  ok(JSON.stringify(m.extensionType) === '["3dviewer"]', "extensionType");
  ok(!/OPEN_DRAWING_IN|downloadurl/.test(html), "drawing has no browser/download mode");

  // ---- Pure logic ----
  const x = start(); await sleep(20);
  ok(x.run('normName("02a. Number") === normName("02A NUMBER")'), "names are normalised");
  ok(x.run('isExcluded("ANKERHULS 12") && isExcluded("Anker-huls") && !isExcluded("WAND W4.12") && !isExcluded(null)'), "exclude list");
  ok(x.run('isOwnModel("VAJA (Aalst) - model Deblaere") && isOwnModel("PULSE_DEBLAERE.ifc") && !isOwnModel("Architect") && !isOwnModel(undefined)'), "DEBLAERE model filter");
  const vm1 = (rule, v) => x.run("valueMatches(activeRules([" + JSON.stringify(rule) + "])[0], " + JSON.stringify(v) + ")");
  ok(vm1({ uda: "02a. Number", match: "full", value: " w4.12 " }, "W4.12"), "full: case and spaces ignored");
  ok(!vm1({ uda: "02a. Number", match: "full", value: "W4.1" }, "W4.12"), "full: no partial match");
  ok(vm1({ uda: "02a. Number", match: "contains", value: "4.1" }, "W4.12"), "contains: partial match");
  ok(vm1({ uda: "05b. Length", match: "full", value: "3000" }, 3000.0001) && vm1({ uda: "05b. Length", match: "full", value: "3000,5" }, "3000.50"), "full: numbers compared to 2 decimals");
  ok(!vm1({ uda: "05b. Length", match: "full", value: "3000" }, 3001) && !vm1({ uda: "02a. Number", match: "full", value: "W1" }, null), "full: other number or missing value does not match");
  ok(x.run('activeRules([{uda:"01. Name",value:"  "},{uda:"03a. Material",value:"C30"}]).length') === 1, "empty filters are ignored");
  const both = '[{uda:"03a. Material",match:"full",value:"c30/37"},{uda:"04a. Type",match:"contains",value:"pref"}]';
  ok(x.run("elementMatches(activeRules(" + both + "), {'03amaterial':['C30/37'], '04atype':['Prefab']})"), "AND: all filters match");
  ok(!x.run("elementMatches(activeRules(" + both + "), {'03amaterial':['C30/37'], '04atype':['In situ']})"), "AND: one filter fails");
  ok(!x.run("elementMatches([], {})"), "no filters, no match");
  const files = '[{name:"PULSE_W4.12.pdf",modifiedOn:"2026-01-01"},{name:"PULSE_W4.120.pdf"},{name:"PULSE_W4.12.1.pdf"},{name:"W4.12 rev B.pdf",modifiedOn:"2026-05-01"}]';
  ok(x.run("drawingMatches(" + files + ', "W4.12").map(f=>f.name).join()') === "W4.12 rev B.pdf,PULSE_W4.12.pdf", "drawing match, newest first");

  // ---- Search in the viewer ----
  const own = { 1: element("W4.12"), 2: element("A1", { name: "ANKERHULS 12" }) };
  for (let i = 3; i <= 260; i++) own[i] = element("W" + i, { material: i % 2 ? "C30/37" : "S235", length: i });
  const other = { 1: element("W4.12") };
  const models = [{ id: "m1", name: "VAJA (Aalst) - model Deblaere", objects: own }, { id: "m2", name: "Architect model", objects: other }];
  const s = start({ models }); await sleep(20);
  ok(s.node("rules").children.length === 1 && s.node("rules").querySelectorAll("select")[0].value === "02a. Number", "starts with one Number filter");
  ok(s.node("rules").querySelectorAll("button")[0].disabled, "last filter cannot be removed");
  await s.ef().search("select");
  ok(/Fill in at least one filter/.test(s.node("status").textContent), "message when all filters are empty");
  s.ef().rules[0].value = "w4.12";
  await s.ef().search("select");
  const props = s.calls.filter(c => c[0] === "props");
  ok(props.every(c => c[1] === "m1") && props.slice(0, 2).map(c => c[2]).join() === "250,10", "only DEBLAERE models, read in chunks of 250");
  const setSel = s.calls.filter(c => c[0] === "setSelection").at(-1)[1].modelObjectIds;
  ok(setSel.length === 1 && setSel[0].modelId === "m1" && setSel[0].objectRuntimeIds.join() === "1", "Number filter selects W4.12 in the DEBLAERE model only");
  ok(!s.calls.some(c => c[0] === "isolate") && /1 element selected/.test(s.node("status").textContent), "Select does not isolate");
  await sleep(5);
  const info = s.node("info").text();
  ok(info.includes("W4.12") && info.includes("7500.00") && !info.includes("111"), "info panel shows number and 08b weight");

  s.node("add").on.click();
  ok(s.ef().rules.length === 2 && s.node("rules").children.length === 2, "Add filter adds a row");
  ok(!s.node("rules").querySelectorAll("button")[0].disabled, "with two filters a filter can be removed");
  Object.assign(s.ef().rules[0], { uda: "03a. Material", match: "full", value: "C30/37" });
  Object.assign(s.ef().rules[1], { uda: "05b. Length", match: "full", value: "15" });
  await s.ef().search("isolate");
  const iso = s.calls.filter(c => c[0] === "isolate").at(-1)[1];
  ok(iso.length === 1 && iso[0].entityIds.join() === "15", "two filters (AND) isolate the right element");
  Object.assign(s.ef().rules[1], { value: "16" });
  await s.ef().search("select");
  ok(/No element with Material = C30\/37 and Length \(mm\) = 16/.test(s.node("status").textContent), "message when nothing matches");
  s.node("rules").querySelectorAll("button")[1].on.click();
  ok(s.ef().rules.length === 1, "remove a filter");

  const noAttr = { 1: { properties: [{ name: "X", properties: [{ name: "01. Name", value: "WAND" }] }] } };
  const a = start({ objects: noAttr }); await sleep(20);
  a.ef().rules[0].value = "W1"; await a.ef().search("select");
  ok(/attribute “02a. Number”/.test(a.node("status").textContent), "message when the attribute is missing");
  const n = start({ models: [{ id: "q", name: "Architect", objects: other }] }); await sleep(20);
  n.ef().rules[0].value = "W4.12"; await n.ef().search("select");
  ok(/No DEBLAERE model loaded/.test(n.node("status").textContent), "message when no DEBLAERE model is loaded");

  // ---- Clip box and Show all ----
  const c = start({ objects: own, selection: [{ modelId: "m1", objectRuntimeIds: [1] }] }); await sleep(20);
  await c.node("clip").on.click();
  const box = c.calls.find(x => x[0] === "addBox")[1];
  ok(box.sizeX === 1000 + 4000 && box.sizeZ === 3000 + 4000, "clip box in mm with 2000 mm margin");
  await c.ef().showAll();
  ok(c.calls.filter(x => x[0] === "removeBox").length === 2 && c.calls.some(x => x[0] === "state" && x[2].visible === true), "Show all removes the clip box and shows everything");

  // ---- Drawing (PDF) ----
  const dfiles = [{ id: "d1", versionId: "v1", type: "FILE", name: "PULSE_W4.12.pdf", modifiedOn: "2026-02-01" }];
  const d = start({ objects: own, selection: [{ modelId: "m1", objectRuntimeIds: [1] }], files: dfiles }); await sleep(20);
  await d.ef().openDrawing();
  ok(d.windows[0].location.href === "https://web.connect.trimble.com/projects/p1/viewer/2D?id=d1&version=v1&type=revisions&etag=v1", "drawing opens in the Trimble Connect 2D viewer in a new tab");
  const e = start({ objects: own, selection: [{ modelId: "m1", objectRuntimeIds: [1] }], files: [] }); await sleep(20);
  await e.ef().openDrawing();
  ok(/No drawing found for W4.12/.test(e.node("status").textContent) && e.windows[0].closed, "no drawing: message and empty tab closed");
  const f = start({ objects: own, selection: [{ modelId: "m1", objectRuntimeIds: [1] }], files: dfiles, permission: "denied" }); await sleep(20);
  await f.ef().openDrawing();
  ok(/denied/.test(f.node("status").textContent), "token denied gives a clear message");
  const g = start({ objects: own, selection: [] }); await sleep(20);
  await g.ef().openDrawing();
  ok(/Select an element first/.test(g.node("status").textContent), "drawing with empty selection");

  console.log("Tests: " + count + "/" + count + " OK"); process.exit(0);
})().catch(e => { console.error("FAILED:", e.message); process.exit(1); });
