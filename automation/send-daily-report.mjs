import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import nodemailer from "nodemailer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(__dirname, "out");
fs.mkdirSync(outDir, { recursive: true });

const config = JSON.parse(fs.readFileSync(path.join(rootDir, "config.json"), "utf8"));

const args = process.argv.slice(2);
const isDryRun = args.includes("--dry-run");
const dateArg = args.find(a => a.startsWith("--date="))?.split("=")[1];

const fmtMXN = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
  maximumFractionDigits: 0
});

function getYesterdayCDMX() {
  if (dateArg && /^\d{4}-\d{2}-\d{2}$/.test(dateArg)) return dateArg;
  const now = new Date();
  const mxNow = new Date(now.toLocaleString("en-US", { timeZone: config.zonaHoraria || "America/Mexico_City" }));
  mxNow.setDate(mxNow.getDate() - 1);
  const y = mxNow.getFullYear();
  const m = String(mxNow.getMonth() + 1).padStart(2, "0");
  const d = String(mxNow.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png"
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      const filePath = path.join(rootDir, rel);
      if (!filePath.startsWith(rootDir) || !fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, port });
    });
  });
}

async function buildEmailSynthesis(summary, contadoDiag) {
  if (!summary) {
    return {
      hallazgos: "No se pudo extraer el resumen detallado de datos.",
      criticaComercial: "Revisar conexión con Supabase/Firebase.",
      mejoras: ["Confirmar captura en SAI y Nomad.", "Revisar observaciones en CRM 2.0."]
    };
  }

  if (process.env.GEMINI_API_KEY) {
    try {
      const prompt = `Eres el Director Comercial de INNVIDA (Sanaré + Nomad). Redacta una síntesis ejecutiva directa, sin rodeos y exigente con el equipo comercial para acompañar el Snapshot diario por correo.
Devuelve SOLO JSON válido con las llaves:
- "hallazgos": párrafo corto (2-3 oraciones) explicando qué se encontró en el corte ${summary.targetDate} vs ${summary.prevDate} (ventas totales, Sanaré, Nomad, sede líder y médicos).
- "criticaComercial": párrafo directo y firme señalando qué KAMs no vendieron ($0), qué está estancado y la falta de registro de observaciones en CRM si aplica.
- "mejoras": array de 3 acciones concretas y exigibles para ejecutar hoy mismo.
Datos del día: ${JSON.stringify(summary)}
Diagnóstico de cotizaciones de contado: ${contadoDiag || "Sin datos"}`;

      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" }
        })
      });
      const json = await res.json();
      const txt = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (txt) return JSON.parse(txt);
    } catch (e) {
      console.warn("Gemini email synthesis fallback:", e.message);
    }
  }

  const sinVenta = (summary.kamRanking || []).filter(k => k.ayer === 0).map(k => `${k.nombre} (${k.ubicacion})`);
  const conVenta = (summary.kamRanking || []).filter(k => k.ayer > 0).map(k => `${k.nombre} (${fmtMXN.format(k.ayer)})`);
  const diff = summary.totalDia - summary.totalPrev;
  const sedeLider = summary.sedes?.[0];

  return {
    hallazgos: `En el corte del ${summary.targetDate} se registró una venta total de ${fmtMXN.format(summary.totalDia)} (${diff >= 0 ? "+" : ""}${fmtMXN.format(diff)} vs ${summary.prevDate}). Sanaré aportó ${fmtMXN.format(summary.totalSanare)} (${summary.saiCount} infusiones) y Nomad ${fmtMXN.format(summary.totalNomad)} (${summary.nomadCount} cerradas). Acumulado del mes en Sanaré: ${fmtMXN.format(summary.totalMesSanare)}. Sede líder: ${sedeLider ? `${sedeLider.nombre} (${fmtMXN.format(sedeLider.monto)})` : "Sin movimiento"}.`,
    criticaComercial: `${conVenta.length ? `Único(s) KAM con cierre: ${conVenta.join(", ")}.` : "Ningún KAM registró cierres ayer."} ${sinVenta.length ? `KAMs en $0 que requieren rendición de cuentas hoy: ${sinVenta.join(", ")}.` : ""} ${contadoDiag || ""}`,
    mejoras: [
      sinVenta.length ? `Exigir reporte de pipeline antes de las 11:00 AM a los KAMs en $0 (${sinVenta.slice(0, 3).join(", ")}).` : "Mantener seguimiento diario por sede.",
      "Obligar captura de motivo real y seguimiento en CRM 2.0 para todas las cotizaciones de contado (pago de bolsillo); lo que no se documenta se pierde frente a competencia.",
      "Validar que recepción/operaciones registre en SAI y Nomad antes de las 10:00 AM para que el corte refleje el 100% de la facturación."
    ]
  };
}

