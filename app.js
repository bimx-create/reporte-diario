(async function () {
  const { initializeApp } = await import("https://www.gstatic.com/firebasejs/11.0.0/firebase-app.js");
  const { getFirestore, collection, collectionGroup, getDocs } = await import("https://www.gstatic.com/firebasejs/11.0.0/firebase-firestore.js");
  const { getAuth, signInAnonymously } = await import("https://www.gstatic.com/firebasejs/11.0.0/firebase-auth.js");

  const fmtMXN = new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    maximumFractionDigits: 0
  });

const params = new URLSearchParams(window.location.search);
if (params.get("snapshot") === "1") {
  document.body.classList.add("snapshot-mode");
}

let CONFIG = null;
let supabaseClient = null;
let rawData = {
  sai: [],
  nomad: [],
  prixzNomad: [],
  sanareCot: [],
  cot30: [],
  crmOverrides: new Map(),
  crmComentarios: new Map()
};

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.style.display = "block";
  setTimeout(() => { el.style.display = "none"; }, 3200);
}

function toISODateLocal(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getDefaultTargetDate() {
  if (params.get("date") && /^\d{4}-\d{2}-\d{2}$/.test(params.get("date"))) {
    return params.get("date");
  }
  return toISODateLocal(new Date());
}

function getPrevDay(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - 1);
  return toISODateLocal(dt);
}

function normalizeText(v) {
  return String(v || "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function resolveKam(rawKam) {
  const norm = normalizeText(rawKam);
  if (!norm) return null;
  for (const k of CONFIG.kams) {
    if (!k.activo) continue;
    const aliases = (k.aliases || [k.nombre]).map(normalizeText);
    if (aliases.includes(norm) || normalizeText(k.nombre) === norm) {
      return k;
    }
  }
  return null;
}

function parseFirestoreDate(val) {
  if (!val) return "";
  if (typeof val === "string") {
    if (/^\d{4}-\d{2}-\d{2}/.test(val)) return val.slice(0, 10);
    const parsed = new Date(val);
    return isNaN(parsed) ? "" : toISODateLocal(parsed);
  }
  if (val.toDate) return toISODateLocal(val.toDate());
  if (val.seconds) return toISODateLocal(new Date(val.seconds * 1000));
  return "";
}

function parseMoney(v) {
  if (typeof v === "number") return isNaN(v) ? 0 : v;
  const n = parseFloat(String(v || "0").replace(/[^0-9.-]+/g, ""));
  return isNaN(n) ? 0 : n;
}

async function fetchAllSupabase() {
  const all = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabaseClient
      .from(CONFIG.fuentes.supabase.tabla)
      .select("*")
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    if (!data || !data.length) break;
    all.push(...data);
    if (data.length < pageSize) break;
  }
  return all;
}

async function initData() {
  const statusEl = document.getElementById("statusSync");
  statusEl.textContent = "Sincronizando fuentes...";

  CONFIG = window.REPORTE_CONFIG;
  if (!CONFIG) throw new Error("No se cargó config.js");

  supabaseClient = window.supabase.createClient(
    CONFIG.fuentes.supabase.url,
    CONFIG.fuentes.supabase.anonKey
  );

  // Firebase apps
  const dbNomad = getFirestore(initializeApp({
    apiKey: "AIzaSyDhtKZlWpHdhFcnVzWovB93bRSVRkC1sDI",
    authDomain: "cotizador-nomad.firebaseapp.com",
    projectId: CONFIG.fuentes.firebase.nomadProjectId
  }, "repNomad"));

  const dbSanare = getFirestore(initializeApp({
    apiKey: "AIzaSyAX1AA7tTnlnApVZlnnuMkB42k3W5IlwoM",
    authDomain: "sanare-cotizador.firebaseapp.com",
    projectId: CONFIG.fuentes.firebase.sanareProjectId
  }, "repSanare"));

  const dbCot30 = getFirestore(initializeApp({
    apiKey: "AIzaSyCUFENXy1PE7Q6lX7c54F8hH3RjStM9Fdc",
    authDomain: "cotizador-30.firebaseapp.com",
    projectId: CONFIG.fuentes.firebase.cotizador30ProjectId
  }, "repCot30"));

  const appCrmCotiza = initializeApp({
    apiKey: "AIzaSyDo3Leti8hcUDQpS7YAGI7VJLZEKuFjISM",
    authDomain: "directorio-cotizaciones-crm.firebaseapp.com",
    projectId: "directorio-cotizaciones-crm"
  }, "repCrmCotiza");
  const dbCrmCotiza = getFirestore(appCrmCotiza);
  signInAnonymously(getAuth(appCrmCotiza)).catch(() => {});

  const dbPrixzNomad = getFirestore(initializeApp({
    apiKey: "AIzaSyDhEq8xEJuD0uCNrFzQ9YChRM36WfBYCgk",
    authDomain: "prixz-nomad.firebaseapp.com",
    projectId: "prixz-nomad"
  }, "repPrixzNomad"));

  const [saiRows, nomadSnap, prixzSnap, sanareSnap, cot30Snap, crmSegSnap, crmComSnap] = await Promise.all([
    fetchAllSupabase(),
    getDocs(collection(dbNomad, "cotizaciones")),
    getDocs(collection(dbPrixzNomad, "solicitudes")).catch(() => ({ docs: [] })),
    getDocs(collection(dbSanare, "cotizaciones")),
    getDocs(collection(dbCot30, "cotizaciones")),
    getDocs(collection(dbCrmCotiza, "cotizaciones_seguimientos")).catch(() => ({ docs: [] })),
    getDocs(collectionGroup(dbCrmCotiza, "comentarios")).catch(() => ({ docs: [] }))
  ]);

  rawData.sai = saiRows;
  rawData.nomad = nomadSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  rawData.prixzNomad = prixzSnap.docs.map(d => ({ id: d.id, ...d.data(), _isPrixz: true }));
  rawData.sanareCot = sanareSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  rawData.cot30 = cot30Snap.docs.map(d => ({ id: d.id, ...d.data() }));

  rawData.crmOverrides = new Map();
  crmSegSnap.docs.forEach(d => {
    rawData.crmOverrides.set(d.id, d.data());
  });

  rawData.crmComentarios = new Map();
  crmComSnap.docs.forEach(d => {
    const parentId = d.ref?.parent?.parent?.id;
    if (!parentId) return;
    const data = d.data();
    const ts = data.createdAt?.seconds ? data.createdAt.seconds * 1000 : (data.createdAt?.toDate ? data.createdAt.toDate().getTime() : 0);
    const list = rawData.crmComentarios.get(parentId) || [];
    list.push({ ...data, _ts: ts });
    rawData.crmComentarios.set(parentId, list);
  });
  rawData.crmComentarios.forEach(list => list.sort((a, b) => b._ts - a._ts));

  statusEl.textContent = "Sincronizado en vivo (Supabase + Firebase)";
  renderAll();
}

