/* EarCandy: music on Cinnabar. Browse, search, liked songs, playlists, artists, and a player that keeps going while you browse (media.js, db/media.sql). */
"use strict";
let UI, STATS = {};
const COLS = "id,owner,kind,title,body,file,cover,duration,artist,album,genre,visibility,views,created_at";
const route = () => Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
const tracks = () => sb.from("mc_media").select(COLS).eq("kind", "track");
const artistOf = t => t.artist || hubWho(t.owner);
const coverStyle = t => ({ background: t.cover ? `center/cover url(${mcURL(t.cover)})` : mcArt(t.title + t.artist) });

/* ── player ── */
const P = { audio: new Audio(), queue: [], i: -1, shuffle: false, repeat: "off" };
P.audio.preload = "auto";
try { P.audio.volume = +(localStorage.getItem("ea-vol") ?? 0.9); } catch { }
function play(list, i) { P.queue = list.slice(); P.i = i; load(true); }
function load(go) {
  const t = P.queue[P.i]; if (!t) return;
  P.audio.src = mcURL(t.file); if (go) P.audio.play().catch(() => 0);
  sb.rpc("mc_view", { p: t.id }).then(() => 0, () => 0);
  if ("mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: artistOf(t), album: t.album || "EarCandy", artwork: t.cover ? [{ src: mcURL(t.cover), sizes: "512x512" }] : [] });
    for (const [a, f] of [["play", () => P.audio.play()], ["pause", () => P.audio.pause()], ["nexttrack", next], ["previoustrack", prev], ["seekto", d => { P.audio.currentTime = d.seekTime; }]]) try { navigator.mediaSession.setActionHandler(a, f); } catch { }
  }
  bar(); markPlaying();
}
function next() {
  if (!P.queue.length) return;
  if (P.repeat === "one") { P.audio.currentTime = 0; return P.audio.play(); }
  if (P.shuffle && P.queue.length > 1) { let j; do j = Math.floor(Math.random() * P.queue.length); while (j === P.i); P.i = j; }
  else if (P.i + 1 < P.queue.length) P.i++;
  else if (P.repeat === "all") P.i = 0;
  else { P.audio.pause(); P.audio.currentTime = 0; return bar(); }
  load(true);
}
function prev() { if (P.audio.currentTime > 3 || P.i <= 0) { P.audio.currentTime = 0; return; } P.i--; load(true); }
P.audio.addEventListener("ended", next);
const pBar = cbEl("div", { class: "ea-bar", hidden: true });
function bar() {
  const t = P.queue[P.i]; pBar.hidden = !t; if (!t) return;
  const playing = !P.audio.paused;
  const seek = cbEl("input", { type: "range", class: "ea-seek", min: 0, max: 1000, value: P.audio.duration ? P.audio.currentTime / P.audio.duration * 1000 : 0, oninput: e => { if (P.audio.duration) P.audio.currentTime = e.target.value / 1000 * P.audio.duration; } });
  const cur = cbEl("span", { class: "muted small ea-t", text: mcTime(P.audio.currentTime) }), dur = cbEl("span", { class: "muted small ea-t", text: mcTime(P.audio.duration || t.duration) });
  pBar.ontime = () => { if (document.activeElement !== seek && P.audio.duration) seek.value = P.audio.currentTime / P.audio.duration * 1000; cur.textContent = mcTime(P.audio.currentTime); dur.textContent = mcTime(P.audio.duration || t.duration); };
  const st = STATS[t.id];
  const btn = (icon, title, f, on) => cbEl("button", { class: "icon-btn" + (on ? " on" : ""), title, "aria-label": title, html: cbIcon(icon), onclick: f });
  pBar.replaceChildren(
    cbEl("div", { class: "ea-now" }, cbEl("div", { class: "mc-art", style: coverStyle(t) }), cbEl("div", { class: "ea-nt" }, cbEl("b", { text: t.title }), cbEl("a", { class: "muted small", href: artistHref(t), text: artistOf(t) })),
      btn("heart", st?.mine === 1 ? "Remove from Liked songs" : "Add to Liked songs", () => like(t), st?.mine === 1)),
    cbEl("div", { class: "ea-mid" }, cbEl("div", { class: "ea-btns" },
      btn("shuffle", P.shuffle ? "Shuffle is on" : "Shuffle", () => { P.shuffle = !P.shuffle; bar(); }, P.shuffle), btn("prev", "Previous", prev),
      cbEl("button", { class: "ea-play", title: playing ? "Pause" : "Play", "aria-label": playing ? "Pause" : "Play", html: cbIcon(playing ? "pause" : "play"), onclick: () => P.audio.paused ? P.audio.play() : P.audio.pause() }),
      btn("next", "Next", next), btn("repeat", { off: "Repeat", all: "Repeating all", one: "Repeating this song" }[P.repeat], () => { P.repeat = { off: "all", all: "one", one: "off" }[P.repeat]; bar(); }, P.repeat !== "off")),
      P.repeat === "one" ? cbEl("span", { class: "ea-one", text: "1" }) : null,
      cbEl("div", { class: "ea-prog" }, cur, seek, dur)),
    cbEl("div", { class: "ea-right" }, btn("queue", "Queue", showQueue), btn("volume", "Mute", () => { P.audio.muted = !P.audio.muted; bar(); }, P.audio.muted),
      cbEl("input", { type: "range", class: "ea-vol", min: 0, max: 100, value: Math.round(P.audio.volume * 100), title: "Volume", oninput: e => { P.audio.volume = e.target.value / 100; try { localStorage.setItem("ea-vol", P.audio.volume); } catch { } } })));
}
for (const ev of ["play", "pause"]) P.audio.addEventListener(ev, () => { bar(); markPlaying(); });
P.audio.addEventListener("timeupdate", () => pBar.ontime?.());
P.audio.addEventListener("loadedmetadata", () => pBar.ontime?.());
P.audio.addEventListener("error", () => { if (P.audio.src) cbToast("That song couldn't be played."); });
function markPlaying() { const id = P.queue[P.i]?.id; document.querySelectorAll(".ea-row").forEach(r => r.classList.toggle("playing", r.dataset.id === id && !P.audio.paused)); }
function showQueue() {
  const list = cbEl("div", { class: "ea-queue" }, ...P.queue.map((t, i) => cbEl("button", { class: "ea-qrow" + (i === P.i ? " on" : ""), onclick: () => { P.i = i; load(true); document.querySelector(".scrim")?.dispatchEvent(new MouseEvent("mousedown")); } },
    cbEl("div", { class: "mc-art sm", style: coverStyle(t) }), cbEl("span", { class: "grow", text: t.title }), cbEl("span", { class: "muted small", text: artistOf(t) }))));
  cbDialog("Queue", P.queue.length ? list : cbEl("p", { class: "muted", text: "Nothing queued." }), [{ label: "Clear", result: "clear" }, { label: "Close", cls: "primary", result: true }]).then(v => { if (v === "clear") { P.queue = P.queue.slice(P.i, P.i + 1); P.i = 0; bar(); } });
}
async function like(t) {
  const st = STATS[t.id] ||= { likes: 0, mine: null };
  try { await mcVote(t.id, st.mine, 1); st.mine = st.mine === 1 ? null : 1; cbToast(st.mine === 1 ? "Added to Liked songs" : "Removed from Liked songs"); bar(); document.querySelectorAll(`.ea-row[data-id="${t.id}"] .ea-like`).forEach(b => b.classList.toggle("on", st.mine === 1)); } catch (e) { hubErr(e); }
}
const artistHref = t => t.artist ? "#a=" + encodeURIComponent(t.artist) : "#ch=" + t.owner;

