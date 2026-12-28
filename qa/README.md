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