function getNomadAmount(r) {
  if (r._isPrixz) {
    let t = parseMoney(r.totalGlobal || r.total || 0);
    if (!t && Array.isArray(r.items)) {
      t = r.items.reduce((acc, it) => acc + parseMoney(it.costo || it.precio || 0), 0);
    }
    return t;
  }
  return parseMoney(r.total || r.subtotal || r.monto || 0);
}

function getNomadDate(r) {
  return sanitizeISODate(parseFirestoreDate(r.fechaCierre || r.fechaProgramacion || r.fechaEmision || r.fechaCreacion || r.fecha || r.createdAt));
}

function isNomadClosed(r) {
  const override = rawData.crmOverrides.get(`NOMAD_${r.id}`)?.estatusGlobal;
  const s = normalizeText(override || r.estatusGlobal || r.estatus1 || r.estatus || r.status1 || r.status);
  return s.includes("CERRADA") || s.includes("ACEPTADA") || s.includes("COMPLETO");
}

function getLast7Days(targetDate) {
  const [y, m, d] = targetDate.split("-").map(Number);
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(y, m - 1, d - i);
    days.push(toISODateLocal(dt));
  }
  return days;
}

function renderGaugeSvg(pct, color) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const r = 19;
  const c = 2 * Math.PI * r;
  const dash = ((clamped / 100) * c).toFixed(1);
  return `
    <svg width="48" height="48" viewBox="0 0 48 48" style="flex-shrink:0;">
      <circle cx="24" cy="24" r="${r}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="5" />
      <circle class="gauge-progress" cx="24" cy="24" r="${r}" fill="none" stroke="${color}" stroke-width="5"
        stroke-dasharray="${dash} ${c.toFixed(1)}" stroke-linecap="round" transform="rotate(-90 24 24)" />
      <text x="24" y="27" text-anchor="middle" fill="#f8fafc" font-family="JetBrains Mono, monospace" font-size="10" font-weight="700">${Math.round(clamped)}%</text>
    </svg>
  `;
}

function renderSparklineSvg(series, color) {
  const max = Math.max(...series.map(s => s.val), 1);
  const w = 136;
  const h = 42;
  const barW = 12;
  const gap = 8;
  const bars = series.map((s, i) => {
    const barH = Math.max(3, Math.round((s.val / max) * (h - 10)));
    const x = i * (barW + gap) + 2;
    const y = h - barH - 2;
    const op = i === series.length - 1 ? "1" : "0.45";
    const delay = (i * 0.06).toFixed(2);
    return `<rect class="spark-bar" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${barW}" height="${barH}" rx="2" fill="${color}" opacity="${op}" />`;
  }).join("");
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block; width:100%; max-width:${w}px;">${bars}</svg>`;
}

function buildUnitSnapshot({ rowsTarget, rowsPrev, rowsMonth, allRowsFor7d, getDateFn, getAmtFn, getKamFn, getSedeFn, getMedFn, sedesBase, targetDate }) {
  const totalDia = rowsTarget.reduce((s, r) => s + getAmtFn(r), 0);
  const totalPrev = rowsPrev.reduce((s, r) => s + getAmtFn(r), 0);
  const totalMes = rowsMonth.reduce((s, r) => s + getAmtFn(r), 0);

  const kamMap = new Map();
  CONFIG.kams.filter(k => k.activo).forEach(k => {
    kamMap.set(k.nombre, { nombre: k.nombre, ubicacion: k.ubicacion, ayer: 0, antier: 0 });
  });

  const addKam = (rawKam, amt, isTarget) => {
    const kObj = resolveKam(rawKam);
    if (!kObj) return;
    const entry = kamMap.get(kObj.nombre);
    if (isTarget) entry.ayer += amt;
    else entry.antier += amt;
  };

  rowsTarget.forEach(r => addKam(getKamFn(r), getAmtFn(r), true));
  rowsPrev.forEach(r => addKam(getKamFn(r), getAmtFn(r), false));
  const kamRanking = Array.from(kamMap.values()).sort((a, b) => b.ayer - a.ayer);

  const sedeMap = new Map();
  sedesBase.forEach(s => sedeMap.set(s, 0));
  rowsTarget.forEach(r => {
    const s = getSedeFn(r) || "Sin sede";
    sedeMap.set(s, (sedeMap.get(s) || 0) + getAmtFn(r));
  });
  const sedes = Array.from(sedeMap.entries()).map(([nombre, monto]) => ({ nombre, monto })).sort((a, b) => b.monto - a.monto);

  const medMap = new Map();
  rowsTarget.forEach(r => {
    const m = (getMedFn(r) || "").trim();
    if (!m) return;
    medMap.set(m, (medMap.get(m) || 0) + getAmtFn(r));
  });
  const topMedicos = Array.from(medMap.entries()).map(([medico, monto]) => ({ medico, monto })).sort((a, b) => b.monto - a.monto).slice(0, 4);

  const days7 = getLast7Days(targetDate);
  const series7d = days7.map(d => ({
    day: d,
    val: allRowsFor7d.filter(r => getDateFn(r) === d).reduce((s, r) => s + getAmtFn(r), 0)
  }));

  return {
    totalDia,
    totalPrev,
    countDia: rowsTarget.length,
    totalMes,
    countMes: rowsMonth.length,
    kamRanking,
    sedes,
    topMedicos,
    series7d
  };
}

