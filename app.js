(function () {
  "use strict";
  var API = "https://n8n.viltrumbox.es/webhook/conquest-app";
  var DN = ["L", "M", "X", "J", "V", "S", "D"];
  var DLONG = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
  var MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  var $ = function (s) { return document.querySelector(s); };
  var pad = function (n) { return String(n).padStart(2, "0"); };
  var iso = function (d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  var parse = function (s) { var p = s.split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  var monday = function (d) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x; };
  var addDays = function (d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  var token = null, sessions = {}, results = {}, weekStart = monday(new Date()), selected = iso(new Date());
  var dirty = false, firstLoad = true, lastSig = "";

  // Token: ?t=... en la URL o guardado en el móvil
  var qs = new URLSearchParams(location.search);
  if (qs.get("t")) { store.set("cp_token", qs.get("t")); history.replaceState(null, "", location.pathname); }
  token = store.get("cp_token");

  $("#menu").onclick = function () {
    if (!confirm("¿Cerrar sesión en este móvil?")) return;
    store.del("cp_token"); store.del("cp_cache"); token = null; firstLoad = true; lastSig = ""; showLogin();
  };

  function post(path, obj) {
    return fetch(API + path, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "d=" + encodeURIComponent(JSON.stringify(obj)) });
  }

  function showLogin(msg) {
    $("#menu").hidden = true; var c = $("#chat"); if (c) c.hidden = true;
    var last = store.get("cp_email") || "";
    $("#app").innerHTML = '<div class="block login"><span class="lbl">Entrar</span>' +
      '<p style="margin:0;color:var(--muted)">Escribe tu email y te mandamos un código de acceso.</p>' +
      '<input type="email" id="em" autocomplete="email" inputmode="email" placeholder="tu@email.com" value="' + esc(last) + '">' +
      '<button class="save" id="go">Enviar código</button><span class="status err" id="lst">' + esc(msg || "") + "</span></div>";
    $("#go").onclick = function () {
      var em = $("#em").value.trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { $("#lst").textContent = "Revisa el email."; return; }
      $("#go").disabled = true; $("#lst").className = "status"; $("#lst").textContent = "Enviando…";
      post("/login-start", { email: em }).then(function () { store.set("cp_email", em); showCode(em); })
        .catch(function () { $("#go").disabled = false; $("#lst").className = "status err"; $("#lst").textContent = "Sin conexión. Prueba otra vez."; });
    };
  }

  function showCode(em) {
    $("#app").innerHTML = '<div class="block login"><span class="lbl">Código de acceso</span>' +
      '<p style="margin:0;color:var(--muted)">Si ' + esc(em) + ' está dado de alta, te acaba de llegar un código de 6 cifras (mira también en spam). Caduca en 10 minutos.</p>' +
      '<input type="text" id="cod" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" style="font-size:24px;letter-spacing:.3em;text-align:center">' +
      '<button class="save" id="ok">Entrar</button><button class="menu" id="back" style="align-self:center">Cambiar email o reenviar</button>' +
      '<span class="status err" id="cst"></span></div>';
    $("#back").onclick = function () { showLogin(); };
    $("#ok").onclick = function () {
      var code = $("#cod").value.replace(/\D/g, ""); if (code.length !== 6) { $("#cst").textContent = "Son 6 cifras."; return; }
      $("#ok").disabled = true; $("#cst").className = "status"; $("#cst").textContent = "Comprobando…";
      post("/login-verify", { email: em, code: code }).then(function (r) { return r.json(); }).then(function (d) {
        if (d && d.ok && d.t) { store.set("cp_token", d.t); token = d.t; firstLoad = true; lastSig = ""; load(true); }
        else { $("#ok").disabled = false; $("#cst").className = "status err"; $("#cst").textContent = "Código incorrecto o caducado."; }
      }).catch(function () { $("#ok").disabled = false; $("#cst").className = "status err"; $("#cst").textContent = "Código incorrecto o caducado."; });
    };
  }

  function applyData(d) {
    var s = {}, r = {};
    (d.sessions || []).forEach(function (x) { if (x.date) s[x.date] = x; });
    (d.results || []).forEach(function (x) { if (x.date) r[x.date] = x; });
    sessions = s; results = r; chatUrl = (d.atleta && d.atleta.chat) || null; tvOk = !!(d.atleta && d.atleta.tv);
  }

  // Botón 📺: manda un apartado a la tele del box (solo atletas con permiso; caduca a los 90')
  var tvOk = false, tvCur = null;
  function tvKey(date, id) { return date + "|" + id; }
  function tvMark() {
    document.querySelectorAll(".tvbtn").forEach(function (b) { var on = tvCur === b.dataset.k; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
  }
  function tvState() {
    if (!tvOk) return;
    fetch(API + "/tv-now", { cache: "no-store" }).then(function (r) { return r.json(); })
      .then(function (d) { tvCur = d && d.on ? tvKey(d.fecha, d.bloque) : null; tvMark(); }).catch(function () {});
  }
  function tvSend(btn) {
    var s = sessions[selected] || {}, id = btn.dataset.id, b = (s.blocks || []).filter(function (x) { return x.id === id; })[0];
    if (!b) return;
    var k = tvKey(selected, id), on = tvCur !== k;
    btn.disabled = true;
    post("/tv", { t: token, on: on, date: selected, block: id, title: id + " · " + (b.title || ""), body: b.body || "" })
      .then(function (r) { if (!r.ok) throw {}; return r.json(); })
      .then(function (d) { tvCur = d && d.on ? k : null; tvMark(); setStatus(on ? "En la tele (se quita sola en 90')" : "Quitado de la tele", "ok"); })
      .catch(function () { setStatus("No se pudo mandar a la tele.", "err"); })
      .then(function () { btn.disabled = false; });
  }

  function load(showErrors) {
    if (!token) { showLogin(); return; }
    fetch(API + "/data?t=" + encodeURIComponent(token), { cache: "no-store" })
      .then(function (res) {
        if (res.status === 401) throw { auth: true };
        return res.json();
      })
      .then(function (d) {
        if (!d || !d.ok) throw { auth: true };
        var sig = JSON.stringify([d.sessions, d.results]);
        store.set("cp_cache", JSON.stringify(d));
        if (sig === lastSig && !firstLoad) return;
        lastSig = sig; applyData(d); onData();
      })
      .catch(function (e) {
        if (e && e.auth) { store.del("cp_token"); store.del("cp_cache"); token = null; showLogin("Tu acceso no está activo. Vuelve a entrar con tu email."); return; }
        var c = store.get("cp_cache");
        if (c && firstLoad) { try { applyData(JSON.parse(c)); onData(); setStatus("Sin conexión: viendo la última copia.", "err"); } catch (x) {} }
        else if (showErrors || firstLoad) { $("#app").innerHTML = '<div class="empty"><strong>Sin conexión</strong>No se ha podido cargar la programación. Prueba otra vez en un momento.</div>'; }
      });
  }

  function sessionWeeks() {
    var set = {}; Object.keys(sessions).forEach(function (k) { set[iso(monday(parse(k)))] = 1; });
    return Object.keys(set).sort();
  }

  function pickDay() {
    var k = Object.keys(sessions).filter(function (k) { return iso(monday(parse(k))) === iso(weekStart); }).sort();
    var today = iso(new Date());
    selected = k.indexOf(today) >= 0 ? today : (k[0] || iso(weekStart));
  }

  var chatUrl = null;
  function onData() {
    $("#menu").hidden = false;
    var chat = $("#chat");
    if (chat) { var u = chatUrl; chat.hidden = !u; if (u) chat.href = u; }
    if (firstLoad) {
      firstLoad = false;
      var ws = sessionWeeks(), cur = iso(monday(new Date()));
      if (ws.length && ws.indexOf(cur) < 0) { var fut = ws.filter(function (w) { return w > cur; }); weekStart = parse(fut.length ? fut[0] : ws[ws.length - 1]); }
      else weekStart = parse(cur);
      pickDay();
      buildShell();
    }
    renderWeek();
    if (!dirty && !editing()) renderDay();
  }

  function buildShell() {
    $("#app").innerHTML = '<div class="weekbar"><button class="nav" id="prev" aria-label="Semana anterior">‹</button>' +
      '<div class="weeklabel" id="weeklabel"></div><button class="nav" id="next" aria-label="Semana siguiente">›</button></div>' +
      '<div class="days" id="days" role="group" aria-label="Días" style="margin-top:16px"></div><main id="main" style="margin-top:16px"></main>';
    $("#prev").onclick = function () { if (dirty && !confirmLeave()) return; var ws = sessionWeeks().filter(function (w) { return w < iso(weekStart); }); if (!ws.length) return; weekStart = parse(ws[ws.length - 1]); pickDay(); renderWeek(); renderDay(); };
    $("#next").onclick = function () { if (dirty && !confirmLeave()) return; var ws = sessionWeeks().filter(function (w) { return w > iso(weekStart); }); if (!ws.length) return; weekStart = parse(ws[0]); pickDay(); renderWeek(); renderDay(); };
  }

  function renderBody(text) {
    return String(text || "").split("\n").filter(function (l) { return l.trim() !== ""; }).map(function (l) {
      if (/^\s{2,}- /.test(l)) return '<div class="ln b2">' + esc(l.replace(/^\s+- /, "")) + "</div>";
      if (/^- /.test(l)) return '<div class="ln b">' + esc(l.slice(2)) + "</div>";
      if (/^# /.test(l)) return '<div class="ln t">' + esc(l.slice(2)) + "</div>";
      return '<div class="ln">' + esc(l) + "</div>";
    }).join("");
  }

  function isDone(r) { return r && (r.completed || Object.keys(r.done || {}).some(function (k) { return r.done[k]; })); }

  function renderWeek() {
    var days = $("#days"); if (!days) return;
    days.innerHTML = "";
    var today = iso(new Date());
    for (var i = 0; i < 7; i++) {
      (function (i) {
        var d = addDays(weekStart, i), k = iso(d), s = sessions[k], r = results[k];
        var b = document.createElement("button");
        b.className = "day" + (s ? " has" : " rest") + (isDone(r) ? " done" : "") + (k === today ? " today" : "");
        b.setAttribute("aria-pressed", k === selected ? "true" : "false");
        b.innerHTML = '<span class="dn">' + DN[i] + '</span><span class="dd">' + d.getDate() + '</span><span class="dot"></span>';
        b.onclick = function () { if (k === selected) return; if (dirty && !confirmLeave()) return; selected = k; renderWeek(); renderDay(); };
        days.appendChild(b);
      })(i);
    }
    var first = Object.keys(sessions).map(function (k) { return sessions[k]; }).filter(function (s) { return iso(monday(parse(s.date))) === iso(weekStart); })[0];
    var end = addDays(weekStart, 6);
    $("#weeklabel").innerHTML = esc(first && first.week ? first.week : "Semana") + "<small>" + weekStart.getDate() + " " + MES[weekStart.getMonth()] + " – " + end.getDate() + " " + MES[end.getMonth()] + "</small>";
    var ws = sessionWeeks(), cur = iso(weekStart);
    $("#prev").disabled = !ws.some(function (w) { return w < cur; });
    $("#next").disabled = !ws.some(function (w) { return w > cur; });
  }

  var leaveArmed = false;
  function confirmLeave() {
    if (leaveArmed) { leaveArmed = false; dirty = false; return true; }
    leaveArmed = true; setStatus("Tienes cambios sin guardar. Pulsa otra vez para salir sin guardar.", "err");
    setTimeout(function () { leaveArmed = false; }, 4000); return false;
  }
  function setStatus(t, cls) { var el = $("#status"); if (el) { el.textContent = t; el.className = "status" + (cls ? " " + cls : ""); } }
  function editing() { var ae = document.activeElement; return !!(ae && ae.matches && ae.matches("#main textarea,#main select,#main input")); }

  function draftKey() { return "cp_draft_" + selected; }

  function renderDay() {
    var main = $("#main"); if (!main) return;
    var s = sessions[selected], d = parse(selected), wi = (d.getDay() + 6) % 7;
    var dateTxt = DLONG[wi] + " " + d.getDate() + " " + MES[d.getMonth()];
    dirty = false;
    if (!s) {
      main.innerHTML = '<div class="dayhead"><span class="date">' + esc(dateTxt) + '</span><h2>Descanso</h2></div><div class="empty" style="margin-top:12px"><strong>Día libre</strong>No hay entreno programado.</div>';
      return;
    }
    var r = results[selected] || {};
    var draft = null; try { draft = JSON.parse(store.get(draftKey()) || "null"); } catch (e) {}
    var src = draft && (!r.updatedAt || draft.at > r.updatedAt) ? draft : null;
    var br = (src || r).blocks || {}, bd = (src || r).done || {};
    var h = '<div class="dayhead"><span class="date">' + esc(dateTxt) + "</span><h2>" + esc(s.title) + "</h2></div>";
    if (s.intro) h += '<div class="block"><div class="body">' + renderBody(s.intro) + "</div></div>";
    (s.blocks || []).forEach(function (b) {
      var id = "r-" + b.id;
      h += '<section class="block"><div class="bhead"><span class="letter">' + esc(b.id) + '</span><span class="btitle">' + esc(b.title) + "</span>" + (b.optional ? '<span class="tag">Opcional</span>' : "") +
        (tvOk ? '<button type="button" class="tvbtn" data-id="' + esc(b.id) + '" data-k="' + esc(tvKey(selected, b.id)) + '" aria-label="Mandar a la tele" aria-pressed="false">📺</button>' : "") + "</div>" +
        '<div class="body">' + renderBody(b.body) + "</div>" +
        '<div class="res"><label class="lbl" for="' + id + '">Mis resultados / notas</label><textarea id="' + id + '" data-b="' + esc(b.id) + '" placeholder="Pesos, tiempos, reps, sensaciones…">' + esc(br[b.id] || "") + "</textarea>" +
        '<label class="chk"><input type="checkbox" data-d="' + esc(b.id) + '"' + (bd[b.id] ? " checked" : "") + "> Hecho</label></div></section>";
    });
    var rpe = src ? src.rpe : r.rpe, notes = src ? src.notes : r.notes;
    h += '<section class="block"><div class="row"><div><label class="lbl" for="rpe">RPE</label><select id="rpe"><option value="">—</option>' +
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (n) { return "<option" + (String(rpe) === String(n) ? " selected" : "") + ">" + n + "</option>"; }).join("") + "</select></div>" +
      '<div class="grow"><label class="lbl" for="gnotes">Comentarios del día</label><textarea id="gnotes" placeholder="Sueño, peso, sensaciones, molestias…">' + esc(notes || "") + "</textarea></div></div></section>" +
      '<div class="sticky"><div class="row" style="justify-content:space-between;align-items:center"><span class="status" id="status"></span><button class="save" id="save">Guardar</button></div></div>';
    main.innerHTML = h;
    if (src) { dirty = true; setStatus("Borrador sin guardar recuperado.", "err"); }
    else setStatus(r.updatedAt ? "Guardado " + new Date(r.updatedAt).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Sin resultados todavía");
    var t = null;
    main.querySelectorAll("textarea,select,input").forEach(function (el) {
      el.addEventListener(el.tagName === "TEXTAREA" ? "input" : "change", function () {
        dirty = true; setStatus("Cambios sin guardar");
        clearTimeout(t); t = setTimeout(function () { store.set(draftKey(), JSON.stringify(collect())); }, 600);
      });
    });
    $("#save").onclick = save;
    main.querySelectorAll(".tvbtn").forEach(function (b) { b.onclick = function () { tvSend(b); }; });
    tvMark(); tvState();
  }

  function collect() {
    var s = sessions[selected] || {}, blocks = {}, done = {};
    document.querySelectorAll("#main textarea[data-b]").forEach(function (t) { if (t.value.trim()) blocks[t.dataset.b] = t.value.trim(); });
    document.querySelectorAll("#main input[data-d]").forEach(function (c) { done[c.dataset.d] = c.checked; });
    var main = (s.blocks || []).filter(function (b) { return !b.optional; });
    return { date: selected, title: s.title || "", blocks: blocks, done: done, rpe: $("#rpe").value || null, notes: $("#gnotes").value.trim(),
      completed: main.length > 0 && main.every(function (b) { return done[b.id]; }), at: new Date().toISOString() };
  }

  function save() {
    var ae = document.activeElement; if (ae && ae.blur) ae.blur();
    var body = collect(), btn = $("#save"), date = selected;
    var payload = Object.assign({ t: token }, body);
    btn.disabled = true; setStatus("Guardando…");
    fetch(API + "/save", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "d=" + encodeURIComponent(JSON.stringify(payload)) })
      .then(function (res) { if (res.status === 401) throw { auth: true }; return res.json(); })
      .then(function (d) {
        if (!d || !d.ok) throw {};
        body.updatedAt = d.updatedAt; results[date] = body; store.del("cp_draft_" + date);
        if (date === selected) { dirty = false; setStatus("Guardado", "ok"); }
        renderWeek();
      })
      .catch(function (e) { setStatus(e && e.auth ? "Código no válido: vuelve a entrar." : "No se pudo guardar (sin conexión). Tu texto sigue aquí; prueba otra vez.", "err"); })
      .then(function () { btn.disabled = false; });
  }

  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible" && token && !dirty && !editing()) load(false); });

  if ("serviceWorker" in navigator) { window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); }); }

  load(true);
})();
