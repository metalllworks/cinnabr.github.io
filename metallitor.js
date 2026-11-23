/* Metallitor: a code editor on Cinnabar. Projects are folders of text files (db/media.sql ide_*), saved as you type and
   shared by username. Web projects run in a sandboxed preview with a console; Mercury app projects (.mrc) download as a
   folder that `mercury build` signs on your own computer, so no signing key ever leaves it. */
"use strict";
let UI, P = null, open = [], cur = null, dirty = false, saveT = null, chan = null;
const route = () => Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
const TEMPLATES = {
  web: { name: "Web page", files: {
    "index.html": '<!doctype html>\n<html>\n<head>\n  <meta charset="utf-8">\n  <title>My page</title>\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n  <h1>Hello!</h1>\n  <button id="b">Click me</button>\n  <p id="out"></p>\n  <script src="app.js"></script>\n</body>\n</html>\n',
    "style.css": "body {\n  font-family: system-ui, sans-serif;\n  background: #111;\n  color: #eee;\n  padding: 2rem;\n}\nbutton {\n  padding: .5rem 1rem;\n}\n",
    "app.js": 'let clicks = 0;\ndocument.getElementById("b").onclick = () => {\n  clicks++;\n  document.getElementById("out").textContent = `Clicked ${clicks} times`;\n  console.log("click", clicks);\n};\n' } },
  mrc: { name: "Mercury app (.mrc)", files: {
    "manifest.json": '{\n  "id": "com.example.hello",\n  "name": "Hello",\n  "version": "1.0.0",\n  "entry": "main.py",\n  "permissions": ["display"]\n}\n',
    "main.py": '#!/usr/bin/env python3\nimport gi\ngi.require_version("Gtk", "3.0")\nfrom gi.repository import Gtk\n\nwin = Gtk.Window(title="Hello")\nwin.set_default_size(360, 200)\nwin.add(Gtk.Label(label="Hello from Mercury"))\nwin.connect("destroy", Gtk.main_quit)\nwin.show_all()\nGtk.main()\n',
    "README.txt": "Build and install on Mercury:\n  1. Download this project (Download button) and unzip it.\n  2. In Terminal:  mercury build ~/Downloads/<folder>\n  3. Double-click the .mrc it makes, or:  mercury install <file>.mrc\nThe .mrc is signed with your own key on your own computer.\n" } },
  blank: { name: "Empty project", files: { "README.md": "# New project\n" } },
};
const LANG = n => ({ html: "html", htm: "html", css: "css", js: "js", mjs: "js", json: "js", py: "py", md: "md", txt: "txt", mer: "py", sh: "py" })[n.split(".").pop().toLowerCase()] || "txt";
const esc = s => s.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
/* One-pass highlighter: comments, strings, numbers, keywords, tags. Output is escaped. */
const KW = {
  js: "async await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield",
  py: "and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return self True try while with yield print",
};
function hl(src, lang) {
  if (lang === "txt" || lang === "md") return esc(src);
  const kw = new Set((KW[lang] || "").split(" "));
  const re = lang === "html" ? /(<!--[\s\S]*?-->)|(<\/?[a-zA-Z][\w-]*)|("[^"]*"|'[^']*')|([\w-]+(?==))/g
    : lang === "css" ? /(\/\*[\s\S]*?\*\/)|("[^"\n]*"|'[^'\n]*')|(#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|rem|em|%|s|vh|vw|deg)?\b)|([\w-]+(?=\s*:))|(@[\w-]+|[.#][\w-]+(?=[^{};]*\{))/g
    : lang === "py" ? /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_]\w*\b)/g
    : /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_$][\w$]*\b)/g;
  let out = "", last = 0, m;
  while ((m = re.exec(src))) {
    out += esc(src.slice(last, m.index)); last = re.lastIndex;
    const t = esc(m[0]);
    if (lang === "html") out += m[1] ? `<i class="c">${t}</i>` : m[2] ? `<i class="k">${t}</i>` : m[3] ? `<i class="s">${t}</i>` : `<i class="a">${t}</i>`;
    else if (lang === "css") out += m[1] ? `<i class="c">${t}</i>` : m[2] ? `<i class="s">${t}</i>` : m[3] ? `<i class="n">${t}</i>` : m[4] ? `<i class="a">${t}</i>` : `<i class="k">${t}</i>`;
    else out += m[1] ? `<i class="c">${t}</i>` : m[2] ? `<i class="s">${t}</i>` : m[3] ? `<i class="n">${t}</i>` : kw.has(m[0]) ? `<i class="k">${t}</i>` : src[re.lastIndex] === "(" ? `<i class="f">${t}</i>` : t;
  }
  return out + esc(src.slice(last)) + "\n";
}