function buildDailyMetrics(targetDate) {
  const prevDate = getPrevDay(targetDate);
  const monthPrefix = targetDate.slice(0, 7);

  // 1. Sanaré (Supabase SAI)
  const saiValid = rawData.sai.filter(r =>
    ["SANARE", "LMP"].includes(normalizeText(r.marca)) &&
    parseMoney(r.monto_del_servicio) > 0
  );
  const sanare = buildUnitSnapshot({
    rowsTarget: saiValid.filter(r => (r.fecha_infusion || "").slice(0, 10) === targetDate),
    rowsPrev: saiValid.filter(r => (r.fecha_infusion || "").slice(0, 10) === prevDate),
    rowsMonth: saiValid.filter(r => (r.fecha_infusion || "").slice(0, 7) === monthPrefix),
    allRowsFor7d: saiValid,
    getDateFn: r => (r.fecha_infusion || "").slice(0, 10),
    getAmtFn: r => parseMoney(r.monto_del_servicio),
    getKamFn: r => r.kam,
    getSedeFn: r => r.sede || "Sin sede",
    getMedFn: r => r.medicos,
    sedesBase: CONFIG.sedes,
    targetDate
  });

  // 2. Nomad (Firestore: cotizador-nomad + prixz-nomad)
  const allNomadClosed = [...rawData.nomad, ...rawData.prixzNomad].filter(isNomadClosed);
  const nomadAllInMonth = [...rawData.nomad, ...rawData.prixzNomad].filter(r => getNomadDate(r).startsWith(monthPrefix));
  const nomad = buildUnitSnapshot({
    rowsTarget: allNomadClosed.filter(r => getNomadDate(r) === targetDate),
    rowsPrev: allNomadClosed.filter(r => getNomadDate(r) === prevDate),
    rowsMonth: allNomadClosed.filter(r => getNomadDate(r).startsWith(monthPrefix)),
    allRowsFor7d: allNomadClosed,
    getDateFn: getNomadDate,
    getAmtFn: getNomadAmount,
    getKamFn: r => r.kam || r.KAM,
    getSedeFn: r => r.sede || r.ciudad || "Nomad / Nacional",
    getMedFn: r => r.medico || r.MEDICO,
    sedesBase: ["CDMX", "Toluca", "Morelia", "Nomad / Nacional"],
    targetDate
  });
  nomad.totalCotizacionesMes = nomadAllInMonth.length;

  const totalDia = sanare.totalDia + nomad.totalDia;
  const totalPrev = sanare.totalPrev + nomad.totalPrev;

  return {
    targetDate,
    prevDate,
    totalDia,
    totalPrev,
    sanare,
    nomad
  };
}

function buildUnitDeterministicAI(unitName, u, targetDate) {
  const estancados = u.kamRanking.filter(k => k.ayer === 0).map(k => k.nombre);
  const lider = u.kamRanking[0];
  const topMed = u.topMedicos[0];
  const sedeLider = u.sedes[0];
  const delta = u.totalDia - u.totalPrev;

  if (u.totalDia === 0) {
    return `Sin cierres registrados en ${unitName} para el corte ${targetDate}. KAMs en $0 (${estancados.length}): revisar seguimiento de cotizaciones pendientes y confirmar captura oportuna.`;
  }
  const topTxt = lider && lider.ayer > 0 ? `Líder: ${lider.nombre} (${lider.ubicacion}) con ${fmtMXN.format(lider.ayer)}.` : "";
  const medTxt = topMed ? `Top médico: ${topMed.medico} (${fmtMXN.format(topMed.monto)}).` : "";
  const estTxt = estancados.length ? `Sin venta ayer: ${estancados.slice(0, 3).join(", ")}${estancados.length > 3 ? ` (+${estancados.length - 3})` : ""}.` : "Todos los KAMs cerraron venta.";
  return `Corte ${fmtMXN.format(u.totalDia)} (${delta >= 0 ? "+" : ""}${fmtMXN.format(delta)} vs previo) · Sede líder: ${sedeLider?.nombre || "N/A"}. ${topTxt} ${medTxt} ${estTxt}`;
}

async function generateDualGeminiAI(m) {
  const apiKey = localStorage.getItem("GEMINI_API_KEY");
  if (!apiKey) return null;

  const prompt = `Eres el Director Comercial de INNVIDA. Analiza por separado Sanaré y Nomad para el corte ${m.targetDate} vs ${m.prevDate}.
Devuelve SOLO JSON válido con:
- "sanareTxt": diagnóstico directo de 2 oraciones sobre Sanaré (quién lideró, qué KAM está estancado y 1 acción).
- "nomadTxt": diagnóstico directo de 2 oraciones sobre Nomad (cierres, qué KAM está estancado y 1 acción).
Datos: ${JSON.stringify({ sanare: m.sanare, nomad: m.nomad })}`;

  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" }
      })
    });
    const json = await res.json();
    const txt = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    return txt ? JSON.parse(txt) : null;
  } catch (e) {
    return null;
  }
}

function renderSemaforo(ayer, antier) {
  if (ayer === 0 && antier === 0) return `<span class="semaforo sem-zero">● $0</span>`;
  if (ayer > antier) return `<span class="semaforo sem-up">▲ Subió</span>`;
  if (ayer < antier) return `<span class="semaforo sem-down">▼ Bajó</span>`;
  return `<span class="semaforo sem-flat">— Igual</span>`;
}

function renderDeltaText(dia, prev, prevDate) {
  const diff = dia - prev;
  const cls = diff > 0 ? "sem-up" : (diff < 0 ? "sem-down" : "sem-flat");
  const arrow = diff > 0 ? "▲" : (diff < 0 ? "▼" : "—");
  return `<span class="semaforo ${cls}">${arrow} ${diff >= 0 ? "+" : ""}${fmtMXN.format(diff)}</span> <span style="margin-left:4px;">vs ${prevDate}</span>`;
}

