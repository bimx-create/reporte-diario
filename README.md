# Snapshot Diario Ejecutivo — Sanaré & Nomad (Listo para GitHub)

Carpeta lista para subir a un repositorio de GitHub y automatizar el envío diario del Snapshot por correo desde `soporte.sanare@sanaresalud.com`.

## 1. Subir a GitHub
Sube **todo el contenido de esta carpeta** (`subida/`) a la raíz de tu repositorio en GitHub (asegúrate de incluir la carpeta oculta `.github`).

## 2. Configurar Secrets en GitHub
En tu repositorio de GitHub ve a **Settings → Secrets and variables → Actions → New repository secret** y agrega:

- `SMTP_USER`: `soporte.sanare@sanaresalud.com`
- `SMTP_PASS`: Contraseña de aplicación (o contraseña SMTP de `soporte.sanare@sanaresalud.com`)
- `SMTP_HOST`: Servidor SMTP (ej. `smtp.gmail.com` si usan Google Workspace, o `smtp.office365.com` si usan Outlook/365, o el host de su hosting)
- `SMTP_PORT`: `465` (SSL) o `587` (STARTTLS)
- `SMTP_SECURE`: `true` (para puerto 465) o `false` (para puerto 587)
- `GEMINI_API_KEY`: *(Opcional)* Tu API Key de Gemini para que la IA redacte la síntesis y críticas comerciales.

## 3. Probar envío manual desde GitHub
Ve a la pestaña **Actions** → **Snapshot Diario 7AM CDMX** → **Run workflow** para probar el envío inmediato en cualquier momento.

## 4. Horario automático
Por defecto sale todos los días a las **7:00 AM (CDMX)**. Si deseas cambiarlo (por ejemplo a las 10:15 AM después de que capturen las recepcionistas), edita `.github/workflows/daily-report.yml`.
