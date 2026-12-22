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

function getDefaultYesterday() {
  if (params.get("date") && /^\d{4}-\d{2}-\d{2}$/.test(params.get("date"))) {
    return params.get("date");
  }
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return toISODateLocal(d);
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

function buildDailyMetrics(targetDate) {
  const prevDate = getPrevDay(targetDate);
  const monthPrefix = targetDate.slice(0, 7);

  // 1. Sanaré (Supabase)
  const saiTarget = rawData.sai.filter(r =>
    ["SANARE", "LMP"].includes(normalizeText(r.marca)) &&
    (r.fecha_infusion || "").slice(0, 10) === targetDate &&
    parseMoney(r.monto_del_servicio) > 0
  );
  const saiPrev = rawData.sai.filter(r =>
    ["SANARE", "LMP"].includes(normalizeText(r.marca)) &&
    (r.fecha_infusion || "").slice(0, 10) === prevDate &&
    parseMoney(r.monto_del_servicio) > 0
  );
  const saiMonth = rawData.sai.filter(r =>
    ["SANARE", "LMP"].includes(normalizeText(r.marca)) &&
    (r.fecha_infusion || "").slice(0, 7) === monthPrefix &&
    parseMoney(r.monto_del_servicio) > 0
  );

  // 2. Nomad (Firestore: cotizador-nomad + prixz-nomad)
  const allNomad = [...rawData.nomad, ...rawData.prixzNomad];
  const nomadTarget = allNomad.filter(r => isNomadClosed(r) && getNomadDate(r) === targetDate);
  const nomadPrev = allNomad.filter(r => isNomadClosed(r) && getNomadDate(r) === prevDate);
  const nomadMonth = allNomad.filter(r => isNomadClosed(r) && getNomadDate(r).startsWith(monthPrefix));

  const totalSanare = saiTarget.reduce((s, r) => s + parseMoney(r.monto_del_servicio), 0);
  const totalSanarePrev = saiPrev.reduce((s, r) => s + parseMoney(r.monto_del_servicio), 0);
  const totalNomad = nomadTarget.reduce((s, r) => s + getNomadAmount(r), 0);
  const totalNomadPrev = nomadPrev.reduce((s, r) => s + getNomadAmount(r), 0);
  const totalMesNomad = nomadMonth.reduce((s, r) => s + getNomadAmount(r), 0);

  const totalDia = totalSanare + totalNomad;
  const totalPrev = totalSanarePrev + totalNomadPrev;
  const totalMesSanare = saiMonth.reduce((s, r) => s + parseMoney(r.monto_del_servicio), 0);

  // 3. KAM Ranking
  const kamMap = new Map();
  CONFIG.kams.filter(k => k.activo).forEach(k => {
    kamMap.set(k.nombre, {
      nombre: k.nombre,
      ubicacion: k.ubicacion,
      ayer: 0,
      antier: 0,
      sanareAyer: 0,
      nomadAyer: 0
    });
  });

  const addKamSale = (rawKam, amount, unit, isTarget) => {
    const kObj = resolveKam(rawKam);
    if (!kObj) return;
    const entry = kamMap.get(kObj.nombre);
    if (isTarget) {
      entry.ayer += amount;
      if (unit === "sanare") entry.sanareAyer += amount;
      else entry.nomadAyer += amount;
    } else {
      entry.antier += amount;
    }
  };

  saiTarget.forEach(r => addKamSale(r.kam, parseMoney(r.monto_del_servicio), "sanare", true));
  saiPrev.forEach(r => addKamSale(r.kam, parseMoney(r.monto_del_servicio), "sanare", false));
  nomadTarget.forEach(r => addKamSale(r.kam || r.KAM, getNomadAmount(r), "nomad", true));
  nomadPrev.forEach(r => addKamSale(r.kam || r.KAM, getNomadAmount(r), "nomad", false));

  const kamRanking = Array.from(kamMap.values()).sort((a, b) => b.ayer - a.ayer);

  // 4. Sedes (Sanaré + Nomad)
  const sedeMap = new Map();
  CONFIG.sedes.forEach(s => sedeMap.set(s, 0));
  saiTarget.forEach(r => {
    const s = r.sede || "Sin sede";
    sedeMap.set(s, (sedeMap.get(s) || 0) + parseMoney(r.monto_del_servicio));
  });
  nomadTarget.forEach(r => {
    const s = r.sede || "Nomad / Nacional";
    sedeMap.set(s, (sedeMap.get(s) || 0) + getNomadAmount(r));
  });
  const sedes = Array.from(sedeMap.entries())
    .map(([nombre, monto]) => ({ nombre, monto }))
    .sort((a, b) => b.monto - a.monto);

  // 5. Médicos destacados del día
  const medMap = new Map();
  saiTarget.forEach(r => {
    const m = (r.medicos || "").trim();
    if (!m) return;
    const key = `${m}__Sanaré`;
    const cur = medMap.get(key) || { medico: m, unidad: "Sanaré", monto: 0 };
    cur.monto += parseMoney(r.monto_del_servicio);
    medMap.set(key, cur);
  });
  nomadTarget.forEach(r => {
    const m = (r.medico || r.MEDICO || "").trim();
    if (!m) return;
    const key = `${m}__Nomad`;
    const cur = medMap.get(key) || { medico: m, unidad: "Nomad", monto: 0 };
    cur.monto += getNomadAmount(r);
    medMap.set(key, cur);
  });
  const topMedicos = Array.from(medMap.values()).sort((a, b) => b.monto - a.monto).slice(0, 5);

  return {
    targetDate,
    prevDate,
    totalDia,
    totalPrev,
    totalSanare,
    saiCount: saiTarget.length,
    totalNomad,
    nomadCount: nomadTarget.length,
    totalMesNomad,
    nomadMonthCount: nomadMonth.length,
    totalMesSanare,
    kamRanking,
    sedes,
    topMedicos
  };
}

function buildDeterministicAI(metrics) {
  const estancados = metrics.kamRanking.filter(k => k.ayer === 0).map(k => `${k.nombre} (${k.ubicacion})`);
  const lider = metrics.kamRanking[0];
  const topMed = metrics.topMedicos[0];
  const sedeLider = metrics.sedes[0];
  const delta = metrics.totalDia - metrics.totalPrev;
  const deltaPct = metrics.totalPrev > 0 ? ((delta / metrics.totalPrev) * 100).toFixed(1) : null;

  const hitoTxt = metrics.totalDia > 0
    ? `Facturación combinada de ${fmtMXN.format(metrics.totalDia)} (${delta >= 0 ? "+" : ""}${fmtMXN.format(delta)}${deltaPct !== null ? ` / ${deltaPct}%` : ""} vs día previo). Sede líder: ${sedeLider ? sedeLider.nombre : "N/A"} (${fmtMXN.format(sedeLider?.monto || 0)}).`
    : `Sin facturación registrada en la fecha de corte (${metrics.targetDate}).`;

  const estancadosTxt = estancados.length
    ? `Sin cierres ayer: ${estancados.join(", ")}. Requieren revisión de pipeline hoy a primera hora.`
    : `Todos los KAMs activos registraron movimiento en el corte.`;

  const destacadoTxt = [
    lider && lider.ayer > 0 ? `Top KAM: ${lider.nombre} (${lider.ubicacion}) con ${fmtMXN.format(lider.ayer)}.` : "Sin KAM líder con venta positiva.",
    topMed ? `Médico destacado: ${topMed.medico} (${topMed.unidad}) con ${fmtMXN.format(topMed.monto)}.` : ""
  ].filter(Boolean).join(" ");

  const ideas = [
    estancados.length ? `1. Hacer check-in 9:00 AM con ${estancados[0]} para destrabar cotizaciones pendientes.` : "1. Mantener ritmo de cierres en sedes activas.",
    "2. Revisar cotizaciones de contado (pago de bolsillo) abiertas de los últimos 7 días antes de que se pierdan por precio.",
    sedeLider && sedeLider.monto > 0 ? `3. Replicar la mezcla de esquemas de ${sedeLider.nombre} en sedes con menor tracción.` : "3. Confirmar registro oportuno de infusiones del día en SAI y Nomad."
  ];

  return { hitoTxt, estancadosTxt, destacadoTxt, ideas };
}

async function generateGeminiAI(metrics) {
  const apiKey = localStorage.getItem("GEMINI_API_KEY");
  if (!apiKey) return null;

  const prompt = `Eres el analista comercial ejecutivo de INNVIDA (Sanaré + Nomad).
Analiza estos datos del corte ${metrics.targetDate} vs ${metrics.prevDate} y responde SOLO en JSON válido con llaves: "hitoTxt", "estancadosTxt", "destacadoTxt", "ideas" (array de 3 strings cortos y accionables).
Datos: ${JSON.stringify({
    totalDia: metrics.totalDia,
    totalPrev: metrics.totalPrev,
    sanare: metrics.totalSanare,
    nomad: metrics.totalNomad,
    kams: metrics.kamRanking,
    sedes: metrics.sedes.slice(0, 6),
    topMedicos: metrics.topMedicos
  })}`;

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
    console.warn("Gemini fallback:", e);
    return null;
  }
}