function renderUnitTables(u, tbodyKamId, listSedeId, tbodyMedId, accentColor) {
  document.getElementById(tbodyKamId).innerHTML = u.kamRanking.map((k, idx) => {
    const rankCls = k.ayer === 0 ? "rank-zero" : (idx < 3 ? `rank-${idx + 1}` : "");
    return `
      <tr>
        <td><span class="rank-badge ${rankCls}">${idx + 1}</span></td>
        <td>
          <div style="font-weight:700; color:#f8fafc;">${k.nombre}</div>
          <div class="kam-loc">(${k.ubicacion})</div>
        </td>
        <td class="num" style="color:${k.ayer > 0 ? accentColor : '#f87171'};">${fmtMXN.format(k.ayer)}</td>
        <td class="num" style="color:var(--muted);">${fmtMXN.format(k.antier)}</td>
        <td style="text-align:right;">${renderSemaforo(k.ayer, k.antier)}</td>
      </tr>
    `;
  }).join("");

  const maxSede = Math.max(...u.sedes.map(s => s.monto), 1);
  document.getElementById(listSedeId).innerHTML = u.sedes.slice(0, 6).map(s => `
    <div class="sede-row">
      <div class="sede-head">
        <span style="color:#e2e8f0; font-weight:600;">${s.nombre}</span>
        <span class="mono" style="font-weight:700; color:${s.monto > 0 ? '#f8fafc' : 'var(--muted)'};">${fmtMXN.format(s.monto)}</span>
      </div>
      <div class="sede-bar-bg">
        <div class="sede-bar-fill" style="width:${Math.round((s.monto / maxSede) * 100)}%;"></div>
      </div>
    </div>
  `).join("");

  document.getElementById(tbodyMedId).innerHTML = u.topMedicos.length
    ? u.topMedicos.map(med => `
        <tr>
          <td style="font-weight:600; color:#e2e8f0;">${med.medico}</td>
          <td class="num" style="color:${accentColor};">${fmtMXN.format(med.monto)}</td>
        </tr>
      `).join("")
    : `<tr><td colspan="2" style="text-align:center;color:var(--muted);padding:8px;">Sin médicos en este corte</td></tr>`;
}

function animateCurrency(el, targetVal) {
  if (!el) return;
  if (document.body.classList.contains("snapshot-mode") || targetVal === 0) {
    el.textContent = fmtMXN.format(targetVal);
    return;
  }
  const duration = 650;
  const start = performance.now();
  function tick(now) {
    const p = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = fmtMXN.format(Math.round(targetVal * eased));
    if (p < 1) requestAnimationFrame(tick);
    else el.textContent = fmtMXN.format(targetVal);
  }
  requestAnimationFrame(tick);
}

async function renderSnapshot(targetDate) {
  const m = buildDailyMetrics(targetDate);

  document.getElementById("lblFechaAyer").textContent = m.targetDate;
  document.getElementById("lblFechaAntier").textContent = m.prevDate;
  animateCurrency(document.getElementById("kpiTotalDia"), m.totalDia);
  const diffTot = m.totalDia - m.totalPrev;
  const diffArrow = diffTot > 0 ? "▲" : (diffTot < 0 ? "▼" : "—");
  document.getElementById("kpiTotalDelta").textContent = `(${diffArrow} ${diffTot >= 0 ? "+" : ""}${fmtMXN.format(diffTot)})`;

  // PANEL SANARÉ
  const s = m.sanare;
  document.getElementById("sanareTagCount").textContent = `${s.countDia} infusión(es) hoy`;
  animateCurrency(document.getElementById("kpiSanareDia"), s.totalDia);
  document.getElementById("kpiSanareDelta").innerHTML = renderDeltaText(s.totalDia, s.totalPrev, m.prevDate);
  const pctSanare = CONFIG.metaMensualSanare ? (s.totalMes / CONFIG.metaMensualSanare) * 100 : 0;
  document.getElementById("sanareGaugeSvg").innerHTML = renderGaugeSvg(pctSanare, "#2dd4bf");
  animateCurrency(document.getElementById("kpiMesTotal"), s.totalMes);
  document.getElementById("kpiMesMeta").textContent = `Meta ${fmtMXN.format(CONFIG.metaMensualSanare)}`;
  document.getElementById("sanareSparkline").innerHTML = renderSparklineSvg(s.series7d, "#2dd4bf");
  renderUnitTables(s, "tbodyKamsSanare", "listSedesSanare", "tbodyMedicosSanare", "#34d399");

  // PANEL NOMAD
  const n = m.nomad;
  document.getElementById("nomadTagCount").textContent = `${n.countDia} cerrada(s) hoy`;
  animateCurrency(document.getElementById("kpiNomadDia"), n.totalDia);
  document.getElementById("kpiNomadDelta").innerHTML = renderDeltaText(n.totalDia, n.totalPrev, m.prevDate);
  const pctNomadCierre = n.totalCotizacionesMes ? (n.countMes / n.totalCotizacionesMes) * 100 : 0;
  document.getElementById("nomadGaugeSvg").innerHTML = renderGaugeSvg(pctNomadCierre, "#a78bfa");
  animateCurrency(document.getElementById("kpiNomadMes"), n.totalMes);
  document.getElementById("kpiNomadMesSub").textContent = `${n.countMes} cerrada(s) mes`;
  document.getElementById("nomadSparkline").innerHTML = renderSparklineSvg(n.series7d, "#a78bfa");
  renderUnitTables(n, "tbodyKamsNomad", "listSedesNomad", "tbodyMedicosNomad", "#a78bfa");

  // IA POR UNIDAD
  const aiDual = await generateDualGeminiAI(m);
  const sanareTxt = aiDual?.sanareTxt || buildUnitDeterministicAI("Sanaré", s, targetDate);
  const nomadTxt = aiDual?.nomadTxt || buildUnitDeterministicAI("Nomad", n, targetDate);

  document.getElementById("aiSanareBox").innerHTML = `<strong style="color:var(--teal);">🤖 IA SANARÉ:</strong> ${sanareTxt}`;
  document.getElementById("aiNomadBox").innerHTML = `<strong style="color:var(--purple);">🤖 IA NOMAD:</strong> ${nomadTxt}`;

  window.__SNAPSHOT_SUMMARY__ = {
    targetDate: m.targetDate,
    prevDate: m.prevDate,
    totalDia: m.totalDia,
    totalPrev: m.totalPrev,
    totalSanare: s.totalDia,
    saiCount: s.countDia,
    totalNomad: n.totalDia,
    nomadCount: n.countDia,
    totalMesSanare: s.totalMes,
    totalMesNomad: n.totalMes,
    kamRanking: s.kamRanking,
    nomadKamRanking: n.kamRanking,
    sedes: s.sedes,
    topMedicos: s.topMedicos,
    sanareTxt,
    nomadTxt
  };
}

function sanitizeISODate(raw) {
  const s = String(raw || "").trim().slice(0, 10);
  if (!/^202[0-9]-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.test(s)) return "";
  return s;
}

function classifyContadoStatus(estatus) {
  const e = normalizeText(estatus);
  if (/PERDIDA|RECHAZ|CANCEL/.test(e)) return "perdida";
  if (/CERRADA|ACEPT|FACTUR|APLICADA|ACTIVO|LIQUID/.test(e)) return "cerrada";
  return "pendiente";
}

