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
  return { class: o.cls, properties: [{ name: "ABD - ELEMENT", properties: Object.entries({
    "01. Name": o.name || "WAND", "02a. Number": number, "03a. Material": o.material || "C30/37",
    "04a. Type": o.type || "Prefab", "05b. Length": o.length != null ? o.length : 3000,
    "08. Weight": 111, "08b. Weight assembly": 7500, ...(o.floor !== undefined ? { "Verdieping": o.floor } : {}), ...(o.slab !== undefined ? { "Verdieping2": o.slab } : {}) }).map(([name, value]) => ({ name, value })) }] };
}

function rebar(number, o = {}) {
  return { properties: [{ name: "ABD - STAVEN - REBARS", properties: Object.entries({
    "01. Name": o.name || "STAAF", "02. Steel grade": "BE500S", "03. Diameter Ø": o.dia || 12, "04. HH distance": 150, "05a. Number": number,
    "06. Dimension 1": 2500, "13. Weight": 1.234, "15. Concrete element": o.el || "W4.12", ...(o.floor !== undefined ? { "Verdieping": o.floor } : {}), ...(o.slab !== undefined ? { "Verdieping2": o.slab } : {}) }).map(([name, value]) => ({ name, value })) }] };
}
function mesh(number, o = {}) {
  return { properties: [{ name: "ABD - NETTEN - MESH", properties: Object.entries({
    "01. Name": o.name || "NET", "02. Steel grade": "BE500S", "03. Diameter Ø": 8, "04. Number mesh": number,
    "05a. Dimension 1": 3600, "07. Weight": 25.5, "08. Concrete element": o.el || "V1.01", ...(o.floor !== undefined ? { "Verdieping": o.floor } : {}), ...(o.slab !== undefined ? { "Verdieping2": o.slab } : {}) }).map(([name, value]) => ({ name, value })) }] };
}