export async function runReport({ targetDate: forcedDate, dryRun = isDryRun } = {}) {
  const targetDate = forcedDate || getYesterdayCDMX();
  const baseUrl = process.env.SNAPSHOT_URL ? process.env.SNAPSHOT_URL.replace(/\/+$/, "") : null;
  console.log(`[Snapshot] Generando reporte para corte: ${targetDate} (dryRun=${dryRun}, source=${baseUrl || "local"})`);

  let server = null;
  let url = "";
  if (baseUrl) {
    url = `${baseUrl}/index.html?snapshot=1&date=${targetDate}`;
  } else {
    const srv = await startStaticServer();
    server = srv.server;
    url = `http://127.0.0.1:${srv.port}/index.html?snapshot=1&date=${targetDate}`;
  }
  const screenshotPath = path.join(outDir, `snapshot-${targetDate}.png`);

  let browser;
  let summary = null;
  let contadoDiag = "";
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1380, height: 1020 }, deviceScaleFactor: 2 });

    if (process.env.GEMINI_API_KEY) {
      await context.addInitScript((key) => {
        localStorage.setItem("GEMINI_API_KEY", key);
      }, process.env.GEMINI_API_KEY);
    }

    const page = await context.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction(() => window.__SNAPSHOT_READY__ === true, { timeout: 45000 });
    await page.waitForTimeout(1200);

    summary = await page.evaluate(() => window.__SNAPSHOT_SUMMARY__ || null);
    contadoDiag = await page.evaluate(() => window.__CONTADO_DIAGNOSIS__ || "");

    const captureEl = page.locator("#snapshotCaptureArea");
    await captureEl.screenshot({ path: screenshotPath });
    console.log(`[Snapshot] Imagen guardada en: ${screenshotPath}`);
  } finally {
    if (browser) await browser.close();
    if (server) server.close();
  }

  const synthesis = await buildEmailSynthesis(summary, contadoDiag);

  const emailHtml = `
    <div style="font-family:Arial,Helvetica,sans-serif; background:#f3f5f8; padding:20px; color:#0f172a;">
      <div style="max-width:960px; margin:0 auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:20px;">
        <h2 style="margin:0 0 8px; font-size:18px; color:#0f172a;">📊 Snapshot Diario Ejecutivo (Sanaré + Nomad) · Corte ${targetDate}</h2>
        <p style="margin:0 0 16px; font-size:13px; color:#475569;">Resumen automático de facturación real, desempeño por KAM y auditoría de cotizaciones de contado.</p>

        <div style="background:#f8fafc; border:1px solid #e2e8f0; border-left:4px solid #0d9488; border-radius:8px; padding:12px 14px; margin-bottom:12px; font-size:13px; line-height:1.5;">
          <strong style="color:#0f766e;">1. Qué se encontró en el día:</strong><br/>
          ${synthesis.hallazgos}
        </div>

        <div style="background:#fef2f2; border:1px solid #fecaca; border-left:4px solid #dc2626; border-radius:8px; padding:12px 14px; margin-bottom:12px; font-size:13px; line-height:1.5;">
          <strong style="color:#b91c1c;">2. Focos Rojos Comerciales (KAMs y CRM):</strong><br/>
          ${synthesis.criticaComercial}
        </div>

        <div style="background:#fffbeb; border:1px solid #fde68a; border-left:4px solid #d97706; border-radius:8px; padding:12px 14px; margin-bottom:18px; font-size:13px; line-height:1.5;">
          <strong style="color:#b45309;">3. Acciones y Mejoras Exigibles Hoy:</strong>
          <ul style="margin:6px 0 0; padding-left:18px;">
            ${(synthesis.mejoras || []).map(m => `<li style="margin-bottom:4px;">${m}</li>`).join("")}
          </ul>
        </div>

        <div style="border-radius:10px; overflow:hidden; border:1px solid #cbd5e1;">
          <img src="cid:snapshot-innvida" alt="Snapshot Diario INNVIDA ${targetDate}" style="width:100%; height:auto; display:block;" />
        </div>

        <p style="margin:14px 0 0; font-size:11px; color:#64748b;">
          Reporte automatizado INNVIDA · Generado en vivo desde Supabase (SAI) + Firebase (Nomad, Sanaré, Cotizador 3.0 y CRM 2.0).
        </p>
      </div>
    </div>
  `;

  if (dryRun) {
    const previewPath = path.join(outDir, `email-preview-${targetDate}.html`);
    fs.writeFileSync(previewPath, emailHtml.replace("cid:snapshot-innvida", `snapshot-${targetDate}.png`), "utf8");
    console.log(`[Dry-Run] Preview de correo guardado en: ${previewPath}`);
    return { dryRun: true, targetDate, screenshotPath, previewPath };
  }

  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    throw new Error("Faltan variables SMTP_USER y SMTP_PASS para enviar el correo.");
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_SECURE || "true") === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });

  const toList = (config.destinatarios?.to || []).map(d => d.email).filter(Boolean);
  const ccList = (config.destinatarios?.cc || []).map(d => d.email).filter(Boolean);

  const info = await transporter.sendMail({
    from: process.env.MAIL_FROM || config.destinatarios?.from || process.env.SMTP_USER,
    to: toList.join(", "),
    cc: ccList.join(", "),
    subject: `📊 Snapshot Diario Sanaré + Nomad | Corte ${targetDate}`,
    html: emailHtml,
    attachments: [
      {
        filename: `snapshot-innvida-${targetDate}.png`,
        path: screenshotPath,
        cid: "snapshot-innvida"
      }
    ]
  });

  console.log(`[Correo] Enviado correctamente. MessageId: ${info.messageId}`);
  return { sent: true, targetDate, messageId: info.messageId };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runReport().catch((err) => {
    console.error("Error ejecutando reporte diario:", err);
    process.exit(1);
  });
}