function getCrmLinkage(crmKey, fallbackKam, fallbackStatus, fallbackMotivo) {
  const override = rawData.crmOverrides.get(crmKey);
  const comentarios = rawData.crmComentarios.get(crmKey) || [];
  const ultimoCom = comentarios.find(c => (c.comentario || "").trim());
  const estatus = override?.estatusGlobal || fallbackStatus;
  const kamRaw = override?.kam || ultimoCom?.kam || fallbackKam;
  const obs = ultimoCom?.comentario?.trim() || fallbackMotivo || "";
  return { estatus, kamRaw, obs, comentariosCount: comentarios.length, comentarios };
}

function detectMotivoBadge(obs) {
  const t = normalizeText(obs);
  if (!t) return "";
  if (t.includes("ALIVIA")) return `<span class="tag tag-lost" style="margin-right:4px;">Competencia: Alivia</span>`;
  if (/PRECIO|CARO|COSTO|BARATO|DESCUENTO/.test(t)) return `<span class="tag tag-pending" style="margin-right:4px;">Precio</span>`;
  if (/SEGURO|ASEGURADORA|REEMBOLSO|POLIZA/.test(t)) return `<span class="tag tag-sanare" style="margin-right:4px;">Seguro</span>`;
  if (/NO RESPOND|NO CONTEST|SIN RESPUESTA|PENDIENTE/.test(t)) return `<span class="tag tag-pending" style="margin-right:4px;">Sin respuesta</span>`;
  return "";
}

function collectContadoRows() {
  const rows = [];

  const isBolsillo = (txt) => {
    const t = normalizeText(txt);
    return t.includes("BOLSILLO") || t.includes("CONTADO") || t.includes("EFECTIVO");
  };

  // Nomad & Sanaré Cotizador (Firestore)
  const addFirestore = (list, origen, crmPrefix) => {
    list.forEach(r => {
      const pago = r.pago || r.tipoPago || r.aseguradora || r.formaPago || "";
      if (!isBolsillo(pago)) return;
      const crmKey = `${crmPrefix}_${r.id}`;
      const baseStatus = r.estatusGlobal || r.estatus1 || r.estatus || r.status1 || r.status || "Sin seguimiento";
      const baseMotivo = (r.motivoPerdida || r.comentarios || r.comentario || r.observaciones || "").trim();
      const crm = getCrmLinkage(crmKey, r.kam || r.KAM, baseStatus, baseMotivo);
      const kamObj = resolveKam(crm.kamRaw);
      rows.push({
        fecha: getNomadDate(r),
        origen,
        isCotizacion: true,
        kam: kamObj ? `${kamObj.nombre} (${kamObj.ubicacion})` : (crm.kamRaw || "Sin CAM"),
        medico: r.medico || r.MEDICO || "—",
        paciente: r.paciente || r.nombrePaciente || r.PACIENTE || "—",
        esquema: r.esquema || r.ESQUEMA || r.tratamiento || "—",
        monto: getNomadAmount(r),
        estatus: crm.estatus,
        tipoEstatus: classifyContadoStatus(crm.estatus),
        motivo: crm.obs,
        comentariosCount: crm.comentariosCount,
        sinMotivo: !crm.obs
      });
    });
  };

  addFirestore(rawData.nomad, "Nomad", "NOMAD");
  addFirestore(rawData.sanareCot, "Sanaré Cot", "SANARE");

  // Cotizador 3.0 (Firestore)
  rawData.cot30.forEach(r => {
    const pago = r.form?.pago || r.pago || r.tipoPago || r.aseguradora || "";
    if (pago && !isBolsillo(pago)) return;
    let total = parseMoney(r.total);
    let esquema = r.esquema || "";
    if (r.state && Array.isArray(r.state.items)) {
      const names = [];
      r.state.items.forEach(item => {
        if (item.nombre || item.medicamento) names.push(item.nombre || item.medicamento);
        if (!total) {
          const qty = item.qty || 1;
          const price = (item.innovador && item.innovador.BOLSILLO) ||
                        (item.patente && item.patente.BOLSILLO) ||
                        item.BOLSILLO || 0;
          total += parseMoney(price) * qty;
        }
      });
      if (!esquema && names.length) esquema = names.join(" + ");
    }
    const crmKey = `DASHBOARD_${r.id}`;
    const baseStatus = r.estatusGlobal || r.estatus || r.status || "Sin seguimiento";
    const baseMotivo = (r.motivoPerdida || r.comentarios || r.comentario || r.observaciones || "").trim();
    const crm = getCrmLinkage(crmKey, r.kam || r.KAM || r.form?.kam, baseStatus, baseMotivo);
    const kamObj = resolveKam(crm.kamRaw);
    rows.push({
      fecha: getNomadDate(r),
      origen: "Sanaré 3.0",
      isCotizacion: true,
      kam: kamObj ? `${kamObj.nombre} (${kamObj.ubicacion})` : (crm.kamRaw || "Sin CAM"),
      medico: r.form?.medico || r.medico || "—",
      paciente: r.form?.paciente || r.paciente || "—",
      esquema: esquema || "—",
      monto: total,
      estatus: crm.estatus,
      tipoEstatus: classifyContadoStatus(crm.estatus),
      motivo: crm.obs,
      comentariosCount: crm.comentariosCount,
      sinMotivo: !crm.obs
    });
  });

  // Supabase SAI (solo si el usuario elige incluir SAI facturados)
  rawData.sai.forEach(r => {
    if (!isBolsillo(r.aseguradora_pago_bolsillo)) return;
    const crm = getCrmLinkage(`SAI_${r.id}`, r.kam, r.estatus_paciente || "Facturado", (r.notas || "").trim());
    const kamObj = resolveKam(crm.kamRaw);
    rows.push({
      fecha: sanitizeISODate(r.fecha_infusion),
      origen: "SAI",
      isCotizacion: false,
      kam: kamObj ? `${kamObj.nombre} (${kamObj.ubicacion})` : (crm.kamRaw || "Sin CAM"),
      medico: r.medicos || "—",
      paciente: r.paciente || "—",
      esquema: r.tratamiento || "—",
      monto: parseMoney(r.monto_del_servicio),
      estatus: crm.estatus,
      tipoEstatus: classifyContadoStatus(crm.estatus),
      motivo: crm.obs,
      comentariosCount: crm.comentariosCount,
      sinMotivo: !crm.obs
    });
  });

  return rows.sort((a, b) => (b.fecha || "0000-00-00").localeCompare(a.fecha || "0000-00-00"));
}

