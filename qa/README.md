# QA local

Ejecutar `bun install --frozen-lockfile`, `bun run test`, `bunx tsc --noEmit` y `sh qa/run_security.sh` (PostgreSQL local en PATH). Los scripts de navegador emplean Playwright instalado aparte, jamás un perfil real.
Para reproducirlos arranque el candidato con:

```sh
VITE_SUPABASE_URL=http://127.0.0.1:18765 \
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_synthetic_only \
VITE_SUPABASE_PROJECT_ID=synthetic PORT=18764 bun run preview
# Otra terminal, PLAYWRIGHT_MODULE apunta a una instalación autorizada de playwright.
QA_OUTPUT_DIR=/tmp/nuestro-qa PLAYWRIGHT_MODULE=/ruta/a/playwright node qa/browser-smoke.cjs
QA_OUTPUT_DIR=/tmp/nuestro-qa PLAYWRIGHT_MODULE=/ruta/a/playwright node qa/browser-interactions.cjs
```
Todo backend se simula en el navegador. No abrir con una sesión real ni configurar credenciales de producción. CHROME_PATH permite elegir binario local.

## Aurora Flow
Con el mismo servidor local y las mismas variables sintéticas, ejecutar:
```sh
QA_OUTPUT_DIR=/tmp/nuestro-flow PLAYWRIGHT_MODULE=/ruta/a/playwright node qa/browser-flow.cjs
```
La prueba simula escrituras en memoria y rechazos de notificaciones/guardados; navega por chat, recuerdos, calendario, lista y promesas. No utiliza conexiones reales, fotos personales ni cuentas de producción. La matriz integral sigue comprobando las 41 vistas en escritorio y móvil.

## Brisa: densidad, reflujo, tacto y media
Con servidor sintético anterior, ejecutar:
```sh
QA_OUTPUT_DIR=/tmp/brisa-dpi PLAYWRIGHT_MODULE=/ruta/a/playwright node qa/browser-dpi.cjs
QA_OUTPUT_DIR=/tmp/brisa-gallery PLAYWRIGHT_MODULE=/ruta/a/playwright node qa/browser-gallery-perf.cjs
QA_WIDTH=568 QA_HEIGHT=320 QA_DPR=3 QA_OUTPUT_DIR=/tmp/brisa-touch PLAYWRIGHT_MODULE=/ruta/a/playwright node qa/browser-touch.cjs
```
La matriz usa anchos CSS de 280–1920 y densidades 1–4; también aumenta el texto al 125%. El caso táctil utiliza un contexto real de Playwright con hasTouch/deviceScaleFactor y verifica ancho y densidad aplicados. Galería de 100 fotos ficticias mide la adquisición inicial de URLs firmadas, luego scroll y apertura de la última foto; no mide una red real.
