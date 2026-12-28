# Cine juntos · restauración y QA

**Origen verificable:** d6d007457984ae7e8756d11026d0617956759a25 tenía biblioteca, filtros, favoritos/vistas, fuentes ES/EN, carga privada, controles compartidos y catálogo abierto. La restauración mantiene biblioteca, fuentes aportadas y controles; **no descarga, busca ni incluye películas, música o fuentes de streaming de terceros**. Cada espectador carga voluntariamente el enlace autorizado o una URL privada firmada. Sin el navegador de la otra persona, la app no garantiza asistencia, reproducción o recepción de sonido. El usuario decide y certifica el permiso de compartir. Enlaces externos pueden revelar IP al proveedor y redirigir fuera de la app; no hay proxy, transcodificación, DRM ni elusión de controles. La app no garantiza disponibilidad, codec, duración, sincronía exacta o derechos de terceros.

## Activación previa al frontend

Aplicar `docs/deploy/20261228_restauracion_cine.sql` **solo** al proyecto confirmado y con respaldo, tras inspeccionar sus metadatos de esquema. Verificar las tablas/columnas originales `cinema_movies`, `cinema_commands`, `couple_members` y `storage.objects`, RLS y sus políticas permisivas originales y la publicación `supabase_realtime`. Confirmar bucket `cinema` privado (si no existe, la migración lo crea privado; si existe público, la migración aborta). Confirmar ausencia de tablas/RPC/políticas nuevas antes de ejecutar una vez. No copiar ni borrar filas privadas. Esta migración revoca comandos legacy directos y conserva su lectura autorizada y filas. Establece máximo 50 MB y MIME limitado para cargas nuevas. No concede acceso anónimo.

- Nuevos estados son específicos de la película y los dos miembros, con bloqueo de membresías exactas y CAS de revisión. Los reintentos llevan el mismo UUID; reutilizarlo con datos distintos falla. Las acciones antiguas no se reejecutan ni sobrescriben estados nuevos. Los recibos son privados al servidor. La reproducción individual no genera comandos.
- La biblioteca conserva la semántica de espacio compartido actual: el propietario puede compartir sus entradas con su pareja vigente, mientras las salas nuevas se fijan a la pareja exacta. Cambiar de pareja no recupera la sala anterior. Bloqueo/ocultación por revocación se verifica periódicamente; no es instantáneo. Las URLs firmadas de Storage expiran en 10 minutos y no son revocables inmediatamente; el navegador puede haber recibido bytes con anterioridad.
- Comprobación de firma inicial de MP4/WebM/OGG no equivale a escaneo antimalware. El servicio no debe aceptar archivos ajenos a la pareja ni verificar URLs con peticiones secretas. Ni una carga fallida (incluso antes de insertar), ni una respuesta ambigua, ni eliminar una entrada provocan el borrado automático de bytes. El esquema histórico permite varias entradas con el mismo archivo y una referencia concurrente puede aparecer entre consultas. Se conserva el objeto privado (posible huérfano) para mantenimiento autorizado; limpiar únicamente después de comprobar referencias y coordinar cambios concurrentes. La eliminación de entrada/sala no es borrado físico del archivo, y así se informa en la interfaz. La app no ofrece todavía eliminación definitiva de los bytes; no se debe limpiar a ciegas.
- No se incluye catálogo abierto remoto histórico: no demostrar una licencia completa del video y su música impide automatizar su recuperación. Se conserva la posibilidad de añadir una fuente propia o expresamente autorizada.

Si falla QA de producción, revertir el frontend al candidato anterior, conservar tablas/recibos/migración y verificar metadatos; nunca hacer rollback destructivo automático de archivos, películas o salas. El frontend previo no usa las tablas de cine.

## Pruebas reproducibles

`node --test qa/cinema/non-destructive.cjs` (guardia de regresión contra borrado automático de objetos), `bun test src/lib/cinema.test.ts`, `bun run test`, `node_modules/.bin/tsc --noEmit`.

`bash qa/cinema/run.sh`: levanta un PostgreSQL en directorio temporal con socket privado, aplica fixture base y la migración original 0011, luego la nueva migración. Prueba aislamiento y mutaciones, token idempotente, control CAS, fuente/archivo inválidos, propietario/pareja/extraño, revocación/reemplazo de pareja, inicio simultáneo, comandos concurrentes y revocación en curso. No toca PostgreSQL real.

Con variables exclusivamente sintéticas, servidor Vite de loopback:
```sh
VITE_SUPABASE_URL=http://127.0.0.1:18765 VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_synthetic_only VITE_SUPABASE_PROJECT_ID=synthetic node_modules/.bin/vite dev --host 127.0.0.1 --port 18907 --strictPort
PLAYWRIGHT_MODULE=/ruta/autorizada/playwright node qa/cinema/browser.cjs
```
El navegador crea un clip original SILENCIOSO con Canvas/MediaRecorder, intercepta toda comunicación y sirve ese clip en lugar de un proveedor externo. Tres contextos independientes: propietario, pareja y extraño. Se prueba carga explícita, reproducción real con controles de ambos contextos, coordinación de idioma, solicitud de seek, revocación, ancho 280 DPR4 y texto al 200%. Los WebSockets Realtime en producción, latencia de dispositivos diferentes, carga real y expiración de URL, codec físico y fullscreen físico requieren QA adicional tras despliegue autorizado. No se usaron cuentas, medios ni filas reales.