async function renderContado() {
  const allContado = collectContadoRows();
  const fOrigen = document.getElementById("filtroContadoOrigen").value;
  const fPeriodo = document.getElementById("filtroContadoPeriodo").value;
  const kamSel = document.getElementById("filtroContadoKam");

  if (kamSel.options.length <= 1) {
    const kams = [...new Set(allContado.map(r => r.kam))].sort();
    kams.forEach(k => {
      const opt = document.createElement("option");
      opt.value = k;
      opt.textContent = k;
      kamSel.appendChild(opt);
    });
  }

  const now = new Date();
  const cutoff30 = toISODateLocal(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30));
  const currentMonth = toISODateLocal(now).slice(0, 7);

  const baseRows = allContado.filter(r => {
    if (fOrigen === "cotizaciones" && !r.isCotizacion) return false;
    if (fPeriodo === "30d" && (!r.fecha || r.fecha < cutoff30)) return false;
    if (fPeriodo === "mes" && (!r.fecha || !r.fecha.startsWith(currentMonth))) return false;
    return true;
  });

  const q = normalizeText(document.getElementById("filtroContadoTexto").value);
  const fKam = kamSel.value;
  const fEst = document.getElementById("filtroContadoEstatus").value;

  const filtered = baseRows.filter(r => {
    if (fKam !== "all" && r.kam !== fKam) return false;
    if (fEst !== "all" && r.tipoEstatus !== fEst) return false;
    if (q) {
      const hay = normalizeText(`${r.medico} ${r.paciente} ${r.esquema} ${r.motivo} ${r.kam}`);
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // KPIs precisos de Contado
  const cerradas = filtered.filter(r => r.tipoEstatus === "cerrada");
  const abiertas = filtered.filter(r => r.tipoEstatus === "pendiente");
  const perdidas = filtered.filter(r => r.tipoEstatus === "perdida");

  const sumM = (arr) => arr.reduce((s, r) => s + r.monto, 0);
  const totalM = sumM(filtered);
  const cerradasM = sumM(cerradas);
  const abiertasM = sumM(abiertas);
  const perdidasM = sumM(perdidas);
  const tasaCierre = filtered.length ? ((cerradas.length / filtered.length) * 100).toFixed(1) : "0.0";

  document.getElementById("ckpiTotal").textContent = fmtMXN.format(totalM);
  document.getElementById("ckpiTotalSub").textContent = `${filtered.length} cotización(es)`;
  document.getElementById("ckpiCerradas").textContent = fmtMXN.format(cerradasM);
  document.getElementById("ckpiCerradasSub").textContent = `${cerradas.length} cerrada(s) · ${tasaCierre}% cierre`;
  document.getElementById("ckpiAbiertas").textContent = fmtMXN.format(abiertasM);
  document.getElementById("ckpiAbiertasSub").textContent = `${abiertas.length} en seguimiento / sin seg.`;
  document.getElementById("ckpiPerdidas").textContent = fmtMXN.format(perdidasM);
  document.getElementById("ckpiPerdidasSub").textContent = `${perdidas.length} perdida(s)`;

  // Auditoría por CAM
  const kamStats = new Map();
  filtered.forEach(r => {
    const s = kamStats.get(r.kam) || { kam: r.kam, total: 0, cerradas: 0, abiertas: 0, perdidas: 0, sinMotivo: 0, montoPerdido: 0 };
    s.total++;
    if (r.tipoEstatus === "cerrada") s.cerradas++;
    else if (r.tipoEstatus === "pendiente") {
      s.abiertas++;
      if (r.sinMotivo) s.sinMotivo++;
    } else {
      s.perdidas++;
      s.montoPerdido += r.monto;
      if (r.sinMotivo) s.sinMotivo++;
    }
    kamStats.set(r.kam, s);
  });

  document.getElementById("tbodyContadoKamResumen").innerHTML = Array.from(kamStats.values())
    .sort((a, b) => b.total - a.total)
    .map(s => {
      const pct = s.total ? ((s.cerradas / s.total) * 100).toFixed(0) : "0";
      return `
        <tr>
          <td style="font-weight:700;">${s.kam}</td>
          <td class="num">${s.total}</td>
          <td class="num" style="color:var(--green);">${s.cerradas}</td>
          <td class="num" style="color:var(--amber);">${s.abiertas}</td>
          <td class="num" style="color:var(--red);">${s.perdidas}</td>
          <td class="num" style="color:${s.sinMotivo > 0 ? 'var(--red)' : 'var(--muted)'};">${s.sinMotivo}</td>
          <td class="num">${pct}%</td>
          <td class="num" style="color:var(--red);">${fmtMXN.format(s.montoPerdido)}</td>
        </tr>
      `;
    }).join("") || `<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:14px;">Sin datos en este periodo</td></tr>`;

  const sinMotivoTotal = filtered.filter(r => r.tipoEstatus !== "cerrada" && r.sinMotivo).length;
  document.getElementById("contadoResumenBadges").innerHTML = `
    <span class="tag tag-sanare">${filtered.length} registros</span>
    <span class="tag tag-lost">${sinMotivoTotal} sin motivo real</span>
  `;

  document.getElementById("tbodyContado").innerHTML = filtered.slice(0, 200).map(r => {
    const estCls = r.tipoEstatus === "perdida" ? "tag-lost" : (r.tipoEstatus === "cerrada" ? "tag-won" : "tag-pending");
    const origenCls = r.origen === "Nomad" ? "tag-nomad" : "tag-sanare";
    const motivoTag = detectMotivoBadge(r.motivo);
    const notasBadge = r.comentariosCount > 1 ? `<span class="tag tag-sanare" style="margin-left:4px;">💬 ${r.comentariosCount}</span>` : "";
    const motivoHtml = r.sinMotivo && r.tipoEstatus !== "cerrada"
      ? `<span class="tag tag-lost">⚠ Sin motivo capturado</span>`
      : `${motivoTag}${r.motivo || "—"}${notasBadge}`;
    return `
      <tr>
        <td style="white-space:nowrap;">${r.fecha || "Sin fecha"}</td>
        <td><span class="tag ${origenCls}">${r.origen}</span></td>
        <td>${r.kam}</td>
        <td style="font-weight:600;">${r.medico}</td>
        <td>${r.paciente}</td>
        <td>${r.esquema}</td>
        <td class="num">${fmtMXN.format(r.monto)}</td>
        <td><span class="tag ${estCls}">${r.estatus}</span></td>
        <td style="color:var(--muted); max-width:240px;">${motivoHtml}</td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="9" style="text-align:center;color:var(--muted);padding:20px;">Sin cotizaciones de contado con esos filtros</td></tr>`;

  const fechaCorte = document.getElementById("inputFechaCorte")?.value || getDefaultTargetDate();
  await renderSnapContadoResumen(allContado.filter(r => r.isCotizacion), fechaCorte);
}

async function generateContadoObsAI(monthLabel, stats) {
  const apiKey = localStorage.getItem("GEMINI_API_KEY");
  if (apiKey && stats.sampleObs.length) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text: `Eres el director comercial de INNVIDA. Resume en máximo 2 oraciones claras y directas por qué no salieron las cotizaciones de contado en el mes ${monthLabel}, usando estas cifras y observaciones reales de los KAMs en el CRM: ${JSON.stringify(stats)}`
            }]
          }]
        })
      });
      const json = await res.json();
      const txt = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (txt) return txt;
    } catch (e) {
      console.warn("Gemini Contado fallback:", e);
    }
  }

  const partes = [];
  if (stats.alivia > 0) partes.push(`${stats.alivia} por competencia directa (Alivia)`);
  if (stats.precio > 0) partes.push(`${stats.precio} por precio/costo`);
  if (stats.seguro > 0) partes.push(`${stats.seguro} migraron a seguro/reembolso`);
  if (stats.sinResp > 0) partes.push(`${stats.sinResp} sin respuesta del paciente/médico`);
  if (stats.otros > 0) partes.push(`${stats.otros} por otros motivos documentados`);

  const resumenMotivos = partes.length
    ? `Principales causas registradas en CRM: ${partes.join(", ")}.`
    : `No hay motivos específicos documentados en las observaciones del mes.`;

  const alertaSinMotivo = stats.sinMotivo > 0
    ? ` ⚠ Alerta: ${stats.sinMotivo} cotizaciones no cerradas (${fmtMXN.format(stats.montoSinMotivo)}) siguen sin observación real en CRM.`
    : "";

  const ejemplos = stats.sampleObs.length
    ? ` Ejemplos recientes: "${stats.sampleObs.slice(0, 2).join('" | "')}".`
    : "";

  return `${resumenMotivos}${alertaSinMotivo}${ejemplos}`;
}