/* ── views ── */
function table(list, opts = {}) {
  if (!list.length) return opts.empty || cbEl("div", { class: "muted small", text: "No songs here yet." });
  const rows = list.map((t, i) => {
    const r = cbEl("div", { class: "ea-row", "data-id": t.id, role: "button", tabindex: 0, ondblclick: () => play(list, i), onkeydown: e => { if (e.key === "Enter") play(list, i); } },
      cbEl("span", { class: "ea-n" }, cbEl("span", { class: "num", text: i + 1 }), cbEl("button", { class: "icon-btn ea-rp", title: "Play", html: cbIcon("play"), onclick: () => play(list, i) })),
      cbEl("div", { class: "ea-tt" }, cbEl("div", { class: "mc-art sm", style: coverStyle(t) }), cbEl("div", {}, cbEl("b", { text: t.title }), cbEl("a", { class: "muted small", href: artistHref(t), text: artistOf(t) }))),
      cbEl("span", { class: "muted small ea-al", text: t.album || "" }),
      cbEl("span", { class: "muted small ea-pl", text: mcCount(t.views) + " plays" }),
      cbEl("button", { class: "icon-btn ea-like" + (STATS[t.id]?.mine === 1 ? " on" : ""), title: "Like", html: cbIcon("heart"), onclick: () => like(t) }),
      cbEl("span", { class: "muted small", text: mcTime(t.duration) }),
      cbEl("button", { class: "icon-btn", title: "More", html: cbIcon("more"), onclick: e => menu(e.currentTarget, t, opts.playlist) }));
    return r;
  });
  return cbEl("div", { class: "ea-table" }, cbEl("div", { class: "ea-row head" }, cbEl("span", { text: "#" }), cbEl("span", { text: "Title" }), cbEl("span", { class: "ea-al", text: "Album" }), cbEl("span", { class: "ea-pl", text: "" }), cbEl("span"), cbEl("span", { html: cbIcon("clock") }), cbEl("span")), ...rows);
}
async function menu(anchor, t, pl) {
  const mine = t.owner === CB_USER.id;
  const items = [{ label: "Play next", icon: "play", run: () => { if (!P.queue.length) return play([t], 0); P.queue.splice(P.i + 1, 0, t); cbToast("Plays next"); } },
    { label: "Add to queue", icon: "queue", run: () => { if (!P.queue.length) return play([t], 0); P.queue.push(t); cbToast("Added to the queue"); } },
    { label: "Add to playlist", icon: "list", run: async () => cbMenuAt(anchor, await mcSaveTo(t)) },
    { label: "Copy link", icon: "link", run: () => mcShare(t, "earcandy.html") }];
  if (pl && pl.owner === CB_USER.id) items.push({ label: "Remove from this playlist", icon: "close", run: async () => { await mcQ(sb.from("mc_playlists").update({ items: pl.items.filter(x => x !== t.id), updated_at: new Date().toISOString() }).eq("id", pl.id)).catch(hubErr); render(); } });
  if (mine) items.push({ label: "Edit details", icon: "edit", run: () => mcEdit(t).then(ok => ok && render(), hubErr) }, { label: "Delete", icon: "trash", run: () => mcDelete(t).then(ok => ok && render(), hubErr) });
  else items.push({ label: "Report", icon: "flag", run: () => mcReport(t) });
  cbMenuAt(anchor, items);
}
function tiles(list) {
  return cbEl("div", { class: "ea-tiles" }, ...list.map((t, i) => cbEl("div", { class: "ea-tile", onclick: () => play(list, i) },
    cbEl("div", { class: "mc-art lg", style: coverStyle(t) }, cbEl("span", { class: "ea-tplay", html: cbIcon("play") })), cbEl("b", { text: t.title }), cbEl("span", { class: "muted small", text: artistOf(t) }))));
}
async function withStats(list) { Object.assign(STATS, await mcStats(list.map(t => t.id))); await hubPeople(list.map(t => t.owner)); return list; }
function head(title, sub, list, extra) {
  return cbEl("div", { class: "ea-head" }, cbEl("div", { class: "mc-art xl", style: { background: mcArt(title) } }, cbEl("span", { html: cbIcon("music") })),
    cbEl("div", { class: "grow" }, cbEl("div", { class: "muted small", text: sub }), cbEl("h2", { text: title }),
      cbEl("div", { class: "ea-hbtns" }, list?.length ? cbEl("button", { class: "ea-play big", title: "Play", html: cbIcon("play"), onclick: () => play(list, 0) }) : null,
        list?.length > 1 ? cbEl("button", { class: "btn ghost", html: cbIcon("shuffle") + "<span>Shuffle</span>", onclick: () => { P.shuffle = true; play(list, Math.floor(Math.random() * list.length)); } }) : null, extra)));
}
async function render() {
  const r = route(), v = UI.view = hubView(UI.view);
  const k = r.v || (Object.keys(r).length ? "" : "home");
  const lists = await mcQ(sb.from("mc_playlists").select("*").eq("owner", CB_USER.id).eq("kind", "track").order("updated_at", { ascending: false })).catch(() => []);
  const nav = cbEl("div", { class: "ml-side ea-nav" }, ...[["home", "Home", "home"], ["liked", "Liked songs", "heart"], ["mine", "Your uploads", "upload"]]
    .map(([key, n, i]) => cbEl("button", { class: "ml-f" + (k === key ? " on" : ""), onclick: () => { location.hash = "v=" + key; } }, cbIconEl(i), cbEl("span", { text: n }))),
    cbEl("div", { class: "cap", text: "Playlists" }), ...lists.map(p => cbEl("button", { class: "ml-f" + (r.p === p.id ? " on" : ""), onclick: () => { location.hash = "p=" + p.id; } }, cbIconEl("list"), cbEl("span", { text: p.name }))),
    cbEl("button", { class: "ml-f", onclick: async () => { const n = await cbPrompt("New playlist", "", "Name"); if (!n) return; const [p] = await mcQ(sb.from("mc_playlists").insert({ kind: "track", name: n.slice(0, 80) }).select()).catch(e => (hubErr(e), [])); if (p) location.hash = "p=" + p.id; } }, cbIconEl("plus"), cbEl("span", { text: "New playlist" })),
    cbEl("div", { class: "grow" }), cbEl("button", { class: "btn primary", html: cbIcon("upload") + "<span>Upload a song</span>", onclick: upload }));
  const main = cbEl("div", { class: "ea-main" });
  v.append(cbEl("div", { class: "ml-wrap ea-wrap" }, nav, main));
  try {
    if (r.t) {   // shared link to one song
      const [t] = await mcQ(tracks().eq("id", r.t)); if (!t) return main.append(hubEmpty("music", "This song isn't available", "It may be private, or it was deleted."));
      await withStats([t]); UI.title.textContent = t.title;
      main.append(head(t.title, artistOf(t) + (t.album ? " · " + t.album : ""), [t]), t.body ? cbEl("p", { class: "ea-notes", text: t.body }) : null, table([t]));
      const box = mcComments(t); main.append(cbEl("h3", { class: "ec-h", text: "Comments" }), box);
      return;
    }
    if (r.q) {
      UI.title.textContent = `Results for “${r.q}”`; const term = r.q.replace(/[%_,()]/g, " ").trim();
      const l = await withStats(await mcQ(tracks().eq("visibility", "public").or(`title.ilike.%${term}%,artist.ilike.%${term}%,album.ilike.%${term}%,genre.ilike.%${term}%`).order("views", { ascending: false }).limit(100)));
      return main.append(table(l, { empty: hubEmpty("search", "Nothing found", "Try a song, artist, album or genre.") }));
    }
    if (r.a) {
      const l = await withStats(await mcQ(tracks().eq("artist", r.a).neq("visibility", "private").order("created_at", { ascending: false }).limit(200)));
      UI.title.textContent = r.a; return main.append(head(r.a, "Artist", l), table(l));
    }
    if (r.ch) {
      const l = await withStats(await mcQ(tracks().eq("owner", r.ch).order("created_at", { ascending: false }).limit(200)));
      await hubPeople([r.ch]); UI.title.textContent = hubWho(r.ch); return main.append(head(hubWho(r.ch), "Uploads by", l), table(l));
    }
    if (r.p) {
      const [p] = await mcQ(sb.from("mc_playlists").select("*").eq("id", r.p));
      if (!p) return main.append(hubEmpty("list", "Playlist not found", "It may be private."));
      const got = p.items.length ? await mcQ(tracks().in("id", p.items)) : [];
      const l = await withStats(p.items.map(i => got.find(t => t.id === i)).filter(Boolean));
      UI.title.textContent = p.name;
      const mine = p.owner === CB_USER.id;
      const extra = mine ? cbEl("button", { class: "icon-btn", title: "Playlist options", html: cbIcon("more"), onclick: e => cbMenuAt(e.currentTarget, [
        { label: "Rename", icon: "edit", run: async () => { const n = await cbPrompt("Rename playlist", p.name); if (n) { await mcQ(sb.from("mc_playlists").update({ name: n.slice(0, 80) }).eq("id", p.id)).catch(hubErr); render(); } } },
        { label: p.public ? "Make private" : "Make public", icon: "lock", run: async () => { await mcQ(sb.from("mc_playlists").update({ public: !p.public }).eq("id", p.id)).catch(hubErr); render(); } },
        { label: "Copy link", icon: "link", run: () => navigator.clipboard?.writeText(new URL("earcandy.html#p=" + p.id, location.href).href).then(() => cbToast("Link copied")) },
        { label: "Delete playlist", icon: "trash", run: async () => { if (await cbConfirm("Delete this playlist?", "The songs stay; only the list goes.", "Delete", true)) { await mcQ(sb.from("mc_playlists").delete().eq("id", p.id)).catch(hubErr); location.hash = "v=home"; } } }]) }) : null;
      return main.append(head(p.name, `Playlist · ${l.length} songs${p.public ? " · public" : ""}`, l, extra), table(l, { playlist: p, empty: hubEmpty("list", "Nothing here yet", "Add songs with ⋯ → Add to playlist.") }));
    }
    if (k === "liked") {
      UI.title.textContent = "Liked songs";
      const ids = (await mcQ(sb.from("mc_votes").select("media_id").eq("user_id", CB_USER.id).eq("v", 1))).map(x => x.media_id);
      const l = await withStats(ids.length ? await mcQ(tracks().in("id", ids)) : []);
      return main.append(head("Liked songs", "Playlist", l), table(l, { empty: hubEmpty("heart", "Songs you like show up here", "Tap the heart on any song.") }));
    }
    if (k === "mine") {
      UI.title.textContent = "Your uploads";
      const l = await withStats(await mcQ(tracks().eq("owner", CB_USER.id).order("created_at", { ascending: false })));
      return main.append(cbEl("div", { class: "muted small ec-quota", text: "Each account can keep up to 250 MB of songs and videos (50 MB per file). MP3, M4A, OGG, FLAC and WAV work." }),
        table(l, { empty: hubEmpty("upload", "You haven't uploaded any songs", "Upload your own music, up to 50 MB a song.", cbEl("button", { class: "btn primary", text: "Upload a song", onclick: upload })) }));
    }
    UI.title.textContent = "EarCandy";
    const [fresh, top] = await Promise.all([mcQ(tracks().eq("visibility", "public").order("created_at", { ascending: false }).limit(12)), mcQ(tracks().eq("visibility", "public").order("views", { ascending: false }).limit(50))]);
    await withStats([...fresh, ...top]);
    if (!fresh.length) return main.append(hubEmpty("music", "No music yet", "Upload the first song.", cbEl("button", { class: "btn primary", text: "Upload a song", onclick: upload })));
    const hour = new Date().getHours();
    const genres = [...new Set(top.map(t => t.genre).filter(Boolean))].slice(0, 10);
    main.append(cbEl("h2", { class: "ec-h", text: hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening" }),
      genres.length ? cbEl("div", { class: "ec-chips" }, ...genres.map(g => cbEl("a", { class: "chip", href: "#q=" + encodeURIComponent(g), text: g }))) : null,
      cbEl("h3", { class: "ec-h", text: "New releases" }), tiles(fresh), cbEl("h3", { class: "ec-h", text: "Most played" }), table(top));
  } catch (e) { hubErr(e); main.append(hubEmpty("music", "Couldn't load music", e.message)); }
  markPlaying();
}
async function upload() { const t = await mcUploadDialog("track"); if (t) { location.hash = "v=mine"; render(); } }

(async () => {
  UI = await hubBoot("EarCandy");
  UI.search = cbEl("input", { class: "field ec-search", type: "search", placeholder: "Songs, artists, albums", onkeydown: e => { if (e.key === "Enter" && e.target.value.trim()) location.hash = "q=" + encodeURIComponent(e.target.value.trim()); } });
  UI.actions.append(UI.search);
  document.querySelector(".hub-main").append(pBar);
  addEventListener("keydown", e => { if (e.key === " " && !e.target.closest("input,textarea,select,button,[contenteditable]") && P.queue.length) { e.preventDefault(); P.audio.paused ? P.audio.play() : P.audio.pause(); } });
  addEventListener("hashchange", render);
  render();
})();