function start({ models, objects = {}, selection = [], permission = "t".repeat(60), files = [], children = {}, childrenAny = {}, childrenError = false } = {}) {
  models = models || [{ id: "m1", name: "VAJA (Aalst) - model Deblaere", objects }];
  const nodes = {}, calls = [], windows = [];
  const node = id => nodes[id] = nodes[id] || makeNode("div");
  let sel = selection;
  const API = {
    extension: { requestPermission: async () => permission },
    project: { getProject: async () => ({ id: "p1", name: "P", location: "europe" }) },
    viewer: {
      getModels: async () => models.map(m => ({ id: m.id, versionId: m.id, name: m.name })),
      getObjects: async () => models.map(m => ({ modelId: m.id, objects: Object.keys(m.objects || {}).map(id => ({ id: +id })) })),
      getObjectProperties: async (m, ids) => { calls.push(["props", m, ids.length]); const objs = (models.find(x => x.id === m) || {}).objects || {}; return ids.map(id => ({ id, ...objs[id] })); },
      getSelection: async () => sel,
      setSelection: async (s) => { calls.push(["setSelection", s]); sel = s.modelObjectIds; },
      isolateEntities: async (e) => { calls.push(["isolate", e]); },
      setCamera: async () => { calls.push(["camera"]); },
      getHierarchyChildren: async (m, ids, type, rec) => {
        calls.push(["children", m, ids.slice(), type, rec]);
        if (childrenError) throw new Error("not supported");
        const map = type === 4 ? children : type === undefined ? childrenAny : {};
        return ids.flatMap(id => (map[id] || []).map(k => ({ id: k, fileId: "f", name: "bar" })));
      },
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
  ok(x.run("elementMatches(activeRules(" + both + "), {'el:03amaterial':['C30/37'], 'el:04atype':['Prefab']})"), "AND: all filters match");
  ok(!x.run("elementMatches(activeRules(" + both + "), {'el:03amaterial':['C30/37'], 'el:04atype':['In situ']})"), "AND: one filter fails");
  ok(!x.run("elementMatches([], {})"), "no filters, no match");
  const files = '[{name:"PULSE_W4.12.pdf",modifiedOn:"2026-01-01"},{name:"PULSE_W4.120.pdf"},{name:"PULSE_W4.12.1.pdf"},{name:"W4.12 rev B.pdf",modifiedOn:"2026-05-01"}]';
  ok(x.run("drawingMatches(" + files + ', "W4.12").map(f=>f.name).join()') === "W4.12 rev B.pdf,PULSE_W4.12.pdf", "drawing match, newest first");

  ok(x.run('isAssembly("IFCELEMENTASSEMBLY") && isAssembly("IfcElementAssembly") && !isAssembly("IfcWall") && !isAssembly(undefined)'), "assembly class recognised");
  const pa = '[{id:1,cls:"IfcElementAssembly",number:"W4.12"},{id:2,cls:"IfcWall",number:"w4.12 "},{id:3,cls:"IfcBuildingElementProxy",number:"W4.12"},{id:4,cls:"IfcWall",number:"W5"},{id:5,cls:"IfcReinforcingBar"}]';
  ok(x.run("preferAssemblies(" + pa + ").map(h=>h.id).join()") === "1,4,5", "parts of a found assembly are dropped, other objects stay");
  ok(x.run('preferAssemblies([{id:2,cls:"IfcWall",number:"W4.12"},{id:3,cls:"IfcWall",number:"W4.12"}]).length') === 2, "without assembly all parts stay");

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
  ok(info.includes("Length (mm)") && info.includes("3000.00") && info.includes("Top Level"), "info panel still shows all element fields (also those no longer in the filter list)");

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
  ok(/Nothing found with Material = C30\/37 and Length \(mm\) = 16/.test(s.node("status").textContent), "message when nothing matches");
  s.node("rules").querySelectorAll("button")[1].on.click();
  ok(s.ef().rules.length === 1, "remove a filter");

  const noAttr = { 1: { properties: [{ name: "X", properties: [{ name: "01. Name", value: "WAND" }] }] } };
  const a = start({ objects: noAttr }); await sleep(20);
  a.ef().rules[0].value = "W1"; await a.ef().search("select");
  ok(/attribute “02a. Number”/.test(a.node("status").textContent), "message when the attribute is missing");
  const n = start({ models: [{ id: "q", name: "Architect", objects: other }] }); await sleep(20);
  n.ef().rules[0].value = "W4.12"; await n.ef().search("select");
  ok(/No DEBLAERE model loaded/.test(n.node("status").textContent), "message when no DEBLAERE model is loaded");

  // ---- Reinforcement (rebars and meshes) ----
  ok(x.run('setKind("ABD - STAVEN - REBARS") === "rebar" && setKind("abd-netten-mesh") === "mesh" && setKind("ABD - ELEMENT") === "el" && setKind(undefined) === "el"'), "property set kind");
  ok(x.run('ruleKeys("reinf-number").join()') === "rebar:05anumber,mesh:04numbermesh" && x.run('ruleKeys("02a. Number").join()') === "el:02anumber", "rule keys per filter choice");
  const reo = { 1: element("W4.12"), 2: rebar("12", { name: "BEUGEL" }), 3: rebar("120"), 4: mesh("12", { name: "NET K10" }), 5: mesh("7"),
                6: element("STAAF-ELEMENT", { name: "STAAF" }) };
  const r = start({ objects: reo }); await sleep(20);
  const uda0 = r.node("rules").querySelectorAll("select")[0];
  ok(uda0.children.length === 2 && uda0.children[1].label === "Reinforcement" && uda0.children[1].children.length === 2, "dropdown has an Element and a Reinforcement group");
  ok(uda0.children[0].children.map(o => o.textContent).join() === "Name,Number,Material,Type,Information", "Element filter choices: only Name, Number, Material, Type, Information");
  ok(uda0.children[1].children.map(o => o.textContent).join() === "Rebar or mesh – Name,Rebar or mesh – Number", "Reinforcement filter choices: only Rebar or mesh – Name / Number");
  const pick = async (rules, mode = "select") => {
    r.ef().rules.splice(0, r.ef().rules.length, ...rules);
    const before = r.calls.length;
    await r.ef().search(mode);
    const last = r.calls.slice(before).filter(c => c[0] === "setSelection").at(-1);
    return last ? last[1].modelObjectIds.flatMap(m => m.objectRuntimeIds).join() : "";
  };
  ok(await pick([{ uda: "reinf-number", match: "full", value: "120" }]) === "3", "Rebar or mesh – Number 120: not 12");
  ok(/1 reinforcement object selected/.test(r.node("status").textContent), "status says reinforcement object");
  ok(await pick([{ uda: "reinf-number", match: "full", value: "12" }]) === "2,4", "Rebar or mesh – Number finds both");
  ok(await pick([{ uda: "reinf-number", match: "full", value: "7" }]) === "5", "Rebar or mesh – Number finds a mesh");
  ok(await pick([{ uda: "reinf-name", match: "contains", value: "k10" }]) === "4", "Rebar or mesh – Name contains");
  ok(await pick([{ uda: "reinf-name", match: "full", value: "staaf" }]) === "3", "Rebar or mesh – Name does not hit an element named STAAF");
  ok(await pick([{ uda: "01. Name", match: "full", value: "staaf" }]) === "6", "element Name filter does not hit rebars");
  ok(await pick([{ uda: "reinf-number", match: "full", value: "12" }, { uda: "03a. Material", match: "full", value: "C30/37" }]) === "", "element and rebar rule together: nothing selected");
  ok(/Nothing found with Rebar or mesh – Number = 12 and Material = C30\/37/.test(r.node("status").textContent), "message when element and rebar rule do not match the same object");
  await pick([{ uda: "reinf-name", match: "full", value: "beugel" }]); await sleep(5);
  const rinfo = r.node("info").text();
  ok(rinfo.includes("Rebar") && rinfo.includes("BEUGEL") && rinfo.includes("W4.12") && rinfo.includes("1.23"), "info panel shows rebar fields");
  const rlabels = r.node("info").querySelectorAll("td").filter(td => td.className === "k").map(td => td.textContent);
  ok(rlabels.join() === "Name,Number,Diameter (mm),HH distance (mm),Dimension 1 (mm),Concrete element,Weight (kg)", "rebar info: no Steel grade, HH distance after Diameter, Dimension 1 after HH distance");
  ok(!rinfo.includes("BE500S") && rinfo.includes("150.00") && rinfo.includes("2500.00"), "rebar info shows HH distance and Dimension 1 values");
  await pick([{ uda: "reinf-number", match: "full", value: "7" }]); await sleep(5);
  ok(r.node("info").text().includes("Mesh") && r.node("info").text().includes("25.50"), "info panel shows mesh fields");
  const mlabels = r.node("info").querySelectorAll("td").filter(td => td.className === "k").map(td => td.textContent);
  ok(mlabels.join() === "Name,Number,Diameter (mm),Dimension 1 (mm),Concrete element,Weight (kg)" && r.node("info").text().includes("3600.00"), "mesh info: Dimension 1 (05a), no HH distance, no Steel grade");
  const nr = start({ objects: { 1: element("W4.12") } }); await sleep(20);
  nr.ef().rules[0].uda = "reinf-number"; nr.ef().rules[0].value = "1"; await nr.ef().search("select");
  ok(/attribute “Rebar or mesh – Number”.*standard - nowap/.test(nr.node("status").textContent), "message when the model has no reinforcement");
  const nd = start({ objects: reo, selection: [{ modelId: "m1", objectRuntimeIds: [2] }], files: [] }); await sleep(20);
  await nd.ef().openDrawing();
  ok(/No drawing found for W4.12 \(concrete element of the selected rebar\/mesh\)/.test(nd.node("status").textContent) && nd.windows[0].closed, "rebar: no drawing of its concrete element gives a message");
  const rfiles = [{ id: "d1", versionId: "v1", type: "FILE", name: "PULSE_W4.12.pdf", modifiedOn: "2026-02-01" },
                  { id: "d2", versionId: "v2", type: "FILE", name: "PULSE_V1.01.pdf", modifiedOn: "2026-02-01" }];
  const rd = start({ objects: reo, selection: [{ modelId: "m1", objectRuntimeIds: [2] }], files: rfiles }); await sleep(20);
  await rd.ef().openDrawing();
  ok(/id=d1&/.test(rd.windows[0].location.href) && /Opened PULSE_W4.12.pdf \(concrete element/.test(rd.node("status").textContent), "rebar opens the drawing of its concrete element");
  const md = start({ objects: reo, selection: [{ modelId: "m1", objectRuntimeIds: [5] }], files: rfiles }); await sleep(20);
  await md.ef().openDrawing();
  ok(/id=d2&/.test(md.windows[0].location.href), "mesh opens the drawing of its concrete element (08. Concrete element)");
  const ua = start({ objects: { 1: rebar("3", { el: " " }) }, selection: [{ modelId: "m1", objectRuntimeIds: [1] }], files: rfiles }); await sleep(20);
  await ua.ef().openDrawing();
  ok(/not assigned to a concrete element/.test(ua.node("status").textContent) && ua.windows[0].closed, "rebar without concrete element gives a message");

  // ---- Floors ----
  ok(x.run('floorKey(" kelder -1 ") === "KELDER-1" && floorKey("Fundering") === "FUND" && floorKey("v+1") === "V+1" && floorKey(null) === "" && floorKey("  ") === ""'), "floor key: spaces, capitals and other spellings");
  ok(x.run('floorLabel("KELDER-1", "kelder -1") === "KELDER-1" && floorLabel("", "") === "" && floorLabel("ZOLDER", " Zolder ") === "Zolder"'), "floor label");
  ok(x.run('sortFloors(["DAK","V+10","V+1","ZOLDER","FUND","KELDER-1","V+0"]).join()') === "FUND,KELDER-1,V+0,V+1,DAK,V+10,ZOLDER", "floor order: table first, others alphabetically");
  const fl = { 1: element("W1.01", { floor: "V+1" }), 2: element("W1.02", { floor: "v +1" }), 3: element("W2.01", { floor: "V+2" }),
               4: element("F.01", { floor: "FUNDERING" }), 5: element("K.01", { floor: "KELDER -1" }), 6: element("X.01", { floor: "" }),
               7: rebar("12", { floor: "V+2" }), 8: element("W2.02", { floor: "V+2", material: "S235" }),
               10: rebar("13", { el: "W2.01", floor: "" }), 11: mesh("M1", { el: "W1.01", floor: "V+2" }), 12: rebar("14", { el: "X9.99", floor: "" }) };
  const fm = [{ id: "m1", name: "VAJA - model Deblaere", objects: fl }, { id: "m2", name: "Architect", objects: { 1: element("W1.01", { floor: "V+1" }) } }];
  const F = start({ models: fm }); await sleep(30);
  const fopts = () => F.node("floor").children.map(o => o.textContent).join(" | ");
  ok(fopts() === "Entire model | FUND | KELDER-1 | V+1 | V+2", "floor list: only floors in the model, merged spellings, in order, no counts, no empty floor");
  ok(F.node("floor").value === "__all__" && F.ef().floorSel() === null, "floor list starts on Entire model");
  ok(F.calls.filter(c => c[0] === "props").every(c => c[1] === "m1"), "floors only read from DEBLAERE models");
  await F.ef().chooseFloor("f:V+2");
  let fiso = F.calls.filter(c => c[0] === "isolate").at(-1)[1];
  ok(fiso.length === 1 && fiso[0].modelId === "m1" && fiso[0].entityIds.join() === "3,7,8,10", "choosing a floor isolates its elements, rebars included");
  ok(F.node("floor").value === "f:V+2" && /Floor V\+2 shown\./.test(F.node("status").textContent) && !/\d+ object/.test(F.node("status").textContent.replace(/ \[debug:.*\]$/, "")), "floor stays chosen and status says so, without a count");
  F.ef().rules[0].value = "W2.01"; await F.ef().search("select");
  ok(F.calls.filter(c => c[0] === "setSelection").at(-1)[1].modelObjectIds[0].objectRuntimeIds.join() === "3" && /selected on floor V\+2/.test(F.node("status").textContent), "filter on the chosen floor finds the element");
  F.ef().rules[0].value = "W1.01"; await F.ef().search("select");
  ok(/Nothing found with Number = W1.01 on floor V\+2/.test(F.node("status").textContent), "filter does not find elements of another floor");
  Object.assign(F.ef().rules[0], { uda: "03a. Material", value: "S235" }); await F.ef().search("isolate");
  fiso = F.calls.filter(c => c[0] === "isolate").at(-1)[1];
  ok(fiso[0].entityIds.join() === "8", "Isolate with a floor only isolates matches on that floor");
  await F.ef().chooseFloor("f:V+1");
  ok(F.calls.filter(c => c[0] === "isolate").at(-1)[1][0].entityIds.join() === "1,2,11", "rebar or mesh follows the floor of its concrete element, not its own field");
  ok(!F.calls.some(c => c[0] === "isolate" && c[1][0].entityIds.some(id => id === 6 || id === 12)), "objects with an empty floor are in no floor");
  await F.ef().chooseFloor("f:");
  ok(F.ef().floorSel() === null && /Floor not found/.test(F.node("status").textContent), "an empty floor cannot be chosen");
  F.ef().rules[0].value = "13"; F.ef().rules[0].uda = "reinf-number";
  await F.ef().chooseFloor("f:V+2"); await F.ef().search("select");
  ok(F.calls.filter(c => c[0] === "setSelection").at(-1)[1].modelObjectIds[0].objectRuntimeIds.join() === "10", "rebar filter on a floor finds the rebar of an element on that floor");
  F.ef().rules[0].uda = "02a. Number";
  await F.ef().chooseFloor("__all__");
  ok(F.ef().floorSel() === null && F.calls.at(-1)[0] !== "isolate" && F.calls.some(c => c[0] === "state" && c[2].visible === true) && /Entire model shown/.test(F.node("status").textContent), "Entire model shows everything again");
  Object.assign(F.ef().rules[0], { uda: "02a. Number", value: "W1.01" }); await F.ef().search("select");
  ok(/1 element selected\./.test(F.node("status").textContent), "Entire model: filter searches all floors");
  await F.ef().chooseFloor("f:FUND"); await F.ef().showAll();
  ok(F.ef().floorSel() === null && F.node("floor").value === "__all__", "Show all sets the floor back to Entire model");
  fl[9] = element("W3.01", { floor: "V+3" });
  fm.push({ id: "m3", name: "VAJA - model Deblaere deel 2", objects: { 1: element("D.01", { floor: "DAK" }) } });
  await F.node("floor").on.focus(); await sleep(10);
  ok(/\| DAK$/.test(fopts()), "floor list is read again when another DEBLAERE model is loaded");
  await F.node("floorRefresh").on.click(); await sleep(10);
  ok(/\| V\+3 \|/.test(fopts()), "↻ reads the floors again");
  const nf = start({ objects: { 1: element("W1") } }); await sleep(20);
  ok(nf.node("floor").children.length === 1 && /Attribute “Verdieping” not found/.test(nf.node("status").textContent), "message when the IFC has no Verdieping field");
  const ne = start({ objects: { 1: element("W1", { floor: " " }) } }); await sleep(20);
  ok(ne.node("floor").children.length === 1 && /is empty for all objects/.test(ne.node("status").textContent), "message when the Verdieping field is empty everywhere");
  const nm = start({ models: [{ id: "q", name: "Architect", objects: {} }] }); await sleep(20);
  ok(/Load a DEBLAERE model and press ↻/.test(nm.node("status").textContent) && !/err/.test(nm.node("status").className), "no DEBLAERE model at start: calm hint, no error");

  // ---- Floor slab (Verdieping2 = PLAAT / AFDEK) ----
  ok(x.run('isSlab("PLAAT") && isSlab(" afdek ") && !isSlab("") && !isSlab(null) && !isSlab("PLAATS")'), "slab values PLAAT and AFDEK");
  const sl = { 1: element("W0.01", { floor: "V+0", slab: "" }), 2: element("P0.01", { floor: "V+0", slab: "AFDEK" }),
               3: element("W1.02", { floor: "V+1" , slab: "" }), 4: element("P1.01", { floor: "V+1", slab: "plaat " }),
               5: mesh("M1", { el: "P1.01", floor: "", slab: "" }), 6: rebar("7", { el: "W1.02", floor: "V+1", slab: "PLAAT" }),
               7: element("K.01", { floor: "KELDER -1", slab: "AFDEK" }), 8: rebar("8", { el: "X9", floor: "V+1", slab: "AFDEK" }),
               9: element("Z.01", { floor: "ZOLDER", slab: "" }) };
  const S = start({ objects: sl }); await sleep(30);
  const lastIso = () => S.calls.filter(c => c[0] === "isolate").at(-1)[1].flatMap(e => e.entityIds).sort((a, b) => a - b).join();
  ok(S.node("slabMode").disabled && S.node("showBelow").disabled, "slab options off with Entire model");
  ok(S.run('floorBelow(new Map([["V+1",1],["V+0",1],["KELDER-1",1],["ZOLDER",1]]), "V+1")') === "V+0" && S.run('floorBelow(new Map([["V+1",1],["KELDER-1",1]]), "V+1")') === "KELDER-1"
     && S.run('floorBelow(new Map([["V+1",1],["ZOLDER",1]]), "ZOLDER")') === null && S.run('floorBelow(new Map([["V+1",1]]), "V+1")') === null, "floor below: previous floor in the model, none for the lowest or an unknown floor");
  await S.ef().chooseFloor("f:V+1");
  ok(lastIso() === "3,4,5,6,8" && !S.node("slabMode").disabled && !S.node("showBelow").disabled && S.node("showBelowText").textContent === "Slab of floor below (V+0)", "floor V+1 with both options available");
  S.node("slabMode").value = "hide"; const camBefore = S.calls.filter(c => c[0] === "camera").length;
  S.node("slabMode").on.change(); await sleep(10);
  ok(lastIso() === "3,6", "Slab Hide: slab elements and their reinforcement hidden, rebar of a wall stays, unassigned rebar uses its own field");
  ok(S.calls.filter(c => c[0] === "camera").length === camBefore && /without its slab/.test(S.node("status").textContent), "ticking an option does not move the camera");
  S.node("showBelow").value = "show"; S.node("showBelow").on.change(); await sleep(10);
  ok(lastIso() === "2,3,6" && /with the slab of V\+0/.test(S.node("status").textContent), "Show slab of floor below adds the slab of V+0 only");
  S.ef().rules[0].value = "P1.01"; await S.ef().search("select");
  ok(/Nothing found with Number = P1.01 on floor V\+1/.test(S.node("status").textContent), "filter does not find the hidden slab");
  S.ef().rules[0].value = "P0.01"; await S.ef().search("select");
  ok(S.calls.filter(c => c[0] === "setSelection").at(-1)[1].modelObjectIds[0].objectRuntimeIds.join() === "2", "filter finds the shown slab of the floor below");
  S.node("slabMode").value = "only"; S.node("slabMode").on.change(); await sleep(10);
  ok(lastIso() === "2,4,5,8" && /V\+1: only its slab shown, with the slab of V\+0/.test(S.node("status").textContent), "Slab Only (+ floor below): only the slabs with their reinforcement");
  S.node("showBelow").value = "hide"; S.node("showBelow").on.change(); await sleep(10);
  ok(lastIso() === "4,5,8", "Slab Only: only the slab of this floor");
  S.ef().rules[0].value = "W1.02"; await S.ef().search("select");
  ok(/Nothing found/.test(S.node("status").textContent), "Slab Only: filter does not find the walls");
  S.node("showBelow").value = "show";
  S.node("slabMode").value = "show"; S.node("slabMode").on.change(); await sleep(10);
  ok(lastIso() === "2,3,4,5,6,8", "Slab Show shows the slab again");
  await S.ef().chooseFloor("f:V+0");
  ok(lastIso() === "1,2,7" && S.node("showBelow").value === "show", "options stay on another floor; V+0 shows the slab of KELDER-1");
  await S.ef().chooseFloor("f:KELDER-1");
  ok(S.node("showBelow").disabled && S.node("showBelowText").textContent === "Slab of floor below" && lastIso() === "7", "lowest floor: no floor below");
  await S.ef().chooseFloor("f:ZOLDER");
  ok(S.node("showBelow").disabled, "floor outside the floor table: no floor below");
  await S.ef().showAll();
  ok(S.node("slabMode").value === "show" && S.node("showBelow").value === "hide" && S.node("slabMode").disabled, "Show all resets the slab options (this floor Show, floor below Hide)");
  const sx = start({ objects: { 1: element("W1", { floor: "V+1" }), 2: element("W0", { floor: "V+0" }) } }); await sleep(20);
  await sx.ef().chooseFloor("f:V+1");
  ok(sx.node("slabMode").disabled && sx.node("showBelow").disabled, "no Verdieping2 in the IFC: slab options not available");
  await sx.node("floorRefresh").on.click(); await sleep(10);
  ok(/“Verdieping2” is not in the IFC/.test(sx.node("status").textContent), "message when Verdieping2 is missing");
  const so = start({ objects: { 1: element("P", { floor: "V+1", slab: "PLAAT" }) } }); await sleep(20);
  so.node("slabMode").value = "hide"; await so.ef().chooseFloor("f:V+1");
  ok(/Nothing left to show/.test(so.node("status").textContent) && !so.calls.some(c => c[0] === "isolate"), "nothing left to show: message, view unchanged");

  // ---- Phase dropdown (Verdieping2: STRUCTUUR / AFWERKING / PLAAT / AFDEK) ----
  ok(x.run('phaseAllowed("all", "") && phaseAllowed("structure", " structuur ") && phaseAllowed("structure", "PLAAT") && phaseAllowed("structure", "afdek") && !phaseAllowed("structure", "AFWERKING") && !phaseAllowed("structure", "")')
     && x.run('phaseAllowed("structure-finish", "Afwerking") && phaseAllowed("structure-finish", "PLAAT") && !phaseAllowed("structure-finish", "OTHER") && !phaseAllowed("structure-finish", null) && phaseAllowed("unknown", "X")'), "phase values per option, capitals and spaces ignored, empty only with All");
  const ph = { 1: element("W1.01", { floor: "V+1", slab: "STRUCTUUR" }), 2: element("A1.01", { floor: "V+1", slab: "AFWERKING" }),
               3: element("P1.01", { floor: "V+1", slab: "PLAAT" }), 4: element("X1.01", { floor: "V+1", slab: "" }),
               5: rebar("5", { el: "A1.01", floor: "V+1", slab: "STRUCTUUR" }), 6: mesh("M6", { el: "P1.01", slab: "" }),
               7: rebar("7", { el: "NONE", slab: "STRUCTUUR" }), 8: element("W2.01", { floor: "V+2", slab: "STRUCTUUR" }), 9: element("Q.01", { slab: "OTHER" }) };
  const P = start({ objects: ph }); await sleep(30);
  const pIso = () => P.calls.filter(c => c[0] === "isolate").at(-1)[1].flatMap(e => e.entityIds).sort((a, b) => a - b).join();
  const pNode = P.node("phase");
  ok(!pNode.disabled && pNode.value === "all" && pNode.children.map(o => o.textContent).join("|") === "All|Structure + finish|Structure only", "phase dropdown available with Entire model: All (default) / Structure + finish / Structure only");
  ok(P.ef().phases().get("m1").get(5) === "AFWERKING" && P.ef().phases().get("m1").get(6) === "PLAAT" && P.ef().phases().get("m1").get(7) === "STRUCTUUR", "rebar and mesh follow the phase of their concrete element, else their own value");
  const pCam = P.calls.filter(c => c[0] === "camera").length;
  pNode.value = "structure"; pNode.on.change(); await sleep(10);
  ok(pIso() === "1,3,6,7,8" && /Entire model shown \(phase: Structure only\)/.test(P.node("status").textContent), "Entire model, Structure only: STRUCTUUR, PLAAT, AFDEK with their reinforcement");
  ok(P.calls.filter(c => c[0] === "camera").length === pCam, "changing the phase does not move the camera");
  pNode.value = "structure-finish"; pNode.on.change(); await sleep(10);
  ok(pIso() === "1,2,3,5,6,7,8", "Structure + finish adds AFWERKING (and the rebar of a finish element)");
  P.ef().rules[0].value = "X1.01"; await P.ef().search("select");
  ok(/Nothing found with Number = X1.01 \(phase: Structure \+ finish\)/.test(P.node("status").textContent), "filter does not find an element hidden by the phase");
  pNode.value = "structure"; pNode.on.change(); await sleep(10);
  P.ef().rules[0].value = "A1.01"; await P.ef().search("select");
  ok(/Nothing found/.test(P.node("status").textContent), "Structure only: filter does not find a finish element");
  P.ef().rules[0].value = "W1.01"; await P.ef().search("select");
  ok(P.calls.filter(c => c[0] === "setSelection").at(-1)[1].modelObjectIds[0].objectRuntimeIds.join() === "1", "Structure only: filter finds a structure element");
  await P.ef().chooseFloor("f:V+1");
  ok(pIso() === "1,3,6" && /V\+1 shown \(phase: Structure only\)/.test(P.node("status").textContent), "floor and phase together");
  P.node("slabMode").value = "hide"; P.node("slabMode").on.change(); await sleep(10);
  ok(pIso() === "1", "floor, slab Hide and phase together");
  P.node("slabMode").value = "show";
  pNode.value = "all"; pNode.on.change(); await sleep(10);
  ok(pIso() === "1,2,3,4,5,6", "phase All on a floor: the whole floor again");
  await P.ef().chooseFloor("__all__");
  ok(P.calls.at(-1)[0] === "camera" && P.calls.filter(c => c[0] === "state").at(-1)[2].visible === true, "Entire model with phase All shows everything");
  pNode.value = "structure"; pNode.on.change(); await sleep(10);
  await P.ef().showAll();
  ok(pNode.value === "all" && P.calls.filter(c => c[0] === "state").at(-1)[2].visible === true, "Show all resets the phase to All");
  ok(sx.node("phase").disabled, "no Verdieping2 in the IFC: phase not available");
  const pe = start({ objects: { 1: element("A", { slab: "AFWERKING" }) } }); await sleep(20);
  pe.node("phase").value = "structure"; await pe.node("phase").on.change(); await sleep(10);
  ok(/Nothing to show with phase Structure only/.test(pe.node("status").textContent) && !pe.calls.some(c => c[0] === "isolate"), "nothing left with the phase: message, view unchanged");
  ok((html.match(/<hr class="divider/g) || []).length === 4 && /--brand:#E30613/.test(html) && /hr\.divider \{[^}]*var\(--brand\)/.test(html), "four red dividers in the Deblaere red (title, after Floor, after Color, before Selected element)");
  ok(/<h1>Element filter<\/h1>\s*<hr class="divider title">/.test(html) && html.indexOf('<hr class="divider title">') < html.indexOf('class="floorrow"'), "red divider directly under the title, above the Floor box");
  ok(html.indexOf('<hr class="divider">') > html.indexOf('id="phase"') && html.indexOf('<hr class="divider">') < html.indexOf('id="rules"')
     && html.indexOf('<hr class="divider below">') > html.indexOf('id="drawings"') && html.indexOf('<hr class="divider below">') < html.indexOf("<h2>Selected element"), "dividers after the floor options and before Selected element");
  ok(!/All filters must match/.test(html), "hint text above the filters removed");
  ok(/\.floorrow \{[^}]*border:1px solid var\(--line\); border-radius:6px; background:var\(--card\); padding:6px;/.test(html) && /\.rule \{ border:1px solid var\(--line\); border-radius:6px; background:var\(--card\); padding:6px;/.test(html), "Floor row in a grey box like a filter rule");
  ok(/\.slabrow \{[^}]*margin:0 0 12px/.test(html), "slab options below the box, not overlapping it");

  // ---- Color tool ----
  ok(x.run('colorKey("12") === colorKey(12) && colorKey("12,00") === colorKey(12.0) && colorKey(" C30/37 ") === colorKey("c30/37") && colorKey("") === "" && colorKey(null) === ""'), "color groups: numbers to 2 decimals, text case and spaces ignored");
  ok(x.run('/^#[0-9A-F]{6}$/.test(paletteColor(3)) && /^#[0-9A-F]{6}$/.test(paletteColor(25)) && paletteColor(25) !== paletteColor(26)'), "extra colors beyond the palette are valid and different");
  const korf = 'new Set(["k1.01"])';
  ok(x.run('presetClass({kind:"rebar", rnum:"BW12", ref:"K1.01"}, ' + korf + ') === "bw" && presetClass({kind:"rebar", rnum:" ow3"}, new Set()) === "ow" && presetClass({kind:"mesh", rnum:"BW1"}, new Set()) === "mesh"'), "preset: BW and OW prefix of the rebar number (BW wins over KORF), mesh");
  ok(x.run('presetClass({kind:"rebar", rnum:"12", ref:"k1.01"}, ' + korf + ') === "korf" && presetClass({kind:"rebar", rnum:"12", ref:"W1"}, ' + korf + ') === "other" && presetClass({kind:"rebar"}, new Set()) === "other"'), "preset: KORF, rest grey");
  ok(x.run('korfSet([{kind:"el", number:"K1", name:"KORF 1", slab:"PLAAT"}, {kind:"el", number:"K2", name:"korf", slab:"STRUCTUUR"}, {kind:"el", number:"W1", name:"WAND", slab:"AFDEK"}]).size === 1'), "KORF only with PLAAT or AFDEK");
  const cg = JSON.parse(x.run('JSON.stringify(colorGroups([{modelId:"m",id:1,kind:"el",number:"W1",name:"WAND",val:"C30/37"},{modelId:"m",id:2,kind:"el",number:"W1",name:"WAND",val:"c30/37"},{modelId:"m",id:3,kind:"el",number:"W2",name:"WAND",val:"C25/30"},{modelId:"m",id:4,kind:"el",number:"A1",name:"ANKERHULS",val:"S235"},{modelId:"m",id:5,kind:"el",number:"W3",name:"WAND",val:""},{modelId:"m",id:6,kind:"el",number:"W4",name:"WAND"},{modelId:"m",id:7,kind:"rebar",val:"C30/37"}], "el-material").map(g => [g.label, g.count, g.color, [...g.byModel.get("m")].join()]))'));
  ok(JSON.stringify(cg) === JSON.stringify([["C25/30", 1, "#1F77B4", "3"], ["C30/37", 1, "#FF7F0E", "1,2"], ["(no value)", 1, "#C0C4C9", "5"]]), "element groups: sorted, count = element numbers, excluded names and objects without the property left out, empty last in grey");
  const co = { 1: element("W1.01", { material: "C30/37" }), 2: element("W1.02", { material: "C25/30" }), 3: element("K1.01", { name: "KORF V1", slab: "PLAAT" }),
               4: element("K2.01", { name: "KORF", slab: "STRUCTUUR" }), 5: rebar("BW5", { el: "W1.01" }), 6: rebar("OW6", { el: "W1.01", dia: 10 }),
               7: rebar("7", { el: "K1.01" }), 8: rebar("8", { el: "K2.01", dia: 10 }), 9: mesh("M9", { el: "W1.02" }), 10: element("A", { name: "ANKERHULS", material: "S235" }) };
  const C = start({ objects: co, children: { 5: [51] } }); await sleep(30);
  ok(C.node("colorBy").children.map(o => o.textContent).join("|") === "Name|Material", "Element: color by Name or Material");
  C.node("colorKind").value = "reinf"; C.node("colorKind").on.change();
  ok(C.node("colorBy").children.map(o => o.textContent).join("|") === "Diameter|Preset bijlegwapening" && C.node("colorBy").value === "reinf-diameter", "Reinforcement: color by Diameter or Preset bijlegwapening");
  const colorCalls = () => C.calls.filter(c => c[0] === "state" && c[2].color).map(c => [c[1].modelObjectIds[0].objectRuntimeIds.slice().sort((a, b) => a - b).join(), c[2].color]);
  C.node("colorBy").value = "reinf-preset"; await C.node("colorGo").on.click();
  ok(JSON.stringify(colorCalls()) === JSON.stringify([["5,51", "#E53935"], ["6", "#FFD600"], ["9", "#00A69C"], ["7", "#90EE90"], ["8", "#9E9E9E"]]), "preset bijlegwapening: BW red, OW yellow, mesh blue-green, KORF in slab light green, rest grey; objects inside a rebar colored too");
  ok(C.node("legend").text().includes("Prefix BW") && C.node("legend").children.length === 6 && /Colored by Preset bijlegwapening: 5 groups/.test(C.node("status").textContent), "legend with the preset groups");
  const nCalls = C.calls.length;
  C.node("colorBy").value = "reinf-diameter"; await C.node("colorGo").on.click();
  const resets = C.calls.slice(nCalls).filter(c => c[0] === "state" && c[2].color === "reset");
  ok(resets.length === 1 && resets[0][1].modelObjectIds[0].objectRuntimeIds.slice().sort((a, b) => a - b).join() === "5,6,7,8,9,51", "new coloring first resets only the objects this extension colored");
  ok(C.node("legend").children.slice(1).map(li => li.children[1].textContent + "=" + li.children[2].textContent).join() === "8 mm=1,10 mm=2,12 mm=2", "diameter groups with unit, sorted as numbers");
  C.node("colorKind").value = "el"; C.node("colorKind").on.change(); C.node("colorBy").value = "el-material"; await C.ef().colorize();
  ok(C.node("legend").children.slice(1).map(li => li.children[1].textContent).join() === "C25/30,C30/37" && !C.ef().colored().get("m1").has(10) && !C.ef().colored().get("m1").has(5), "elements by material: reinforcement and excluded names not colored");
  const nR = C.calls.length;
  await C.node("colorReset").on.click(); await sleep(5);
  ok(C.calls.slice(nR).filter(c => c[0] === "state").every(c => c[2].color === "reset" && c[1] !== undefined) && C.node("legend").children.length === 0 && C.ef().colored().size === 0 && /Original colors back/.test(C.node("status").textContent), "Reset colors: only own objects back to their original color, legend cleared");
  await C.ef().colorize(); await C.ef().showAll();
  ok(C.ef().colored().size === 0 && C.node("legend").children.length === 0, "Show all also removes the colors");
  const CN = start({ objects: { 1: element("W1") } }); await sleep(20);
  CN.node("colorKind").value = "reinf"; CN.node("colorKind").on.change(); await CN.ef().colorize();
  ok(/No reinforcement found/.test(CN.node("status").textContent) && !CN.calls.some(c => c[0] === "state" && c[2].color), "no reinforcement: message, nothing colored");
  ok(html.indexOf('id="colorKind"') > html.indexOf('id="phase"') && html.indexOf('id="colorKind"') < html.indexOf('id="rules"'), "color block between Phase and the filters");

  // ---- Fold / unfold blocks ----
  const FO = start({ objects: own }); await sleep(20);
  ok(["floor", "color", "filter"].every(s => FO.node("body-" + s).style.display === "" && FO.node("caret-" + s).textContent === "▾"), "blocks open by default");
  FO.node("head-filter").on.click();
  ok(FO.node("body-filter").style.display === "none" && FO.node("caret-filter").textContent === "▸" && FO.node("body-floor").style.display === "", "click on Filter folds only Filter");
  FO.node("head-filter").on.click(); FO.node("head-floor").on.click();
  ok(FO.node("body-filter").style.display === "" && FO.node("body-floor").style.display === "none", "click again unfolds; Floor folds separately");
  ok(/id="body-floor">\s*<div class="floorrow">/.test(html) && /id="body-filter">\s*<div id="rules">/.test(html) && html.indexOf('id="pdf"') < html.indexOf('<div id="status">') && html.indexOf('id="body-color"') < html.indexOf('id="legend"'), "Floor, Color and Filter each in their own foldable block; status stays visible");

  // ---- Objects inside reinforcement (geometry of a rebar can sit in child objects) ----
  const ro = { 1: element("W1.01", { floor: "V+1" }), 2: rebar("5", { el: "W1.01", floor: "" }), 3: mesh("M", { el: "W1.01" }), 4: element("W2.01", { floor: "V+2" }) };
  const R = start({ objects: ro, children: { 2: [21, 22] } }); await sleep(30);
  await R.ef().chooseFloor("f:V+1");
  const rIso = () => R.calls.filter(c => c[0] === "isolate").at(-1)[1][0].entityIds.slice().sort((a, b) => a - b).join();
  ok(rIso() === "1,2,3,21,22", "floor view also shows the objects inside a rebar");
  const ch = R.calls.filter(c => c[0] === "children");
  ok(ch.length === 1 && ch[0][2].join() === "2,3" && ch[0][3] === 4 && ch[0][4] === true, "children asked only for reinforcement, ElementAssembly hierarchy, recursive");
  await R.ef().chooseFloor("__all__");
  Object.assign(R.ef().rules[0], { uda: "reinf-number", value: "5" }); await R.ef().search("isolate");
  ok(rIso() === "2,21,22", "Isolate on a rebar also shows the objects inside it");
  ok(R.calls.filter(c => c[0] === "setSelection").at(-1)[1].modelObjectIds[0].objectRuntimeIds.join() === "2", "selection stays the rebar itself");
  await R.ef().search("select");
  ok(R.calls.filter(c => c[0] === "children").length === 2, "Select does not ask for children");
  const RA = start({ objects: ro, childrenAny: { 2: [31] } }); await sleep(30);
  await RA.ef().chooseFloor("f:V+1");
  ok(RA.calls.filter(c => c[0] === "isolate").at(-1)[1][0].entityIds.includes(31), "no ElementAssembly children: other hierarchy used");
  const RE = start({ objects: ro, childrenError: true }); await sleep(30);
  await RE.ef().chooseFloor("f:V+1");
  ok(RE.calls.filter(c => c[0] === "isolate").at(-1)[1][0].entityIds.slice().sort().join() === "1,2,3" && /Floor V\+1 shown/.test(RE.node("status").textContent), "children not available: floor still shown");
  ok(/\.row button \{ padding:5px 6px; font-size:12px; \}/.test(html), "action buttons smaller");
  ok(/id="showBelow"[^>]*>\s*<option value="hide" selected>Hide<\/option><option value="show">Show<\/option>/.test(html) && !/type="checkbox"/.test(html), "floor below is a dropdown Hide (default) / Show, no checkboxes left");
  ok(/\.logo img \{[^}]*max-width:150px/.test(html), "logo smaller");

  // ---- Assembly (merk) and parts (onderdelen) carry the same number ----
  const asmObjs = { 10: element("W4.12", { cls: "IfcElementAssembly" }), 11: element("W4.12", { cls: "IfcWall" }),
    12: element("W4.12", { cls: "IfcBuildingElementProxy", name: "HIJSANKER" }), 13: element("W4.13", { cls: "IfcWall" }),
    14: rebar("R1", { el: "W4.12" }) };
  const as = start({ objects: asmObjs }); await sleep(20);
  as.ef().rules[0].value = "W4.12"; await as.ef().search("select");
  const asSel = as.calls.filter(c => c[0] === "setSelection").at(-1)[1].modelObjectIds;
  ok(asSel.length === 1 && asSel[0].objectRuntimeIds.join() === "10" && /^1 element selected/.test(as.node("status").textContent), "search selects only the assembly, not its parts");
  Object.assign(as.ef().rules[0], { match: "contains", value: "W4.1" }); await as.ef().search("isolate");
  ok(as.calls.filter(c => c[0] === "isolate").at(-1)[1][0].entityIds.join() === "10,13", "part without assembly is still found");
  Object.assign(as.ef().rules[0], { uda: "reinf-number", match: "full", value: "R1" }); await as.ef().search("select");
  ok(as.calls.filter(c => c[0] === "setSelection").at(-1)[1].modelObjectIds[0].objectRuntimeIds.join() === "14", "reinforcement filter unaffected");
  const ai = start({ objects: asmObjs, selection: [{ modelId: "m1", objectRuntimeIds: [10, 11, 12] }] }); await sleep(20);
  await ai.ef().refreshInfo();
  const aiText = ai.node("info").text();
  ok(!/Element 1 of/.test(aiText) && aiText.includes("W4.12"), "info panel shows assembly and parts as one element");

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