/* ── project list ── */
async function home() {
  UI.title.textContent = ""; UI.state.textContent = ""; P = null;
  const v = UI.view = hubView(UI.view);
  const ps = await mcQ(sb.from("ide_projects").select("id,name,owner,updated_at,updated_by").order("updated_at", { ascending: false })).catch(e => (hubErr(e), []));
  await hubPeople(ps.map(p => p.owner));
  const make = k => async () => {
    const name = await cbPrompt("New project", TEMPLATES[k].name === "Empty project" ? "My project" : TEMPLATES[k].name.replace(/ \(.*/, ""), "Name"); if (!name) return;
    const [p] = await mcQ(sb.from("ide_projects").insert({ name: name.slice(0, 80), files: TEMPLATES[k].files }).select("id")).catch(e => (hubErr(e), []));
    if (p) location.hash = "p=" + p.id;
  };
  v.append(cbEl("div", { class: "me-home" },
    cbEl("h2", { class: "ec-h", text: "Start something" }),
    cbEl("div", { class: "me-starts" }, ...Object.entries(TEMPLATES).map(([k, t]) => cbEl("button", { class: "me-start", onclick: make(k) }, cbEl("span", { class: "me-sico", html: cbIcon(k === "web" ? "code" : k === "mrc" ? "hexmark" : "plus") }), cbEl("b", { text: t.name }), cbEl("span", { class: "muted small", text: Object.keys(t.files).join(", ") })))),
    cbEl("h2", { class: "ec-h", text: "Projects" }),
    ps.length ? cbEl("div", { class: "me-list" }, ...ps.map(p => cbEl("a", { class: "me-proj", href: "#p=" + p.id }, cbEl("span", { class: "me-sico", style: { background: mcArt(p.name) }, html: cbIcon("code") }),
      cbEl("div", { class: "grow" }, cbEl("b", { text: p.name }), cbEl("div", { class: "muted small", text: (p.owner === CB_USER.id ? "Yours" : "Shared by " + hubWho(p.owner)) + " · edited " + mcAgo(p.updated_at) })))))
      : hubEmpty("code", "No projects yet", "Pick a starting point above.")));
}

/* ── editor ── */
async function openProject(id) {
  const [p] = await mcQ(sb.from("ide_projects").select("*").eq("id", id)).catch(e => (hubErr(e), []));
  if (!p) { location.hash = ""; return cbToast("That project isn't available."); }
  P = p; dirty = false; open = []; cur = null;
  await hubPeople([p.owner]);
  UI.title.textContent = p.name; document.title = p.name + " — Metallitor";
  const names = Object.keys(p.files).sort();
  const first = ["index.html", "main.py", "README.md", "README.txt"].find(n => n in p.files) || names[0];
  if (first) openFile(first, true);
  draw();
  if (chan) sb.removeChannel(chan);
  try {
    chan = sb.channel("ide-" + p.id).on("postgres_changes", { event: "UPDATE", schema: "public", table: "ide_projects", filter: "id=eq." + p.id }, async ({ new: n }) => {
      if (!P || n.updated_by === CB_USER.id) return;
      if (dirty) return cbToast(`${hubWho(n.updated_by)} saved changes too. Yours will be saved over theirs.`, 5000);
      const [f] = await mcQ(sb.from("ide_projects").select("*").eq("id", P.id)).catch(() => []); if (f) { P = f; draw(); cbToast(`${hubWho(n.updated_by)} made changes`); }
    }).subscribe();
  } catch { }
}
function openFile(n, quiet) { if (!open.includes(n)) open.push(n); cur = n; if (!quiet) draw(); }
function closeFile(n) { open = open.filter(x => x !== n); if (cur === n) cur = open[open.length - 1] || null; draw(); }
function changed() {
  dirty = true; UI.state.textContent = "Editing…";
  clearTimeout(saveT); saveT = setTimeout(save, 1200);
}
async function save() {
  clearTimeout(saveT); if (!P || !dirty) return;
  UI.state.textContent = "Saving…";
  try { await mcQ(sb.from("ide_projects").update({ files: P.files, updated_at: new Date().toISOString(), updated_by: CB_USER.id }).eq("id", P.id)); dirty = false; UI.state.textContent = "Saved"; }
  catch (e) { UI.state.textContent = "Not saved"; cbToast(/check/.test(e.message) ? "This project is too big (2 MB of text at most)." : e.message, 5000); }
}
addEventListener("beforeunload", e => { if (dirty) { save(); e.preventDefault(); } });

function draw() {
  const v = UI.view = hubView(UI.view);
  const names = Object.keys(P.files).sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
  const tree = cbEl("div", { class: "me-tree" }, cbEl("div", { class: "me-th" }, cbEl("b", { text: "Files" }), cbEl("div", { class: "grow" }),
    cbEl("button", { class: "icon-btn", title: "New file", html: cbIcon("plus"), onclick: newFile })),
    ...names.map(n => cbEl("button", { class: "me-file" + (n === cur ? " on" : ""), title: n, onclick: () => openFile(n), oncontextmenu: e => { e.preventDefault(); fileMenu(e.clientX, e.clientY, n); } },
      cbEl("span", { class: "me-dot " + LANG(n) }), cbEl("span", { class: "grow", text: n }), cbEl("span", { class: "icon-btn sm", html: cbIcon("more"), onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); fileMenu(r.left, r.bottom, n); } }))));
  const tabs = cbEl("div", { class: "me-tabs" }, ...open.filter(n => n in P.files).map(n => cbEl("div", { class: "me-tab" + (n === cur ? " on" : ""), onclick: () => openFile(n) }, cbEl("span", { text: n.split("/").pop() }),
    cbEl("button", { class: "icon-btn sm", title: "Close", html: cbIcon("close"), onclick: e => { e.stopPropagation(); closeFile(n); } }))));
  const ed = cur && cur in P.files ? editor(cur) : cbEl("div", { class: "me-none" }, hubEmpty("code", "No file open", "Pick a file on the left, or make a new one."));
  const runnable = "index.html" in P.files;
  const frame = cbEl("iframe", { class: "me-frame", sandbox: "allow-scripts allow-modals allow-forms", title: "Preview" });
  const cons = cbEl("div", { class: "me-console" });
  const run = () => { cons.replaceChildren(); frame.srcdoc = bundle(); };
  const pane = runnable ? cbEl("div", { class: "me-run" }, cbEl("div", { class: "me-th" }, cbEl("b", { text: "Preview" }), cbEl("div", { class: "grow" }), cbEl("button", { class: "btn", html: cbIcon("play") + "<span>Run</span>", onclick: run })), frame, cbEl("div", { class: "me-th" }, cbEl("b", { text: "Console" }), cbEl("div", { class: "grow" }), cbEl("button", { class: "icon-btn sm", title: "Clear", html: cbIcon("trash"), onclick: () => cons.replaceChildren() })), cons) : null;
  window.onmessage = e => { if (e.source !== frame.contentWindow || !e.data?.me) return; cons.append(cbEl("div", { class: "me-log " + e.data.level, text: e.data.text })); cons.scrollTop = cons.scrollHeight; };
  v.append(cbEl("div", { class: "me-wrap" + (runnable ? "" : " norun") }, tree, cbEl("div", { class: "me-center" }, tabs, ed), pane));
  if (runnable) run();
  UI.runNow = runnable ? run : null;
}
function editor(n) {
  const lang = LANG(n);
  const ta = cbEl("textarea", { class: "me-ta", spellcheck: "false", autocapitalize: "off", autocomplete: "off", wrap: "off", "aria-label": n });
  const pre = cbEl("pre", { class: "me-hl", "aria-hidden": "true" }), gut = cbEl("div", { class: "me-gut", "aria-hidden": "true" });
  ta.value = P.files[n];
  const paint = () => { pre.innerHTML = hl(ta.value, lang); const lines = ta.value.split("\n").length; if (gut.childElementCount !== lines) gut.textContent = Array.from({ length: lines }, (_, i) => i + 1).join("\n"); };
  const sync = () => { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; gut.scrollTop = ta.scrollTop; };
  const edit = (text, s, e) => { ta.setRangeText(text, s, e, "end"); ta.dispatchEvent(new Event("input")); };
  ta.addEventListener("input", () => { P.files[n] = ta.value; paint(); changed(); });
  ta.addEventListener("scroll", sync);
  ta.addEventListener("keydown", e => {
    const s = ta.selectionStart, en = ta.selectionEnd, v = ta.value, ls = v.lastIndexOf("\n", s - 1) + 1;
    if (e.key === "Tab") {
      e.preventDefault();
      if (s === en && !e.shiftKey) return edit("  ", s, en);
      const le = en; const block = v.slice(ls, le), out = e.shiftKey ? block.replace(/^ {1,2}/gm, "") : block.replace(/^/gm, "  ");
      ta.setRangeText(out, ls, le, "select"); ta.dispatchEvent(new Event("input"));
    } else if (e.key === "Enter") {
      e.preventDefault(); const ind = v.slice(ls).match(/^[ \t]*/)[0], before = v.slice(s - 1, s), after = v[en];
      const more = /[{[(:]$/.test(v.slice(ls, s).trimEnd()) ? "  " : "";
      if (more && "}])".includes(after || "") && "{[(".includes(before)) { edit("\n" + ind + more + "\n" + ind, s, en); ta.selectionStart = ta.selectionEnd = s + 1 + ind.length + more.length; }
      else edit("\n" + ind + more, s, en);
    } else if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); save(); UI.runNow?.(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === "/") {
      e.preventDefault(); const c = { py: "# ", css: null, html: null, md: null, txt: null }[lang] ?? "// "; if (!c) return;
      const le = v.indexOf("\n", en); const end = le < 0 ? v.length : le, block = v.slice(ls, end), lines = block.split("\n");
      const on = lines.every(l => !l.trim() || l.trimStart().startsWith(c.trim()));
      ta.setRangeText(lines.map(l => on ? l.replace(new RegExp("^(\\s*)" + c.trim().replace(/[/#]/g, "\\$&") + " ?"), "$1") : l.replace(/^(\s*)/, "$1" + c)).join("\n"), ls, end, "select"); ta.dispatchEvent(new Event("input"));
    } else if ("([{\"'`".includes(e.key) && s !== en) {
      e.preventDefault(); const close = { "(": ")", "[": "]", "{": "}" }[e.key] || e.key; edit(e.key + v.slice(s, en) + close, s, en);
    }
  });
  paint(); setTimeout(() => ta.focus(), 30);
  return cbEl("div", { class: "me-ed" }, gut, cbEl("div", { class: "me-code" }, pre, ta));
}
/* index.html with the project's own .css and .js files put inline, plus a console bridge to the page */
function bundle() {
  const f = P.files, rel = p => String(p).replace(/^\.\//, "").split(/[?#]/)[0];
  let html = f["index.html"]
    .replace(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/gi, (m, h) => /stylesheet/i.test(m) && rel(h) in f ? `<style>\n${f[rel(h)].replace(/<\/style/gi, "<\\/style")}\n</style>` : m)
    .replace(/<script\b([^>]*)src=["']([^"']+)["']([^>]*)><\/script>/gi, (m, a, h, b) => rel(h) in f ? `<script${a}${b}>\n${f[rel(h)].replace(/<\/script/gi, "<\\/script")}\n</script>` : m);
  const bridge = `<script>(()=>{const send=(level,a)=>parent.postMessage({me:1,level,text:a.map(x=>{try{return typeof x==="string"?x:JSON.stringify(x)}catch{return String(x)}}).join(" ")},"*");for(const l of["log","info","warn","error"]){const o=console[l];console[l]=(...a)=>{send(l,a);o.apply(console,a)}}addEventListener("error",e=>send("error",[e.message+" (line "+e.lineno+")"]));addEventListener("unhandledrejection",e=>send("error",[String(e.reason)]))})()</script>`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + bridge) : bridge + html;
}
async function newFile() {
  const n = await cbPrompt("New file", "", "Name, like about.html or js/util.js"); if (!n) return;
  const name = n.replace(/^\/+/, "").replace(/\\/g, "/");
  if (name.split("/").includes("..") || !/^[\w./ -]+$/.test(name)) return cbToast("Use letters, numbers, dots, dashes and slashes.");
  if (name in P.files) return openFile(name);
  P.files[name] = ""; changed(); openFile(name);
}
function fileMenu(x, y, n) {
  cbMenu(x, y, [
    { label: "Rename", icon: "edit", run: async () => { const t = await cbPrompt("Rename", n); if (!t || t === n) return; if (t in P.files) return cbToast("A file has that name."); if (t.split("/").includes("..")) return; P.files[t] = P.files[n]; delete P.files[n]; open = open.map(o => o === n ? t : o); if (cur === n) cur = t; changed(); draw(); } },
    { label: "Duplicate", icon: "copy", run: () => { let t = n.replace(/(\.[^.]+)?$/, " copy$1"); while (t in P.files) t = t.replace(/(\.[^.]+)?$/, " copy$1"); P.files[t] = P.files[n]; changed(); openFile(t); } },
    { label: "Delete", icon: "trash", run: async () => { if (!(await cbConfirm(`Delete ${n}?`, "It's removed from the project for everyone.", "Delete", true))) return; delete P.files[n]; closeFile(n); changed(); } },
  ]);
}
/* A plain .zip (stored, not compressed) so the download opens anywhere; main.py and *.sh are marked runnable. */
function zip(files, folder) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const enc = new TextEncoder(), parts = [], dir = []; let off = 0;
  const u16 = n => [n & 255, n >> 8 & 255], u32 = n => [n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24 & 255];
  for (const [n, text] of Object.entries(files)) {
    const name = enc.encode(folder + "/" + n), data = enc.encode(text), c = crc(data);
    const exec = /(^|\/)main\.py$|\.sh$/.test(n) || n === JSON.parse(files["manifest.json"] || "{}").entry;
    const common = [...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(name.length)];
    const local = new Uint8Array([...u32(0x04034b50), ...common, ...u16(0), ...name]);
    dir.push(new Uint8Array([...u32(0x02014b50), ...u16(0x031e), ...common, ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(((exec ? 0o100755 : 0o100644) << 16) >>> 0), ...u32(off), ...name]));
    parts.push(local, data); off += local.length + data.length;
  }
  const size = dir.reduce((a, d) => a + d.length, 0);
  return new Blob([...parts, ...dir, new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(dir.length), ...u16(dir.length), ...u32(size), ...u32(off), ...u16(0)])], { type: "application/zip" });
}
function download() {
  const folder = P.name.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "project";
  try { JSON.parse(P.files["manifest.json"] || "{}"); } catch { return cbToast("manifest.json isn't valid JSON yet."); }
  const a = cbEl("a", { href: URL.createObjectURL(zip(P.files, folder)), download: folder + ".zip" }); document.body.append(a); a.click(); a.remove();
  if ("manifest.json" in P.files) cbToast("Downloaded. On Mercury: unzip, then run  mercury build ~/Downloads/" + folder, 7000);
}
async function share() {
  if (P.owner !== CB_USER.id) return cbToast("Only " + hubWho(P.owner) + " can share this project.");
  const people = await mcQ(sb.from("ide_collab").select("user_id").eq("project_id", P.id)).catch(() => []);
  await hubPeople(people.map(p => p.user_id));
  const inp = cbEl("input", { class: "field", placeholder: "Username" });
  const body = cbEl("div", {}, cbEl("p", { class: "muted", text: "People you add can open and edit every file. Only you can delete the project." }), inp,
    ...people.map(p => cbEl("div", { class: "me-person" }, hubAvatar(p.user_id, 26), cbEl("span", { class: "grow", text: hubWho(p.user_id) }), cbEl("button", { class: "btn ghost", text: "Remove", onclick: async e => { await mcQ(sb.from("ide_collab").delete().eq("project_id", P.id).eq("user_id", p.user_id)).catch(hubErr); e.target.closest(".me-person").remove(); } }))));
  const u = await cbDialog("Share “" + P.name + "”", body, [{ label: "Done", result: null }, { label: "Add", cls: "primary", value: () => inp.value.trim() || undefined }]);
  if (u) await mcQ(sb.rpc("ide_share", { p_project: P.id, p_username: u })).then(() => cbToast("Shared with " + u), hubErr);
}
async function route_() {
  await save();
  const r = route();
  UI.tools.hidden = !r.p;
  if (r.p) await openProject(r.p); else { if (chan) { sb.removeChannel(chan); chan = null; } await home(); }
}

(async () => {
  cbWave(); document.title = "Metallitor — Cinnabar";
  await cbRequireAuth("Metallitor");
  await hubRail("Metallitor");
  const title = cbEl("b", { class: "me-title" }), state = cbEl("span", { class: "muted small me-state" });
  const tools = cbEl("div", { class: "me-tools" },
    cbEl("button", { class: "btn ghost", html: cbIcon("share") + "<span>Share</span>", onclick: share }),
    cbEl("button", { class: "btn ghost", html: cbIcon("download") + "<span>Download</span>", onclick: download }),
    cbEl("button", { class: "icon-btn", title: "Project options", html: cbIcon("more"), onclick: e => cbMenuAt(e.currentTarget, [
      { label: "Rename project", icon: "edit", run: async () => { const n = await cbPrompt("Rename project", P.name); if (!n) return; await mcQ(sb.from("ide_projects").update({ name: n.slice(0, 80) }).eq("id", P.id)).then(() => { P.name = n; title.textContent = n; }, hubErr); } },
      ...(P?.owner === CB_USER.id ? [{ label: "Delete project", icon: "trash", run: async () => { if (await cbConfirm("Delete “" + P.name + "”?", "Every file in it is deleted for everyone.", "Delete", true)) { await mcQ(sb.from("ide_projects").delete().eq("id", P.id)).catch(hubErr); dirty = false; location.hash = ""; } } }] : []),
    ]) }));
  const top = cbEl("header", { class: "me-top" }, cbEl("a", { class: "me-brand", href: "#", html: cbIcon("code") + "<span>Metallitor</span>" }), title, state, cbEl("div", { class: "grow" }), tools);
  const view = cbEl("div", { class: "anim" });
  document.body.append(cbEl("div", { class: "me-app" }, top, view));
  UI = { view, title, state, tools };
  addEventListener("hashchange", route_);
  route_();
})();
