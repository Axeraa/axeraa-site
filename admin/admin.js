{
  const OWNER = "Axeraa", SITE = "axeraa-site", NOTES = "axeraa-notes", FILE = "content.json", NOTES_FILE = "notes.json", BRANCH = "main";
  const VAULT = "axera-vault", SESSION = "axera-token", IDLE_MS = 30 * 60 * 1000;
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

  const BLANK = {
    "about": { label:{ja:"",en:""}, value:{ja:"",en:""} },
    "projects": { title:{ja:"",en:""}, desc:{ja:"",en:""}, url:"", tags:"" },
    "credentials": { title:{ja:"",en:""}, note:{ja:"",en:""}, issuer:"", year:"", url:"" },
    "music.releases": { title:"", year:"", url:"" },
    "setup": { label:{ja:"",en:""}, value:"" },
    "links": { name:"", url:"", copy:"", note:{ja:"",en:""} }
  };

  let token = "", usingVault = false;
  let sha = "", state = null, dirty = false, discardArmed = false, siteLoaded = false, savingSite = false;
  let notes = null, notesSha = null, nDirty = false, saving = false, again = false, conflict = false, saveTimer = 0, doneOpen = false;

  // ---------- helpers ----------
  const enc = s => { let bin = ""; for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b); return btoa(bin); };
  const dec = b => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\s/g, "")), c => c.charCodeAt(0)));
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const get = p => p.split(".").reduce((o, k) => o == null ? undefined : o[k], state);
  const set = (p, v) => {
    const ks = p.split("."); let o = state;
    ks.slice(0, -1).forEach((k, i) => { if (o[k] == null || typeof o[k] !== "object") o[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; o = o[k]; });
    o[ks[ks.length - 1]] = v;
  };
  const fid = p => "f-" + p.replace(/\./g, "-");
  function say(sel, msg, kind) { const el = $(sel); el.textContent = msg || ""; el.className = "status" + (kind ? " " + kind : ""); }
  const setStatus = (msg, kind) => say("#status", msg, kind);
  function markDirty() {
    dirty = true; discardArmed = false; $("#discard").textContent = "Discard changes";
    setStatus("Unsaved changes");
    try { localStorage.setItem("axera-draft", JSON.stringify(state)); } catch {}
    updatePub();
  }

  async function gh(repo, path, method = "GET", body) {
    const r = await fetch(`https://api.github.com/repos/${OWNER}/${repo}${path}`, {
      method, cache: "no-store",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; try { e.detail = (await r.json()).message; } catch {} throw e; }
    return r.json();
  }
  const why = e => e.detail || e.message;

  async function checkToken(tok) {
    try {
      const r = await fetch(`https://api.github.com/repos/${OWNER}/${SITE}`, { cache: "no-store", headers: { Authorization: `Bearer ${tok}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" } });
      if (r.status === 401) return "GitHub rejected that token. Check that you copied all of it and that it hasn't expired.";
      if (!r.ok) return `GitHub answered with an error (HTTP ${r.status}). Try again in a moment.`;
      return "";
    } catch { return "Couldn't reach GitHub. Check your connection and try again."; }
  }

  // ---------- token vault: the token is stored encrypted with a key made from the passphrase ----------
  async function keyFrom(pass, salt) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function sealToken(tok, pass) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFrom(pass, salt), new TextEncoder().encode(tok));
    localStorage.setItem(VAULT, JSON.stringify({ v: 1, salt: b64(salt), iv: b64(iv), ct: b64(ct) }));
  }
  async function openVault(pass) {
    const v = JSON.parse(localStorage.getItem(VAULT));
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(v.iv) }, await keyFrom(pass, unb64(v.salt)), unb64(v.ct));
    return new TextDecoder().decode(pt);
  }
  const hasVault = () => { try { return !!localStorage.getItem(VAULT); } catch { return false; } };

  // ---------- form pieces ----------
  function txt(p, label, o = {}) {
    return `<div class="field"><label for="${fid(p)}">${label}</label><input id="${fid(p)}" data-p="${p}" type="${o.type || "text"}" value="${esc(get(p))}"${o.ph ? ` placeholder="${esc(o.ph)}"` : ""}${o.mono ? ` class="mono"` : ""}></div>`;
  }
  function area(p, label) {
    return `<div class="field"><label for="${fid(p)}">${label}</label><textarea id="${fid(p)}" data-p="${p}">${esc(get(p))}</textarea></div>`;
  }
  function bi(p, label, long) {
    const one = (l, name) => long ? area(`${p}.${l}`, `${label} <b>${name}</b>`) : txt(`${p}.${l}`, `${label} <b>${name}</b>`);
    return `<div class="pair">${one("ja", "日本語")}${one("en", "English")}</div>`;
  }
  function sel(p, label, opts) {
    const v = get(p);
    return `<div class="field"><label for="${fid(p)}">${label}</label><select id="${fid(p)}" data-p="${p}">${opts.map(([val, name]) => `<option value="${val}"${v === val ? " selected" : ""}>${name}</option>`).join("")}</select></div>`;
  }
  function list(p, noun, fn) {
    const arr = get(p) || [];
    const items = arr.map((_, i) => `
      <div class="item">
        <div class="itemhead"><b>${noun[0].toUpperCase() + noun.slice(1)} ${i + 1}</b>
          <span>
            <button type="button" class="btn sm" data-move="${p}|${i}|-1"${i === 0 ? " disabled" : ""}>Move up</button>
            <button type="button" class="btn sm" data-move="${p}|${i}|1"${i === arr.length - 1 ? " disabled" : ""}>Move down</button>
            <button type="button" class="btn sm danger" data-del="${p}|${i}">Remove</button>
          </span>
        </div>
        ${fn(`${p}.${i}`)}
      </div>`).join("");
    return `<div class="listhead"><h3>${arr.length} ${noun}${arr.length === 1 ? "" : "s"}</h3><button type="button" class="btn sm" data-add="${p}">Add ${noun}</button></div>
      ${items || `<p class="hint">None yet. A section with nothing in it is hidden on the site.</p>`}`;
  }

  function renderForm() {
    $("#form").innerHTML = `
      <section class="sec">
        <h2>General</h2>
        <p class="hint">The name and line of text at the top of the page.</p>
        ${txt("name", "Name")}
        ${bi("intro", "Intro", true)}
        ${bi("tagline", "Second line under the intro (optional)", true)}
        ${sel("defaultLang", "Language visitors see first", [["ja", "日本語"], ["en", "English"]])}
        ${bi("footer", "Footer")}
        ${txt("background", "Background image", { ph: "bg.webp" })}
        <p class="hint" style="margin-top:-6px">A file in the repo (like bg.webp) or a full https:// link. Leave empty for no background.</p>
      </section>
      <section class="sec">
        <h2>Section titles</h2>
        <p class="hint">The small labels on the left of each section.</p>
        ${bi("labels.about", "About")}${bi("labels.projects", "Projects")}${bi("labels.credentials", "Education & certifications")}${bi("labels.music", "Music")}${bi("labels.setup", "Setup")}${bi("labels.links", "Links")}
      </section>
      <section class="sec">
        <h2>About</h2>
        <p class="hint">Short facts shown as label and text, like Languages or Work.</p>
        ${list("about", "fact", p => bi(p + ".label", "Label") + bi(p + ".value", "Text", true))}
      </section>
      <section class="sec">
        <h2>Projects</h2>
        ${list("projects", "project", p => (get(p + ".id") ? `<p class="hint">Linked to a project on your dashboard. Its status follows the dashboard.</p>` : "") + bi(p + ".title", "Title") + bi(p + ".desc", "Description", true) + `<div class="pair">${txt(p + ".url", "Link (optional)", { type: "url", ph: "https://" })}${txt(p + ".tags", "Tags (optional)", { ph: "Python, Linux" })}</div>` + sel(p + ".status", "Status shown on the site", [["", "None"], ["idea", "Idea"], ["doing", "In progress"], ["done", "Done"]]))}
      </section>
      <section class="sec">
        <h2>Education &amp; certifications</h2>
        ${list("credentials", "credential", p => bi(p + ".title", "Title") + bi(p + ".note", "Note (optional)") + `<div class="pair">${txt(p + ".issuer", "Issued by (optional)", { ph: "CompTIA" })}${txt(p + ".year", "Year (optional)")}</div>` + txt(p + ".url", "Link (optional)", { type: "url", ph: "https://" }))}
      </section>
      <section class="sec">
        <h2>Music</h2>
        ${bi("music.text", "Text", true)}
        <div class="pair">${txt("music.url", "Spotify link", { type: "url", ph: "https://open.spotify.com/…" })}<div></div></div>
        ${bi("music.linkText", "Link text")}
        ${list("music.releases", "release", p => `<div class="pair">${txt(p + ".title", "Title")}${txt(p + ".year", "Year (optional)")}</div>${txt(p + ".url", "Link (optional)", { type: "url", ph: "https://" })}`)}
      </section>
      <section class="sec">
        <h2>Setup</h2>
        ${list("setup", "item", p => bi(p + ".label", "Label") + txt(p + ".value", "Value", { mono: true, ph: "CachyOS" }))}
      </section>
      <section class="sec">
        <h2>Contact & links</h2>
        <p class="hint">Give a link, or a username for visitors to copy (like a Discord name).</p>
        ${list("links", "link", p => txt(p + ".name", "Name", { ph: "GitHub" }) + `<div class="pair">${txt(p + ".url", "Link", { type: "url", ph: "https://" })}${txt(p + ".copy", "Or username to copy", { mono: true, ph: ".axera" })}</div>` + bi(p + ".note", "Note (optional)"))}
        <div class="pair">${txt("pgp.fingerprint", "PGP fingerprint", { mono: true, ph: "9886 097D B733 E900 ..." })}${txt("pgp.key", "PGP public key file or link", { mono: true, ph: "pgp.asc" })}</div>
        <p class="hint">The key file itself is pgp.asc in the site's repo. To switch keys, replace that file on GitHub and update the fingerprint here.</p>
      </section>
      <section class="sec">
        <h2>Raw JSON</h2>
        <details id="rawBox">
          <summary>Edit the content file directly</summary>
          <div class="field"><label for="raw">content.json</label><textarea id="raw" class="mono" rows="18" spellcheck="false"></textarea></div>
          <button type="button" class="btn sm" id="applyRaw">Apply JSON</button>
          <p class="status" id="rawStatus"></p>
        </details>
      </section>`;
  }

  // ---------- events ----------
  $("#form").addEventListener("input", e => {
    const p = e.target.dataset.p; if (!p) return;
    set(p, e.target.value); markDirty();
  });
  $("#form").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.add) {
      const arr = get(b.dataset.add) || []; arr.push(structuredClone(BLANK[b.dataset.add])); set(b.dataset.add, arr);
      markDirty(); renderForm();
      const items = document.querySelectorAll(`[data-p^="${b.dataset.add}.${arr.length - 1}."]`); if (items[0]) items[0].focus();
    } else if (b.dataset.del) {
      const [p, i] = b.dataset.del.split("|"); get(p).splice(+i, 1); markDirty(); renderForm();
    } else if (b.dataset.move) {
      const [p, i, d] = b.dataset.move.split("|"), arr = get(p), a = +i, z = a + +d;
      if (z < 0 || z >= arr.length) return;
      [arr[a], arr[z]] = [arr[z], arr[a]]; markDirty(); renderForm();
    } else if (b.id === "applyRaw") {
      try { state = JSON.parse($("#raw").value); markDirty(); renderForm(); setStatus("Applied the JSON. Save to publish it."); }
      catch (err) { const s = $("#rawStatus"); s.textContent = "That isn't valid JSON: " + err.message; s.className = "status err"; }
    }
  });
  $("#form").addEventListener("toggle", e => {
    if (e.target.id === "rawBox" && e.target.open) $("#raw").value = JSON.stringify(state, null, 2);
  }, true);

  // ---------- website editor ----------
  async function load() {
    const d = await gh(SITE, `/contents/${FILE}?ref=${BRANCH}`);
    sha = d.sha; state = JSON.parse(dec(d.content)); dirty = false;
    if (!Array.isArray(state.projects)) state.projects = [];
    try { localStorage.setItem("axera-draft", JSON.stringify(state)); } catch {}
    renderForm(); updatePub();
    if (notes && !$("#dash").hidden) renderDash();
  }
  async function loadSite() {
    setStatus("Loading the site content…");
    try { await load(); siteLoaded = true; setStatus("Up to date with the live site"); }
    catch (e) {
      setStatus(e.status === 401 ? "GitHub rejected the token. It may have expired. Lock the panel, forget this device and sign in with a new token."
        : e.status === 403 || e.status === 404 ? "This token can't open content.json in Axeraa/axeraa-site. Give it access to that repo with Contents set to Read and write."
        : `Couldn't reach GitHub (${why(e)}). Open the Website tab again to retry.`, "err");
    }
  }

  async function saveSite() {
    if (!dirty) { setStatus("Nothing to save. Everything matches the live site."); return true; }
    if (savingSite) return false;
    savingSite = true; $("#save").disabled = true; $("#publish").disabled = true;
    setStatus("Saving…"); say("#pubMsg", "Publishing…");
    try {
      const r = await gh(SITE, `/contents/${FILE}`, "PUT", { message: "Update site content from admin panel", content: enc(JSON.stringify(state, null, 2) + "\n"), sha, branch: BRANCH });
      sha = r.content.sha; dirty = false;
      setStatus("Saved. The live site updates in about a minute.", "ok");
      updatePub("Published. The live site updates in about a minute.");
      return true;
    } catch (e) {
      const msg = e.status === 409 || e.status === 422
        ? "Not saved: the site content on GitHub changed since you opened the panel. Open the Website tab, copy anything you need from Raw JSON, then discard and try again."
        : e.status === 401 || e.status === 403 ? "Not saved: GitHub refused the token. It needs Contents: Read and write on axeraa-site."
        : "Not saved: " + why(e);
      setStatus(msg, "err"); updatePub(); say("#pubMsg", msg, "err");
      return false;
    } finally { savingSite = false; $("#save").disabled = false; $("#publish").disabled = false; }
  }
  $("#save").addEventListener("click", saveSite);
  $("#publish").addEventListener("click", saveSite);

  // The bar on the dashboard that says the website has changes waiting to be published.
  let pubTimer = 0;
  function updatePub(done) {
    clearTimeout(pubTimer);
    const bar = $("#pubBar");
    if (done) {
      bar.hidden = false; $("#publish").hidden = true; say("#pubMsg", done, "ok");
      pubTimer = setTimeout(() => updatePub(), 6000); return;
    }
    $("#publish").hidden = false;
    bar.hidden = !dirty;
    if (dirty) say("#pubMsg", "Website changes aren't published yet.");
  }

  $("#discard").addEventListener("click", async () => {
    if (dirty && !discardArmed) { discardArmed = true; $("#discard").textContent = "Click again to discard"; return; }
    discardArmed = false; $("#discard").textContent = "Discard changes";
    setStatus("Reloading from GitHub…");
    try { await load(); setStatus("Up to date with the live site"); } catch (e) { setStatus("Couldn't reload: " + why(e), "err"); }
  });

  // ---------- dashboard: reminders, projects, notes (saved to the private repo) ----------
  const pad = n => String(n).padStart(2, "0");
  const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const uid = () => crypto.getRandomValues(new Uint32Array(2)).reduce((s, n) => s + n.toString(36), "");
  const EMPTY = () => ({ version: 1, reminders: [], projects: [], notes: [] });
  const fmt = iso => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const STATUSES = [["doing", "In progress"], ["idea", "Idea"], ["done", "Done"]];

  let dashFn = null;
  function setDash(msg, kind, act) {
    say("#dashStatus", msg, kind);
    const b = $("#dashAct"); b.hidden = !act;
    if (act) { b.textContent = act.label; dashFn = act.fn; }
  }

  async function loadNotes() {
    $("#dashBody").innerHTML = ""; conflict = false; nDirty = false;
    setDash("Loading your notes…");
    try {
      const d = await gh(NOTES, `/contents/${NOTES_FILE}`);
      notes = { ...EMPTY(), ...JSON.parse(dec(d.content)) }; notesSha = d.sha;
    } catch (e) {
      if (e.status === 404) {
        try { await gh(NOTES, ""); notes = EMPTY(); notesSha = null; }
        catch (e2) {
          return setDash(e2.status === 404 || e2.status === 403
            ? "Can't open the private Axeraa/axeraa-notes repo. Make sure it exists and your token includes it, with Contents set to Read and write."
            : `Couldn't reach GitHub (${why(e2)}).`, "err", { label: "Try again", fn: loadNotes });
        }
      } else {
        return setDash(e.status === 403 ? "This token can't read Axeraa/axeraa-notes. Add that repo to the token with Contents set to Read and write."
          : `Couldn't load your notes (${why(e)}).`, "err", { label: "Try again", fn: loadNotes });
      }
    }
    renderDash(); setDash(notesSha ? "All changes saved" : "Nothing saved yet. Anything you add saves automatically.");
  }

  function renderDash() {
    const t = isoDay(new Date()), tm = isoDay(new Date(Date.now() + 864e5));
    const by = (a, b) => (a.due || "9999") < (b.due || "9999") ? -1 : (a.due || "9999") > (b.due || "9999") ? 1 : 0;
    const open = notes.reminders.filter(r => !r.done).sort(by), done = notes.reminders.filter(r => r.done);
    const tag = d => !d ? "" : d < t ? `<span class="tag over">Overdue</span>` : d === t ? `<span class="tag today">Today</span>` : d === tm ? `<span class="tag">Tomorrow</span>` : "";
    const rem = r => `<li class="rem${r.done ? " done" : ""}" data-kind="reminders" data-id="${esc(r.id)}">
        <input type="checkbox" data-act="toggle"${r.done ? " checked" : ""} aria-label="Done">
        <input class="plain" data-k="text" value="${esc(r.text)}" aria-label="Reminder">
        ${r.done ? "" : tag(r.due)}
        <input class="plain due" type="date" data-k="due" value="${esc(r.due)}" aria-label="Due date">
        <button type="button" class="btn sm danger" data-act="del">Delete</button>
      </li>`;
    const order = Object.fromEntries(STATUSES.map(([v], i) => [v, i]));
    const projects = [...notes.projects].sort((a, b) => (order[a.status] ?? 1) - (order[b.status] ?? 1));
    const proj = p => {
      const i = siteIdx(p.id), sp = i < 0 ? "" : `projects.${i}`;
      const f = (k, label, o = {}) => {
        const v = esc(get(`${sp}.${k}`)), id = `sp-${esc(p.id)}-${k.replace(".", "-")}`;
        return `<div class="pf"><label for="${id}">${label}</label>${o.area
          ? `<textarea id="${id}" data-sp="${sp}.${k}" rows="2">${v}</textarea>`
          : `<input id="${id}" data-sp="${sp}.${k}" value="${v}"${o.ph ? ` placeholder="${esc(o.ph)}"` : ""}${o.type ? ` type="${o.type}"` : ""}>`}</div>`;
      };
      return `<article class="card" data-kind="projects" data-id="${esc(p.id)}" data-status="${esc(p.status)}">
        <input class="plain title" data-k="title" value="${esc(p.title)}" placeholder="Untitled project" aria-label="Project name">
        <textarea class="plain" data-k="body" placeholder="Private notes, links, next steps" aria-label="Project notes">${esc(p.body)}</textarea>
        <label class="onsite"><input type="checkbox" data-act="onsite"${i >= 0 ? " checked" : ""}${state ? "" : " disabled"}> Show on website</label>
        ${i >= 0 ? `<div class="pub">
          <p class="hint">What visitors see. Your private notes above stay private.</p>
          <div class="pf2">${f("title.en", "Title")}${f("title.ja", "Title <b>日本語</b>")}</div>
          <div class="pf2">${f("desc.en", "Description", { area: true })}${f("desc.ja", "Description <b>日本語</b>", { area: true })}</div>
          <div class="pf2">${f("url", "Link", { type: "url", ph: "https://" })}${f("tags", "Tags", { ph: "Linux, Python" })}</div>
        </div>` : ""}
        <div class="cardfoot"><select data-k="status" aria-label="Status">${STATUSES.map(([v, n]) => `<option value="${v}"${p.status === v ? " selected" : ""}>${n}</option>`).join("")}</select><button type="button" class="btn sm danger" data-act="del">Delete</button></div>
      </article>`;
    };
    const list = [...notes.notes].sort((a, b) => (b.updated || "").localeCompare(a.updated || ""));
    const note = n => `<article class="card" data-kind="notes" data-id="${esc(n.id)}">
        <input class="plain title" data-k="title" value="${esc(n.title)}" placeholder="Untitled" aria-label="Note title">
        <textarea class="plain" data-k="body" placeholder="Write something" aria-label="Note">${esc(n.body)}</textarea>
        <div class="cardfoot"><span class="hint">${n.updated ? "Edited " + esc(fmt(n.updated)) : ""}</span><button type="button" class="btn sm danger" data-act="del">Delete</button></div>
      </article>`;
    $("#dashBody").innerHTML = `
      <section class="sec">
        <h2>Reminders</h2>
        <form class="addrow" data-add="reminders">
          <input name="text" placeholder="Add a reminder" aria-label="New reminder" autocomplete="off">
          <input name="due" type="date" aria-label="Due date (optional)">
          <button class="btn" type="submit">Add</button>
        </form>
        ${open.length ? `<ul class="rems">${open.map(rem).join("")}</ul>` : `<p class="hint">No reminders. Add one above.</p>`}
        ${done.length ? `<details class="donebox" id="doneBox"${doneOpen ? " open" : ""}><summary>Done (${done.length})</summary><ul class="rems">${done.map(rem).join("")}</ul><button type="button" class="btn sm" data-act="cleardone">Clear done</button></details>` : ""}
      </section>
      <section class="sec">
        <h2>Projects</h2>
        <form class="addrow" data-add="projects">
          <input name="title" placeholder="Add a project you want to work on" aria-label="New project" autocomplete="off">
          <button class="btn" type="submit">Add</button>
        </form>
        ${state ? "" : `<p class="hint">Showing projects on the website needs the site content, which hasn't loaded. Open the Website tab to see why.</p>`}
        ${projects.length ? `<div class="cards">${projects.map(proj).join("")}</div>` : `<p class="hint">No projects yet. Add one above.</p>`}
      </section>
      <section class="sec">
        <div class="listhead"><h2>Notes</h2><button type="button" class="btn sm" data-act="newnote">New note</button></div>
        ${list.length ? `<div class="cards">${list.map(note).join("")}</div>` : `<p class="hint">No notes yet.</p>`}
      </section>`;
    document.querySelectorAll("#dashBody textarea").forEach(grow);
  }
  function grow(el) { el.style.height = "auto"; el.style.height = el.scrollHeight + 2 + "px"; }

  const siteIdx = id => state && Array.isArray(state.projects) ? state.projects.findIndex(x => x.id === id) : -1;
  function unlink(id) { const i = siteIdx(id); if (i >= 0) { state.projects.splice(i, 1); markDirty(); } }

  function itemOf(el) {
    const box = el.closest("[data-id]"); if (!box || !notes) return [];
    const arr = notes[box.dataset.kind]; return [arr, arr.find(x => x.id === box.dataset.id), box];
  }
  function touch() {
    nDirty = true; if (conflict) return;
    setDash("Unsaved changes"); clearTimeout(saveTimer); saveTimer = setTimeout(saveNotes, 1200);
  }
  async function saveNotes() {
    clearTimeout(saveTimer);
    if (!notes || !nDirty || conflict) return;
    if (saving) { again = true; return; }
    saving = true; nDirty = false; setDash("Saving…");
    const body = { message: "Update notes", content: enc(JSON.stringify(notes, null, 2) + "\n") };
    if (notesSha) body.sha = notesSha;
    try {
      const r = await gh(NOTES, `/contents/${NOTES_FILE}`, "PUT", body);
      notesSha = r.content.sha;
      if (!nDirty) setDash("All changes saved");
    } catch (e) {
      nDirty = true;
      if (e.status === 409 || e.status === 422) {
        conflict = true;
        setDash("Not saved: your notes changed on another device. Reload to get that version. Edits made here since the last save will be lost, so copy anything you need first.", "err", { label: "Reload notes", fn: loadNotes });
      } else {
        setDash(e.status === 401 || e.status === 403 ? "Not saved: GitHub refused the token. It may have expired, or it may not include axeraa-notes with Contents: Read and write."
          : `Not saved: couldn't reach GitHub (${why(e)}).`, "err", { label: "Try again", fn: saveNotes });
      }
    } finally {
      saving = false;
      if (again) { again = false; saveNotes(); }
    }
  }

  let undoSnap = null, undoTimer = 0;
  function snapshot() {
    undoSnap = { notes: structuredClone(notes), site: state ? structuredClone(state.projects) : null, dirty }; $("#undo").hidden = false;
    clearTimeout(undoTimer); undoTimer = setTimeout(() => { undoSnap = null; $("#undo").hidden = true; }, 10000);
  }
  $("#undo").addEventListener("click", () => {
    if (!undoSnap) return;
    const s = undoSnap; undoSnap = null; $("#undo").hidden = true;
    notes = s.notes;
    if (state && s.site) { state.projects = s.site; if (s.dirty) markDirty(); else { dirty = false; updatePub(); } }
    touch(); renderDash();
  });
  $("#dashAct").addEventListener("click", () => dashFn && dashFn());

  $("#dashBody").addEventListener("submit", e => {
    const f = e.target.closest("form[data-add]"); if (!f) return;
    e.preventDefault();
    const kind = f.dataset.add, main = f.querySelector("input[name=text], input[name=title]"), text = main.value.trim();
    if (!text) { main.focus(); return; }
    if (kind === "reminders") notes.reminders.push({ id: uid(), text, due: f.querySelector("input[name=due]").value, done: false });
    else notes.projects.push({ id: uid(), title: text, body: "", status: "idea" });
    touch(); renderDash();
    $(`#dashBody form[data-add=${kind}] input`).focus();
  });
  $("#dashBody").addEventListener("input", e => {
    if (e.target.dataset.sp) { set(e.target.dataset.sp, e.target.value); markDirty(); if (e.target.tagName === "TEXTAREA") grow(e.target); return; }
    const k = e.target.dataset.k; if (!k) return;
    const [, item, box] = itemOf(e.target); if (!item) return;
    item[k] = e.target.value;
    if (box.dataset.kind === "notes") item.updated = new Date().toISOString();
    if (e.target.tagName === "TEXTAREA") grow(e.target);
    touch();
  });
  $("#dashBody").addEventListener("change", e => {
    const t = e.target;
    if (t.dataset.act === "toggle") { const [, item] = itemOf(t); if (!item) return; item.done = t.checked; touch(); renderDash(); }
    else if (t.dataset.act === "onsite") {
      const [, item] = itemOf(t); if (!item || !state) return;
      if (t.checked) { state.projects.push({ id: item.id, title: { ja: "", en: item.title }, desc: { ja: "", en: "" }, url: "", tags: "", status: item.status }); markDirty(); }
      else unlink(item.id);
      renderDash();
      if (t.checked) $(`#dashBody [data-id="${item.id}"] .pub input`)?.focus();
    }
    else if (t.dataset.k === "status") {
      const [, item] = itemOf(t); const i = item ? siteIdx(item.id) : -1;
      if (i >= 0) { state.projects[i].status = item.status; markDirty(); }
      renderDash();
    }
    else if (t.dataset.k === "due") renderDash();
  });
  $("#dashBody").addEventListener("toggle", e => { if (e.target.id === "doneBox") doneOpen = e.target.open; }, true);
  $("#dashBody").addEventListener("click", e => {
    const b = e.target.closest("button[data-act]"); if (!b) return;
    if (b.dataset.act === "del") {
      const [arr, item] = itemOf(b); if (!item) return;
      snapshot(); arr.splice(arr.indexOf(item), 1);
      if (b.closest("[data-kind=projects]")) unlink(item.id);
      touch(); renderDash();
    } else if (b.dataset.act === "cleardone") {
      snapshot(); notes.reminders = notes.reminders.filter(r => !r.done); touch(); renderDash();
    } else if (b.dataset.act === "newnote") {
      const n = { id: uid(), title: "", body: "", updated: new Date().toISOString() };
      notes.notes.unshift(n); touch(); renderDash();
      $(`#dashBody [data-id="${n.id}"] .title`).focus();
    }
  });

  // ---------- tabs, sign in, unlock, lock ----------
  function showTab(name) {
    document.querySelectorAll(".tab").forEach(b => b.setAttribute("aria-current", b.dataset.tab === name ? "page" : "false"));
    $("#dash").hidden = name !== "dash"; $("#editor").hidden = name !== "site"; $("#savebar").hidden = name !== "site";
    if (name === "site") { if (!siteLoaded) loadSite(); else renderForm(); }
    if (name === "dash" && notes) renderDash();
  }
  $("#tabs").addEventListener("click", e => { const b = e.target.closest(".tab"); if (b) showTab(b.dataset.tab); });

  function showLogin(msg, kind) {
    const v = hasVault();
    $("#login").hidden = false; $("#unlockView").hidden = !v; $("#setupView").hidden = v;
    ["#tabs", "#lock", "#dash", "#editor", "#savebar"].forEach(s => $(s).hidden = true);
    say(v ? "#unlockStatus" : "#loginStatus", msg, kind);
    setTimeout(() => (v ? $("#pass") : $("#token")).focus(), 0);
  }
  function enter(tok) {
    token = tok; lastActive = Date.now();
    $("#login").hidden = true; $("#tabs").hidden = false; $("#lock").hidden = false;
    $("#lock").textContent = usingVault ? "Lock" : "Sign out";
    showTab("dash"); loadNotes(); loadSite();
  }
  async function lock(msg) {
    if (nDirty || saving) { await saveNotes(); }
    token = ""; notes = null; notesSha = null; state = null; sha = ""; siteLoaded = false; dirty = false; nDirty = false; conflict = false;
    $("#dashBody").innerHTML = ""; $("#form").innerHTML = ""; setDash(""); setStatus(""); updatePub();
    if (!usingVault) try { sessionStorage.removeItem(SESSION); } catch {}
    showLogin(msg);
  }

  $("#remember").addEventListener("change", e => { $("#passFields").hidden = !e.target.checked; });

  $("#loginForm").addEventListener("submit", async e => {
    e.preventDefault();
    const tok = $("#token").value.trim(), keep = $("#remember").checked, p1 = $("#newPass").value;
    if (!tok) return;
    if (keep && p1.length < 8) return say("#loginStatus", "Use a passphrase of at least 8 characters.", "err");
    if (keep && p1 !== $("#newPass2").value) return say("#loginStatus", "The two passphrases don't match.", "err");
    say("#loginStatus", "Checking the token with GitHub…");
    const bad = await checkToken(tok);
    if (bad) return say("#loginStatus", bad, "err");
    try {
      if (keep) { await sealToken(tok, p1); sessionStorage.removeItem(SESSION); }
      else sessionStorage.setItem(SESSION, tok);
    } catch {}
    ["#token", "#newPass", "#newPass2"].forEach(s => $(s).value = "");
    usingVault = keep; enter(tok);
  });

  $("#unlockForm").addEventListener("submit", async e => {
    e.preventDefault();
    say("#unlockStatus", "Unlocking…");
    let tok;
    try { tok = await openVault($("#pass").value); }
    catch { $("#pass").select(); return say("#unlockStatus", "Wrong passphrase.", "err"); }
    $("#pass").value = "";
    const bad = await checkToken(tok);
    if (bad) return say("#unlockStatus", bad + " If the token expired, forget this device and sign in with a new one.", "err");
    usingVault = true; enter(tok);
  });

  let forgetArmed = false;
  $("#forget").addEventListener("click", () => {
    if (!forgetArmed) { forgetArmed = true; $("#forget").textContent = "Click again to forget"; return; }
    forgetArmed = false; $("#forget").textContent = "Forget this device";
    try { localStorage.removeItem(VAULT); } catch {}
    showLogin("The saved token was removed from this browser.");
  });

  let lockArmed = false;
  $("#lock").addEventListener("click", () => {
    if (dirty && !lockArmed) {
      lockArmed = true; $("#lock").textContent = "Click again to lock";
      say("#pubMsg", "Website changes aren't published. Locking now throws them away.", "err");
      setStatus("You have unsaved website changes. Locking now throws them away.", "err"); return;
    }
    lockArmed = false;
    lock(usingVault ? "Locked." : "Signed out. The token was removed from this tab.");
  });

  let lastActive = Date.now();
  ["pointerdown", "keydown", "input"].forEach(t => addEventListener(t, () => { lastActive = Date.now(); }, true));
  setInterval(() => { if (token && usingVault && Date.now() - lastActive > IDLE_MS) lock("Locked after 30 minutes without use."); }, 30000);

  addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && token) {
      e.preventDefault();
      if (!$("#dash").hidden) saveNotes(); else if (!$("#editor").hidden) $("#save").click();
    }
  });
  addEventListener("beforeunload", e => { if (dirty || nDirty || saving) { e.preventDefault(); e.returnValue = ""; } });

  // ---------- start ----------
  try { localStorage.removeItem("axera-token"); } catch {}
  let held = ""; try { held = sessionStorage.getItem(SESSION) || ""; } catch {}
  if (held) checkToken(held).then(bad => bad ? (sessionStorage.removeItem(SESSION), showLogin(bad, "err")) : (usingVault = false, enter(held)));
  else showLogin();
}
