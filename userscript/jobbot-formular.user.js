// ==UserScript==
// @name         JoBBoT Formular-Panel
// @namespace    jobbot
// @version      0.1.0
// @description  Schwebendes Fenster mit allem, was ein Online-Bewerbungsformular braucht: Kontaktdaten, Anschreiben, Lebenslauf-PDFs. Daten kommen vom lokalen JoBBoT-Server.
// @match        *://*/*
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      127.0.0.1
// @connect      localhost
// @run-at       document-idle
// ==/UserScript==

// Ablauf: In der JoBBoT-UI "Formular öffnen" klicken → das Inserat geht auf und der Job ist
// am Server aktiv. Auf jeder Seite zeigt das Panel dann diesen Job. Alt+J blendet es ein
// oder aus, auch ohne aktiven Job (dann über die Suche).
// Abgeschickt wird nie automatisch — das Panel kopiert und legt Dateien ins Upload-Feld,
// den Absenden-Knopf drückst du selbst.

(function () {
  'use strict';

  const SERVER = GM_getValue('server', 'http://127.0.0.1:3000');
  const ANHANG_LABEL = { anschreiben: 'Anschreiben', lebenslauf: 'Lebenslauf', tech: 'Tech-Infos' };

  // ---------- Server ----------

  function api(method, path, body, responseType) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method,
        url: SERVER + path,
        headers: { 'Content-Type': 'application/json', 'X-Jobbot-Formular': '1' },
        data: body ? JSON.stringify(body) : undefined,
        responseType: responseType || 'json',
        timeout: 60000,
        onload: r => {
          if (r.status >= 200 && r.status < 300) return resolve(r);
          let msg = `HTTP ${r.status}`;
          try { msg = (typeof r.response === 'object' && r.response?.error) || JSON.parse(r.responseText).error || msg; } catch { /* kein JSON */ }
          reject(new Error(msg));
        },
        onerror: () => reject(new Error('JoBBoT-Server nicht erreichbar (' + SERVER + ')')),
        ontimeout: () => reject(new Error('Zeitüberschreitung')),
      });
    });
  }
  // Manche Manager (je nach Version auch ScriptCat) liefern bei responseType json den Text
  // statt des geparsten Objekts — dann selbst parsen.
  const json = async (method, path, body) => {
    const r = await api(method, path, body, 'json');
    return r.response && typeof r.response === 'object' ? r.response : JSON.parse(r.responseText);
  };

  // ---------- Zustand ----------

  let paket = null;          // FormularPaket vom Server
  const dateien = {};        // art → File, pro Job neu
  let offen = GM_getValue('offen', true);

  // ---------- Panel ----------

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;z-index:2147483647;top:0;left:0;width:0;height:0;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
<style>
  :host { all: initial; }
  * { box-sizing: border-box; font-family: system-ui, sans-serif; }
  .tab { position: fixed; right: 0; top: 40%; background: #1f6feb; color: #fff; border: 0;
         border-radius: 8px 0 0 8px; padding: 10px 6px; cursor: pointer; writing-mode: vertical-rl;
         font-size: 13px; font-weight: 600; box-shadow: 0 2px 8px rgba(0,0,0,.3); }
  .panel { position: fixed; width: 360px; max-height: 80vh; display: flex; flex-direction: column;
           background: #fff; color: #1a1a1a; border: 1px solid #ccc; border-radius: 10px;
           box-shadow: 0 8px 30px rgba(0,0,0,.25); font-size: 13px; overflow: hidden; }
  .kopf { background: #1f6feb; color: #fff; padding: 8px 10px; cursor: move; display: flex; gap: 8px; align-items: center; }
  .kopf b { flex: 1; font-size: 13px; }
  .kopf button { background: none; border: 0; color: #fff; cursor: pointer; font-size: 16px; }
  .inhalt { overflow-y: auto; padding: 10px; }
  h3 { font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: #666; margin: 12px 0 6px; }
  .job { font-weight: 600; } .job small { display: block; font-weight: 400; color: #555; }
  .job a { color: #1f6feb; font-size: 12px; }
  input.suche { width: 100%; padding: 6px 8px; border: 1px solid #ccc; border-radius: 6px; font-size: 13px; color: #1a1a1a; background: #fff; }
  .treffer div { padding: 5px 6px; cursor: pointer; border-radius: 4px; }
  .treffer div:hover { background: #eef4ff; }
  .feld { display: grid; grid-template-columns: 105px 1fr auto; gap: 6px; align-items: center; padding: 3px 0; border-bottom: 1px solid #f0f0f0; }
  .feld span:first-child { color: #666; font-size: 12px; }
  .feld span:nth-child(2) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button.k { border: 1px solid #ccc; background: #f7f7f7; color: #1a1a1a; border-radius: 5px; padding: 2px 7px; cursor: pointer; font-size: 12px; }
  button.k:hover { background: #e8e8e8; }
  button.k.ok { background: #d8f5dd; border-color: #6c6; }
  textarea { width: 100%; height: 90px; font-size: 12px; border: 1px solid #ddd; border-radius: 6px; padding: 6px; resize: vertical; color: #1a1a1a; background: #fafafa; }
  .zeile { display: flex; gap: 6px; align-items: center; margin: 4px 0; flex-wrap: wrap; }
  .chip { border: 1px dashed #1f6feb; border-radius: 6px; padding: 3px 8px; cursor: grab; background: #eef4ff; }
  .chip.laedt { opacity: .5; cursor: progress; }
  .wahl div { padding: 4px 6px; border: 1px solid #ddd; border-radius: 4px; margin: 3px 0; cursor: pointer; font-size: 12px; }
  .wahl div:hover { background: #fff3cd; }
  .msg { font-size: 12px; color: #a00; margin-top: 6px; white-space: pre-wrap; }
  .msg.gut { color: #070; }
  .fertig { width: 100%; margin-top: 12px; padding: 8px; border: 0; border-radius: 6px; background: #2da44e; color: #fff; font-weight: 600; cursor: pointer; }
  .leer { color: #777; font-style: italic; }
</style>
<button class="tab" hidden>JoBBoT</button>
<div class="panel" hidden>
  <div class="kopf"><b>JoBBoT Formular</b><button class="neu" title="Neu laden">⟳</button><button class="zu" title="Schließen (Alt+J)">×</button></div>
  <div class="inhalt">
    <input class="suche" placeholder="Job suchen (Firma, Titel) …">
    <div class="treffer"></div>
    <div class="job-bereich"></div>
    <div class="msg"></div>
  </div>
</div>`;
  document.documentElement.appendChild(host);

  const $ = sel => root.querySelector(sel);
  const tab = $('.tab'), panel = $('.panel'), bereich = $('.job-bereich'), msgEl = $('.msg');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function meldung(text, gut) {
    msgEl.textContent = text || '';
    msgEl.className = 'msg' + (gut ? ' gut' : '');
  }

  // Tastatureingaben im Panel nicht an die Seite durchreichen (manche Formulare
  // fangen Tasten global ab).
  for (const ev of ['keydown', 'keyup', 'keypress']) panel.addEventListener(ev, e => e.stopPropagation());

  // Position merken, Fenster am Kopf verschiebbar.
  const pos = GM_getValue('pos', { right: 20, top: 80 });
  function setzePos(p) {
    panel.style.top = Math.max(0, Math.min(p.top, innerHeight - 60)) + 'px';
    panel.style.right = Math.max(0, Math.min(p.right, innerWidth - 120)) + 'px';
  }
  setzePos(pos);
  $('.kopf').addEventListener('mousedown', e => {
    if (e.target.tagName === 'BUTTON') return;
    const start = { x: e.clientX, y: e.clientY, right: parseInt(panel.style.right), top: parseInt(panel.style.top) };
    const move = m => setzePos({ right: start.right - (m.clientX - start.x), top: start.top + (m.clientY - start.y) });
    const up = () => {
      removeEventListener('mousemove', move); removeEventListener('mouseup', up);
      GM_setValue('pos', { right: parseInt(panel.style.right), top: parseInt(panel.style.top) });
    };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
    e.preventDefault();
  });

  function zeige(an) {
    offen = an;
    GM_setValue('offen', an);
    panel.hidden = !an;
    tab.hidden = an;
  }
  tab.addEventListener('click', () => zeige(true));
  $('.zu').addEventListener('click', () => zeige(false));
  $('.neu').addEventListener('click', () => (paket ? ladeJob(paket.job.id) : ladeAktiv()));
  addEventListener('keydown', e => {
    if (e.altKey && (e.key === 'j' || e.key === 'J')) { zeige(panel.hidden); e.preventDefault(); }
  }, true);

  // ---------- Kopieren ----------

  function kopierKnopf(text, label) {
    const b = document.createElement('button');
    b.className = 'k';
    b.textContent = label || 'Kopieren';
    b.addEventListener('click', () => {
      GM_setClipboard(text, 'text');
      b.classList.add('ok'); b.textContent = '✓';
      setTimeout(() => { b.classList.remove('ok'); b.textContent = label || 'Kopieren'; }, 1200);
    });
    return b;
  }

  // ---------- Anhänge ----------

  async function holeDatei(art) {
    if (dateien[art]) return dateien[art];
    const r = await api('GET', `/api/formular/${paket.job.id}/anhang/${art}`, null, 'blob');
    const name = (r.responseHeaders.match(/filename="([^"]+)"/i) || [])[1] || `${ANHANG_LABEL[art]}.pdf`;
    dateien[art] = new File([r.response], name, { type: 'application/pdf' });
    return dateien[art];
  }

  function inUpload(input, file) {
    const dt = new DataTransfer();
    // Mehrfach-Upload-Felder behalten, was schon drin ist.
    if (input.multiple) for (const f of input.files) dt.items.add(f);
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function beschreibe(input) {
    const label = (input.id && document.querySelector(`label[for="${CSS.escape(input.id)}"]`)) || input.closest('label');
    const umfeld = input.closest('div,fieldset,section')?.innerText?.trim().split('\n')[0] || '';
    return [label?.innerText?.trim(), input.name, input.accept && `(${input.accept})`, !label && umfeld]
      .filter(Boolean).join(' · ').slice(0, 90) || 'Upload-Feld';
  }

  function markiere(el, an) {
    // Versteckte Inputs (hinter Dropzones) über das nächste sichtbare Elternelement zeigen.
    let ziel = el;
    while (ziel && ziel.offsetParent === null && ziel.parentElement) ziel = ziel.parentElement;
    ziel.style.outline = an ? '3px solid #f5a623' : '';
    if (an) ziel.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  async function legeInUpload(art, wahlEl) {
    wahlEl.innerHTML = '';
    let file;
    try { file = await holeDatei(art); } catch (e) { return meldung(e.message); }
    const inputs = [...document.querySelectorAll('input[type=file]')];
    if (!inputs.length) {
      return meldung('Kein Upload-Feld auf der Seite gefunden. Datei aus dem Panel auf die Dropzone ziehen oder herunterladen.');
    }
    if (inputs.length === 1) {
      inUpload(inputs[0], file);
      return meldung(`${file.name} ins Upload-Feld gelegt — bitte prüfen.`, true);
    }
    meldung('Mehrere Upload-Felder — wähle eines (Maus drüber zeigt es auf der Seite):', true);
    inputs.forEach(input => {
      const d = document.createElement('div');
      d.textContent = beschreibe(input);
      d.addEventListener('mouseenter', () => markiere(input, true));
      d.addEventListener('mouseleave', () => markiere(input, false));
      d.addEventListener('click', () => {
        markiere(input, false);
        inUpload(input, file);
        wahlEl.innerHTML = '';
        meldung(`${file.name} → ${d.textContent}`, true);
      });
      wahlEl.appendChild(d);
    });
  }

  function anhangZeile(art) {
    const z = document.createElement('div');
    const zeile = document.createElement('div');
    zeile.className = 'zeile';
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = ANHANG_LABEL[art];
    chip.title = 'Klicken lädt die Datei, dann auf eine Dropzone der Seite ziehen';
    chip.draggable = true;
    // Ziehen geht nur mit fertig geladener Datei — dragstart muss synchron befüllen.
    chip.addEventListener('dragstart', e => {
      if (!dateien[art]) { e.preventDefault(); return meldung('Datei lädt noch …'); }
      e.dataTransfer.items.add(dateien[art]);
      e.dataTransfer.effectAllowed = 'copy';
    });
    const hoch = document.createElement('button');
    hoch.className = 'k'; hoch.textContent = '📎 In Upload';
    const runter = document.createElement('button');
    runter.className = 'k'; runter.textContent = '⬇';
    runter.title = 'Herunterladen';
    const wahl = document.createElement('div');
    wahl.className = 'wahl';
    hoch.addEventListener('click', () => legeInUpload(art, wahl));
    runter.addEventListener('click', async () => {
      try {
        const f = await holeDatei(art);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(f); a.download = f.name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      } catch (e) { meldung(e.message); }
    });
    zeile.append(chip, hoch, runter);
    z.append(zeile, wahl);
    // Jeder Abruf rendert ein PDF per Chromium — vorab nur auf Seiten mit Upload-Feld,
    // sonst beim ersten Klick auf den Chip.
    const lade = () => {
      chip.classList.add('laedt');
      holeDatei(art).then(() => chip.classList.remove('laedt'), e => { chip.classList.remove('laedt'); meldung(e.message); });
    };
    chip.classList.remove('laedt');
    chip.addEventListener('click', () => { if (!dateien[art]) lade(); });
    if (document.querySelector('input[type=file]')) lade();
    return z;
  }

  // ---------- Job anzeigen ----------

  function zeichne() {
    bereich.innerHTML = '';
    if (!paket) {
      bereich.innerHTML = '<p class="leer">Kein aktiver Job. In der JoBBoT-UI „Formular öffnen“ klicken oder oben suchen.</p>';
      return;
    }
    const { job, felder, anschreiben, anhaenge } = paket;
    const kopf = document.createElement('div');
    kopf.innerHTML = `<h3>Job</h3><div class="job">${esc(job.title)}<small>${esc(job.company)} · ${esc(job.status)}</small>`
      + `<a href="${esc(job.url)}" target="_blank" rel="noreferrer">Inserat (${esc(job.source)})</a></div>`;
    bereich.appendChild(kopf);

    const h = document.createElement('h3'); h.textContent = 'Daten'; bereich.appendChild(h);
    for (const f of felder) {
      const z = document.createElement('div');
      z.className = 'feld';
      z.innerHTML = `<span>${esc(f.label)}</span><span title="${esc(f.wert)}">${esc(f.wert)}</span>`;
      z.appendChild(kopierKnopf(f.wert));
      bereich.appendChild(z);
    }

    const ha = document.createElement('h3'); ha.textContent = 'Anschreiben'; bereich.appendChild(ha);
    if (!anschreiben) {
      bereich.insertAdjacentHTML('beforeend', '<p class="leer">Noch kein Anschreiben — erst in der UI erzeugen.</p>');
    } else {
      const ta = document.createElement('textarea');
      ta.readOnly = true; ta.value = anschreiben.voll;
      const z = document.createElement('div'); z.className = 'zeile';
      z.append(kopierKnopf(anschreiben.voll, 'Ganzer Brief'), kopierKnopf(anschreiben.kurz, 'Kurzfassung'));
      bereich.append(z, ta);
    }

    const hd = document.createElement('h3'); hd.textContent = 'Dateien'; bereich.appendChild(hd);
    if (!anhaenge.length) bereich.insertAdjacentHTML('beforeend', '<p class="leer">Keine Anhänge.</p>');
    for (const art of anhaenge) bereich.appendChild(anhangZeile(art));

    const fertig = document.createElement('button');
    fertig.className = 'fertig';
    fertig.textContent = job.status === 'gesendet' ? 'Bereits als gesendet markiert' : '✓ Abgeschickt — als gesendet markieren';
    fertig.disabled = job.status === 'gesendet';
    fertig.addEventListener('click', async () => {
      if (!confirm(`Bewerbung bei ${job.company} wirklich abgeschickt?`)) return;
      try {
        await json('POST', `/api/formular/${job.id}/abgeschickt`);
        paket.job.status = 'gesendet';
        zeichne();
        meldung('Als gesendet markiert (Online-Formular).', true);
      } catch (e) { meldung(e.message); }
    });
    bereich.appendChild(fertig);
  }

  function setzePaket(p) {
    paket = p;
    for (const k of Object.keys(dateien)) delete dateien[k];
    meldung('');
    zeichne();
  }

  async function ladeJob(id) {
    try { setzePaket(await json('GET', `/api/formular/${id}`)); } catch (e) { meldung(e.message); }
  }

  async function ladeAktiv() {
    try {
      setzePaket(await json('GET', '/api/formular/aktiv'));
      return true;
    } catch (e) {
      setzePaket(null);
      if (!/Kein aktiver Job/.test(e.message)) meldung(e.message);
      return false;
    }
  }

  // ---------- Suche ----------

  let suchTimer;
  $('.suche').addEventListener('input', e => {
    clearTimeout(suchTimer);
    const q = e.target.value.trim();
    const liste = $('.treffer');
    if (q.length < 2) { liste.innerHTML = ''; return; }
    suchTimer = setTimeout(async () => {
      try {
        const treffer = await json('GET', `/api/formular/suche?q=${encodeURIComponent(q)}`);
        liste.innerHTML = treffer.length ? '' : '<p class="leer">Nichts gefunden.</p>';
        for (const t of treffer) {
          const d = document.createElement('div');
          d.innerHTML = `${esc(t.company)} — ${esc(t.title)} <small>(${esc(t.status)})</small>`;
          d.addEventListener('click', async () => {
            liste.innerHTML = ''; e.target.value = '';
            // Als aktiv setzen, damit der Job auch auf der nächsten Seite des Formulars da ist.
            try { setzePaket(await json('POST', '/api/formular/aktiv', { id: t.id })); } catch (err) { meldung(err.message); }
          });
          liste.appendChild(d);
        }
      } catch (err) { meldung(err.message); }
    }, 250);
  });

  // ---------- Start ----------

  // Der Reiter erscheint nur, wenn ein Job aktiv ist — sonst bleibt das Panel auf
  // fremden Seiten unsichtbar, bis Alt+J es holt.
  ladeAktiv().then(ok => {
    if (ok) zeige(offen);
    else { panel.hidden = true; tab.hidden = true; }
  });
})();