async function renderSnapContadoResumen(allCots, targetDate) {
  const cont = document.getElementById("snapContadoResumen");
  const badge = document.getElementById("snapContadoBadge");
  const iaBox = document.getElementById("snapContadoIaBox");
  if (!cont) return;

  const monthPrefix = (targetDate || getDefaultTargetDate()).slice(0, 7);
  const cots = allCots.filter(r => (r.fecha || "").startsWith(monthPrefix));
  const periodoLabel = `Mes ${monthPrefix}`;

  const cerradas = cots.filter(r => r.tipoEstatus === "cerrada");
  const abiertas = cots.filter(r => r.tipoEstatus === "pendiente");
  const perdidas = cots.filter(r => r.tipoEstatus === "perdida");
  const noCerradas = cots.filter(r => r.tipoEstatus !== "cerrada");
  const sinMotivo = noCerradas.filter(r => r.sinMotivo);
  const sum = (arr) => arr.reduce((s, r) => s + r.monto, 0);
  const pctCierre = cots.length ? ((cerradas.length / cots.length) * 100).toFixed(1) : "0.0";

  if (badge) {
    badge.textContent = cots.length
      ? `${periodoLabel} · ${cots.length} cotizaciones de contado (Nomad + Sanaré + 3.0)`
      : `${periodoLabel} · Sin registros de cotizaciones de contado`;
  }

  const box = (lbl, val, sub, color) => `
    <div class="contado-mini">
      <div class="tele-lbl">${lbl}</div>
      <div class="mono" style="font-size:17px; font-weight:800; color:${color}; margin:4px 0 2px;">${val}</div>
      <div style="font-size:10.5px; color:var(--muted);">${sub}</div>
    </div>
  `;

  const boxLabel = cots.length ? `Cotizado (${monthPrefix})` : `Cotizado (${monthPrefix})`;
  cont.innerHTML = [
    box(boxLabel, fmtMXN.format(sum(cots)), `${cots.length} cotizaciones`, "#f8fafc"),
    box("Cerradas / Ganadas", fmtMXN.format(sum(cerradas)), `${cerradas.length} (${pctCierre}% cierre)`, "#34d399"),
    box("Abiertas / Seguimiento", fmtMXN.format(sum(abiertas)), `${abiertas.length} por cerrar`, "#fbbf24"),
    box("Perdidas / Canceladas", fmtMXN.format(sum(perdidas)), `${perdidas.length} perdidas`, "#f87171"),
    box("Sin Motivo en CRM", `${sinMotivo.length}`, `${fmtMXN.format(sum(sinMotivo))} sin dictamen`, "#f87171")
  ].join("");

  if (iaBox) {
    if (cots.length === 0) {
      iaBox.innerHTML = `<strong style="color:var(--amber);">🤖 Diagnóstico IA — Contado (${periodoLabel}):</strong> No se tienen registros de cotizaciones de contado en ${monthPrefix}. No se aprecian razones de pérdida debido a que el equipo comercial no ha registrado cotizaciones ni observaciones en el CRM para este mes.`;
      return;
    }

    const stats = { alivia: 0, precio: 0, seguro: 0, sinResp: 0, otros: 0, sinMotivo: sinMotivo.length, montoSinMotivo: sum(sinMotivo), sampleObs: [] };
    noCerradas.forEach(r => {
      if (r.sinMotivo) return;
      const t = normalizeText(r.motivo);
      if (t.includes("ALIVIA")) stats.alivia++;
      else if (/PRECIO|CARO|COSTO|BARATO|DESCUENTO/.test(t)) stats.precio++;
      else if (/SEGURO|ASEGURADORA|REEMBOLSO|POLIZA/.test(t)) stats.seguro++;
      else if (/NO RESPOND|NO CONTEST|SIN RESPUESTA|PENDIENTE/.test(t)) stats.sinResp++;
      else stats.otros++;
      if (stats.sampleObs.length < 4 && r.motivo.length > 4) {
        stats.sampleObs.push(`${r.kam.split(" (")[0]}: ${r.motivo.slice(0, 80)}`);
      }
    });

    if (noCerradas.length > 0 && stats.sampleObs.length === 0 && stats.alivia + stats.precio + stats.seguro + stats.sinResp + stats.otros === 0) {
      iaBox.innerHTML = `<strong style="color:#b45309;">🤖 Diagnóstico IA — Contado (${periodoLabel}):</strong> Se registraron ${noCerradas.length} cotizaciones no cerradas (${fmtMXN.format(sum(noCerradas))}), pero no se aprecian las razones porque el equipo comercial no está capturando sus observaciones en el CRM.`;
      return;
    }

    const textoIa = await generateContadoObsAI(monthPrefix, stats);
    iaBox.innerHTML = `<strong style="color:#b45309;">🤖 Diagnóstico IA — ¿Por qué no salieron las de contado (${periodoLabel})?:</strong> ${textoIa}`;
    window.__CONTADO_DIAGNOSIS__ = textoIa;
  }
}