function renderSemaforo(ayer, antier) {
  if (ayer === 0 && antier === 0) {
    return `<span class="semaforo sem-zero">● $0</span>`;
  }
  if (ayer > antier) {
    return `<span class="semaforo sem-up">▲ Subió</span>`;
  }
  if (ayer < antier) {
    return `<span class="semaforo sem-down">▼ Bajó</span>`;
  }
  return `<span class="semaforo sem-flat">— Igual</span>`;
}

async function renderSnapshot(targetDate) {
  const m = buildDailyMetrics(targetDate);

  document.getElementById("lblFechaAyer").textContent = m.targetDate;
  document.getElementById("lblFechaAntier").textContent = m.prevDate;

  // KPIs
  document.getElementById("kpiTotalDia").textContent = fmtMXN.format(m.totalDia);
  const diff = m.totalDia - m.totalPrev;
  const diffClass = diff > 0 ? "sem-up" : (diff < 0 ? "sem-down" : "sem-flat");
  const diffArrow = diff > 0 ? "▲" : (diff < 0 ? "▼" : "—");
  document.getElementById("kpiTotalDelta").innerHTML =
    `<span class="semaforo ${diffClass}">${diffArrow} ${diff >= 0 ? "+" : ""}${fmtMXN.format(diff)}</span> vs ${m.prevDate}`;

  document.getElementById("kpiSanareDia").textContent = fmtMXN.format(m.totalSanare);
  document.getElementById("kpiSanareSub").textContent = `${m.saiCount} infusión(es) facturada(s)`;

  document.getElementById("kpiNomadDia").textContent = fmtMXN.format(m.totalNomad);
  document.getElementById("kpiNomadSub").textContent = `${m.nomadCount} hoy · Mes: ${fmtMXN.format(m.totalMesNomad)} (${m.nomadMonthCount})`;

  document.getElementById("kpiMesTotal").textContent = fmtMXN.format(m.totalMesSanare);
  const pctMeta = CONFIG.metaMensualSanare ? ((m.totalMesSanare / CONFIG.metaMensualSanare) * 100).toFixed(1) : 0;
  document.getElementById("kpiMesMeta").textContent = `${pctMeta}% de meta (${fmtMXN.format(CONFIG.metaMensualSanare)})`;

  // Ranking KAMs
  document.getElementById("tbodyKams").innerHTML = m.kamRanking.map((k, idx) => {
    const rankCls = k.ayer === 0 ? "rank-zero" : (idx < 3 ? `rank-${idx + 1}` : "");
    return `
      <tr>
        <td><span class="rank-badge ${rankCls}">${idx + 1}</span></td>
        <td>
          <div style="font-weight:700; color:#0f172a;">${k.nombre}</div>
          <div class="kam-loc">(${k.ubicacion})</div>
        </td>
        <td class="num" style="color:${k.ayer > 0 ? '#16a34a' : '#dc2626'};">${fmtMXN.format(k.ayer)}</td>
        <td class="num" style="color:var(--muted);">${fmtMXN.format(k.antier)}</td>
        <td style="text-align:right;">${renderSemaforo(k.ayer, k.antier)}</td>
      </tr>
    `;
  }).join("");

  // Sedes
  const maxSede = Math.max(...m.sedes.map(s => s.monto), 1);
  document.getElementById("listSedes").innerHTML = m.sedes.map(s => `
    <div class="sede-row">
      <div class="sede-head">
        <span style="font-weight:600; color:#0f172a;">${s.nombre}</span>
        <span style="font-weight:700; color:${s.monto > 0 ? '#0f172a' : 'var(--muted)'};">${fmtMXN.format(s.monto)}</span>
      </div>
      <div class="sede-bar-bg">
        <div class="sede-bar-fill" style="width:${Math.round((s.monto / maxSede) * 100)}%;"></div>
      </div>
    </div>
  `).join("");

  // Médicos
  document.getElementById("tbodyMedicos").innerHTML = m.topMedicos.length
    ? m.topMedicos.map(med => `
        <tr>
          <td style="font-weight:600;">${med.medico}</td>
          <td><span class="tag ${med.unidad === "Sanaré" ? "tag-sanare" : "tag-nomad"}">${med.unidad}</span></td>
          <td class="num" style="color:var(--green);">${fmtMXN.format(med.monto)}</td>
        </tr>
      `).join("")
    : `<tr><td colspan="3" style="text-align:center;color:var(--muted);padding:12px;">Sin médicos facturados en esta fecha</td></tr>`;

  // AI Insights (injected by automation > Gemini browser key > deterministic fallback)
  let ai = window.__INJECTED_AI__ || await generateGeminiAI(m);
  const badgeEl = document.getElementById("aiBadge");
  if (ai) {
    badgeEl.textContent = window.__INJECTED_AI__ ? "Gemini IA (Auto)" : "Gemini IA";
  } else {
    ai = buildDeterministicAI(m);
    badgeEl.textContent = "Reglas Inteligentes";
  }

  document.getElementById("aiInsightsContainer").innerHTML = `
    <div class="ai-section">
      <div class="ai-section-title" style="color:var(--green);">📈 Hito &amp; Pulso General</div>
      <div>${ai.hitoTxt}</div>
    </div>
    <div class="ai-section">
      <div class="ai-section-title" style="color:var(--red);">🚨 KAMs Estancados / Sin Movimiento</div>
      <div>${ai.estancadosTxt}</div>
    </div>
    <div class="ai-section">
      <div class="ai-section-title" style="color:var(--blue);">⭐ Destacados del Día</div>
      <div>${ai.destacadoTxt}</div>
    </div>
    <div class="ai-section">
      <div class="ai-section-title" style="color:var(--amber);">💡 3 Acciones para Hoy</div>
      <div>${(ai.ideas || []).map(i => `<div style="margin-bottom:3px;">${i}</div>`).join("")}</div>
    </div>
  `;

  window.__SNAPSHOT_SUMMARY__ = {
    targetDate: m.targetDate,
    prevDate: m.prevDate,
    totalDia: m.totalDia,
    totalPrev: m.totalPrev,
    totalSanare: m.totalSanare,
    saiCount: m.saiCount,
    totalNomad: m.totalNomad,
    nomadCount: m.nomadCount,
    totalMesSanare: m.totalMesSanare,
    totalMesNomad: m.totalMesNomad,
    kamRanking: m.kamRanking,
    sedes: m.sedes,
    topMedicos: m.topMedicos,
    ai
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

  const fechaCorte = document.getElementById("inputFechaCorte")?.value || getDefaultYesterday();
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

  const monthPrefix = (targetDate || getDefaultYesterday()).slice(0, 7);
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
    <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px 12px;">
      <div style="font-size:10.5px; font-weight:700; text-transform:uppercase; color:var(--muted);">${lbl}</div>
      <div style="font-size:18px; font-weight:800; color:${color}; margin:4px 0 2px;">${val}</div>
      <div style="font-size:11px; color:var(--muted);">${sub}</div>
    </div>
  `;

  cont.innerHTML = [
    box(`Cotizado (${monthPrefix})`, fmtMXN.format(sum(cots)), `${cots.length} cotizaciones`, "#0f172a"),
    box("Cerradas / Ganadas", fmtMXN.format(sum(cerradas)), `${cerradas.length} (${pctCierre}% cierre)`, "#16a34a"),
    box("Abiertas / Seguimiento", fmtMXN.format(sum(abiertas)), `${abiertas.length} por cerrar`, "#d97706"),
    box("Perdidas / Canceladas", fmtMXN.format(sum(perdidas)), `${perdidas.length} perdidas`, "#dc2626"),
    box("Sin Motivo en CRM", `${sinMotivo.length}`, `${fmtMXN.format(sum(sinMotivo))} sin dictamen`, "#dc2626")
  ].join("");

  if (iaBox) {
    if (cots.length === 0) {
      iaBox.innerHTML = `<strong style="color:#b45309;">🤖 Diagnóstico IA — Contado (${periodoLabel}):</strong> No se tienen registros de cotizaciones de contado en ${monthPrefix}. No se aprecian razones de pérdida debido a que el equipo comercial no ha registrado cotizaciones ni observaciones en el CRM para este mes.`;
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
  if (!fechaInput.value) fechaInput.value = getDefaultYesterday();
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
      backgroundColor: "#f3f5f8",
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
  const fecha = document.getElementById("inputFechaCorte").value || getDefaultYesterday();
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
