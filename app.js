{
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const safeUrl = u => { u = String(u || "").trim(); return /^(https?:|mailto:)/i.test(u) ? u : ""; };
  const UI = {
    ja: { sw:"EN", swLabel:"Switch to English", swLang:"en", copy:"コピー", copied:"コピーした", nav:"セクション", pgpKey:"公開鍵をダウンロード", fp:"フィンガープリント", status:{ idea:"アイデア", doing:"進行中", done:"完成" } },
    en: { sw:"日本語", swLabel:"日本語に切り替え", swLang:"ja", copy:"Copy", copied:"Copied", nav:"Sections", pgpKey:"Download public key", fp:"Fingerprint", status:{ idea:"Idea", doing:"In progress", done:"Done" } }
  };
  const FALLBACK = { defaultLang:"ja", name:"Axera", intro:{ ja:$("#intro").textContent, en:"" }, labels:{}, footer:{ ja:"© 2026 Axera", en:"© 2026 Axera" } };

  let C = null, lang = "ja";
  const t = o => o == null ? "" : typeof o === "object" ? (o[lang] || o[lang === "ja" ? "en" : "ja"] || "") : String(o);

  function section(id, label, body) {
    return body ? `<section class="row" id="${id}"><h2>${esc(t(label))}</h2><div class="body">${body}</div></section>` : "";
  }

  function render() {
    const ui = UI[lang], L = C.labels || {};
    document.documentElement.lang = lang;
    document.title = C.name || "Axera";
    $("#name").textContent = C.name || "Axera";
    $("#intro").textContent = t(C.intro);
    $("#tag").textContent = t(C.tagline);

    const about = (C.about || []).filter(a => t(a.value)).map(a => `<div><dt>${esc(t(a.label))}</dt><dd>${esc(t(a.value))}</dd></div>`).join("");

    const projects = (C.projects || []).filter(p => t(p.title)).map(p => {
      const u = safeUrl(p.url), title = esc(t(p.title));
      const meta = [ui.status[p.status], p.tags].map(x => String(x || "").trim()).filter(Boolean).map(esc).join(", ");
      return `<div class="item"><h3>${u ? `<a href="${esc(u)}">${title}</a>` : title}</h3>${t(p.desc) ? `<p>${esc(t(p.desc))}</p>` : ""}${meta ? `<p class="meta">${meta}</p>` : ""}</div>`;
    }).join("");

    const creds = (C.credentials || []).filter(c => t(c.title)).map(c => {
      const u = safeUrl(c.url), title = esc(t(c.title));
      const meta = [c.issuer, c.year].map(x => String(x || "").trim()).filter(Boolean).map(esc).join(", ");
      return `<div class="cred"><div><h3>${u ? `<a href="${esc(u)}">${title}</a>` : title}</h3>${t(c.note) ? `<p>${esc(t(c.note))}</p>` : ""}</div>${meta ? `<span class="meta">${meta}</span>` : ""}</div>`;
    }).join("");

    const m = C.music || {}, mu = safeUrl(m.url);
    const releases = (m.releases || []).filter(r => r.title).map(r => {
      const u = safeUrl(r.url);
      return `<li>${u ? `<a href="${esc(u)}">${esc(r.title)}</a>` : esc(r.title)}${r.year ? ` <span class="meta">${esc(r.year)}</span>` : ""}</li>`;
    }).join("");
    const music = (t(m.text) || releases || mu)
      ? `${t(m.text) ? `<p>${esc(t(m.text))}</p>` : ""}${releases ? `<ul class="rel">${releases}</ul>` : ""}${mu ? `<p><a href="${esc(mu)}">${esc(t(m.linkText) || "Spotify")}</a></p>` : ""}`
      : "";

    const setup = (C.setup || []).filter(s => s.value).map(s => `<div><dt>${esc(t(s.label))}</dt><dd>${esc(s.value)}</dd></div>`).join("");

    const links = (C.links || []).filter(l => l.name).map(l => {
      const u = safeUrl(l.url), note = t(l.note);
      const noteHtml = note ? `<span class="meta">${esc(note)}</span>` : "";
      const nameHtml = u ? `<a class="ln" href="${esc(u)}">${esc(l.name)}</a>` : `<span class="ln">${esc(l.name)}</span>`;
      if (l.copy) return `<li>${nameHtml}<span class="handle">${esc(l.copy)}</span><button type="button" class="copy" data-copy="${esc(l.copy)}">${ui.copy}</button>${noteHtml}</li>`;
      return `<li>${nameHtml}${noteHtml}</li>`;
    }).join("");

    // PGP: fingerprint (with a copy button) and a link to the public key file in the site.
    const P = C.pgp || {}, fpr = String(P.fingerprint || "").replace(/[^0-9a-f]/gi, "").toUpperCase();
    const keyFile = /^[\w.-]+\.asc$/.test(String(P.key || "")) ? P.key : safeUrl(P.key);
    const fprShown = fpr.length === 40 ? fpr.match(/.{4}/g).reduce((s, g, i) => s + (i === 5 ? "  " : i ? " " : "") + g, "") : fpr.replace(/(.{4})(?=.)/g, "$1 ");
    const pgp = fpr ? `<div class="pgp"><p class="ln">PGP</p><p class="meta">${ui.fp}</p><p class="fpr"><code>${esc(fprShown)}</code><button type="button" class="copy" data-copy="${esc(fprShown)}">${ui.copy}</button></p>${keyFile ? `<p><a href="${esc(keyFile)}" download>${ui.pgpKey}</a></p>` : ""}</div>` : "";

    $("#sections").innerHTML =
      section("about", L.about, about ? `<dl class="about">${about}</dl>` : "") +
      section("projects", L.projects, projects) +
      section("credentials", L.credentials, creds) +
      section("music", L.music, music) +
      section("setup", L.setup, setup ? `<dl class="setup">${setup}</dl>` : "") +
      section("links", L.links, (links ? `<ul class="links">${links}</ul>` : "") + pgp);

    // Section links at the top, built from whichever sections actually have content.
    const nav = $("#nav");
    nav.setAttribute("aria-label", ui.nav);
    nav.querySelector("ul").innerHTML = [...document.querySelectorAll("#sections section.row")]
      .map(s => `<li><a href="#${s.id}">${esc(s.querySelector("h2").textContent)}</a></li>`).join("");

    const bg = C.background === undefined ? "bg.webp" : String(C.background || "").trim();
    document.body.style.setProperty("--art", bg && /^(https?:\/\/|[\w.\/-]+$)/.test(bg) ? `url("${bg.replace(/["\\]/g, "")}")` : "none");
    $("#foot").textContent = t(C.footer);
    const sw = $("#lang");
    sw.textContent = ui.sw; sw.lang = ui.swLang; sw.setAttribute("aria-label", ui.swLabel);
  }

  $("#lang").addEventListener("click", () => {
    lang = lang === "ja" ? "en" : "ja";
    try { localStorage.setItem("axera-lang", lang); } catch {}
    render();
  });

  $("#sections").addEventListener("click", async e => {
    const b = e.target.closest("button[data-copy]"); if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = UI[lang].copied; }
    catch { b.textContent = b.dataset.copy; }
    setTimeout(() => { b.textContent = UI[lang].copy; }, 1800);
  });

  async function load() {
    let preview = false;
    try { preview = new URLSearchParams(location.search).has("preview"); } catch {}
    if (preview) {
      try { const d = localStorage.getItem("axera-draft"); if (d) { C = JSON.parse(d); $("#preview").hidden = false; } } catch {}
    }
    if (!C) {
      try { const r = await fetch("content.json", { cache: "no-cache" }); if (!r.ok) throw 0; C = await r.json(); }
      catch { C = FALLBACK; }
    }
    lang = C.defaultLang === "en" ? "en" : "ja";
    try { const s = localStorage.getItem("axera-lang"); if (s === "ja" || s === "en") lang = s; } catch {}
    render();
  }
  load();
}