async function renderAll() {
  const fechaInput = document.getElementById("inputFechaCorte");
  if (!fechaInput.dataset.userChanged) {
    fechaInput.value = getDefaultTargetDate();
  }
  await renderSnapshot(fechaInput.value);
  await renderContado();
  window.__SNAPSHOT_READY__ = true;
}

// UI Events
document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-view").forEach(v => v.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
  });
});

document.getElementById("inputFechaCorte").addEventListener("change", (e) => {
  if (e.target.value) {
    e.target.dataset.userChanged = "1";
    renderSnapshot(e.target.value);
    renderContado();
  }
});

document.getElementById("btnRecargar").addEventListener("click", () => initData());

document.getElementById("btnDescargarPng").addEventListener("click", async () => {
  const area = document.getElementById("snapshotCaptureArea");
  const btn = document.getElementById("btnDescargarPng");
  try {
    if (typeof window.html2canvas !== "function") {
      throw new Error("No se cargó html2canvas (revisa conexión a internet).");
    }
    btn.disabled = true;
    showToast("Generando imagen PNG...");
    const canvas = await window.html2canvas(area, {
      backgroundColor: "#05090e",
      scale: 2,
      useCORS: true,
      allowTaint: true,
      logging: false
    });
    const dataUrl = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.download = `snapshot-innvida-${document.getElementById("inputFechaCorte").value || "corte"}.png`;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast("Snapshot PNG descargado.");
  } catch (err) {
    console.error("Error al generar PNG:", err);
    showToast("No se pudo generar PNG: " + (err.message || err));
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("btnEnviarCorreo").addEventListener("click", async () => {
  const btn = document.getElementById("btnEnviarCorreo");
  const fecha = document.getElementById("inputFechaCorte").value || getDefaultTargetDate();
  if (!confirm(`¿Enviar ahora el correo ejecutivo con el Snapshot del corte ${fecha} a Dirección, Dr. Liy y equipo?`)) return;

  btn.disabled = true;
  const originalText = btn.textContent;
  btn.textContent = "⏳ Enviando...";
  try {
    // 1) Si se está sirviendo con el servidor local (http://127.0.0.1:4321)
    if (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost") {
      const res = await fetch("/api/send-now", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: fecha })
      });
      if (res.ok) {
        const data = await res.json();
        showToast("Correo enviado correctamente (" + (data.messageId || "OK") + ")");
        return;
      }
    }

    // 2) Desde web.app: disparar GitHub Actions (workflow_dispatch) con 1 clic
    let ghRepo = localStorage.getItem("GH_REPO") || "";
    let ghToken = localStorage.getItem("GH_TOKEN") || "";
    if (!ghRepo || !ghToken) {
      ghRepo = prompt("Para enviar desde la web, ingresa tu repo de GitHub (ej. usuario/innvida-reporte):", ghRepo) || "";
      if (!ghRepo.trim()) throw new Error("Envío cancelado: falta el repositorio de GitHub.");
      ghToken = prompt("Ingresa tu GitHub Personal Access Token (con permiso Actions: write):", ghToken) || "";
      if (!ghToken.trim()) throw new Error("Envío cancelado: falta el token de GitHub.");
      localStorage.setItem("GH_REPO", ghRepo.trim());
      localStorage.setItem("GH_TOKEN", ghToken.trim());
    }

    const ghRes = await fetch(`https://api.github.com/repos/${ghRepo}/actions/workflows/daily-report.yml/dispatches`, {
      method: "POST",
      headers: {
        "Accept": "application/vnd.github+json",
        "Authorization": `Bearer ${ghToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ ref: "main", inputs: { date: fecha } })
    });

    if (!ghRes.ok) {
      if (ghRes.status === 401 || ghRes.status === 403 || ghRes.status === 404) {
        localStorage.removeItem("GH_TOKEN");
      }
      const errTxt = await ghRes.text();
      throw new Error(`GitHub Actions error (${ghRes.status}): ${errTxt.slice(0, 140)}`);
    }

    showToast("🚀 Envío disparado en la nube. Llegará en ~45 segundos.");
  } catch (err) {
    showToast(err.message);
    alert(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
});

document.getElementById("btnConfigIa").addEventListener("click", () => {
  const current = localStorage.getItem("GEMINI_API_KEY") || "";
  const val = prompt("Ingresa tu Gemini API Key (opcional, para análisis IA en vivo en navegador):", current);
  if (val !== null) {
    if (val.trim()) localStorage.setItem("GEMINI_API_KEY", val.trim());
    else localStorage.removeItem("GEMINI_API_KEY");
    renderSnapshot(document.getElementById("inputFechaCorte").value);
    showToast("Configuración IA actualizada");
  }
});

["filtroContadoTexto", "filtroContadoOrigen", "filtroContadoPeriodo", "filtroContadoKam", "filtroContadoEstatus"].forEach(id => {
  document.getElementById(id).addEventListener("input", renderContado);
  document.getElementById(id).addEventListener("change", renderContado);
});

initData().catch(err => {
  console.error(err);
  document.getElementById("statusSync").textContent = "Error de conexión";
  showToast("Error cargando datos: " + err.message);
});
})();
