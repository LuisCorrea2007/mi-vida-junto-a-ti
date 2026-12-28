# Rituales · historial privado y marcas compartidas

Base de implementación: main 0e6a2980 (Compañía). La pantalla previa mostraba
solo las marcas del período actual, descargaba todas las completions y alternaba
INSERT/DELETE según el cache. El catálogo estructural autorizado posterior a
Cine registra una FK, UNIQUE(ritual_id,user_id,period), tres políticas de
completions y lectura permisiva por propietario del ritual (no por actor de
marca). Por ello se amplía la pantalla con un historial real y se cierra la
lectura de antiguos miembros en esta superficie. No se leyeron filas reales.

## Funciones

- Biblioteca paginada de 20 rituales, búsqueda literal de título y detalle,
  filtros propios/diarios/semanales sin cambiar los registros existentes.
- Panel de marcas actuales por página, claramente distingue ambos/solo tú.
- Cada ritual permite consultar sus **fechas registradas** de los últimos 30
  días (incluye hoy), hasta 60 filas como máximo (dos actores/30 fechas).
  Se abre un historial por vez. No se inventan rachas ni se rellenan fechas
  ausentes como incumplidas. Las marcas históricas no incluyen frecuencia
  histórica: cambiar frecuencia no convierte ni borra las fechas previas.
- Se conserva exactamente la semántica previa de calendario local: diario =
  fecha del dispositivo; semanal = lunes de la semana del dispositivo. Si dos
  dispositivos están en zonas distintas junto a medianoche, su período puede
  diferir. El RPC admite fechas locales compatibles con UTC±1 y lunes de esas
  semanas; no permite marcas antiguas arbitrarias. Esta ventana no es prueba
  de tiempo/ubicación de la persona; evita reescritura de histórico.
- La UI comprueba membresía antes de mostrar datos, revalida tras montaje,
  focus, reconexión, Realtime y cada 5s visible. Claves de consulta incluyen
  cuenta, espacio y pareja exacta; se descartan caches de vínculo anterior.
  Las lecturas limitan actor y dueño a la pareja vigente, aunque RLS es
  autoridad. Si falla revalidación se ocultan marcas/controles.
- Marcar o deshacer es intención explícita, nunca toggle en backend. El RPC
  vincula actor autenticado, pareja/couple esperados, dueño y frecuencia del
  ritual (con bloqueos) y período actual. INSERT ON CONFLICT DO NOTHING o
  DELETE por ritual/actor/período son idempotentes para el mismo estado deseado.
  Es posible que dos acciones opuestas desde dos dispositivos se ejecuten en
  orden distinto a la intención humana; el orden serializado del servidor
  prevalece. No hay reintentos automáticos: si respuesta es incierta, refetch
  antes de cualquier nueva acción.
- La creación/edición/eliminación conservan permisos de autor. El aviso de
  ritual nuevo a pareja vigente es genérico, usa RLS actual de notificaciones.
  La eliminación solicitada por el propietario conserva semántica histórica
  FK CASCADE y se confirma en UI. La migración no elimina ni edita filas.

## Migración bloqueada hasta QA

`supabase/migrations/20261228220000_ritual_history_scope.sql` verifica tablas
y tipos de identidad, PK/FK/unicidad/cadencia, policies antiguas exactas,
roles y helpers de membresía endurecidos; verifica duplicados (aborta sin
limpieza), ausencia de ACL de columna inesperadas y service_role. Añade
policy restrictiva de actor actual, revoca mutaciones directas navegador
solo para completions y concede RPC al rol authenticated. Service_role no
cambia; no se tocan filas, buckets, otros módulos ni policies PR24/PR26.
Requiere frontend nuevo; no desplegar uno sin el otro. No aplicar si el
catálogo/policies reales difieren, no replicar migraciones fuente-only ya
aplicadas. Después de QA, activation/deployment es decisión de raíz.

## QA

- Unitario TDD rojo-verde: `bun test src/lib/ritual-history.test.ts src/lib/ritual-period.test.ts`.
  Cubre scope exacto y malformado, fechas 30 días/DST/año/bisiesto, exclusión de
  otros actores/rituales, duplicados y fechas inválidas, diario/semanal, payload
  actor-only/pareja/cadencia y filtro literal PostgREST.
- `bash qa/ritual-history/run.sh` **pendiente de slot PG**: instancia local
  aislada, aplica baseline sintético + DDL histórico, demuestra RED de marca
  de antiguo actor visible, prueba fingerprint intacto durante migración,
  acceso/actor/periodo/duplicidad/solo/pareja/revocación, service role y carreras
  de dos sesiones (misma intención, revocación pendiente). No se conecta a prod.
- `qa/ritual-history/browser.cjs` **pendiente de slot Chromium**: app local
  configurada con backend sintético y mocks, dos contextos, extraño, histórico
  con fila vieja inyectada, RPC actor-only sin writes directas, marca/desmarca,
  revocación, 280 CSS px DPR4 y texto200%. El mock no prueba WS real ni bases
  de datos; PG y QA integrado son gates separados.
- Typecheck completo, suite general y QA integrado/postflight antes de
  producción; no afirmar aprobación hasta ejecutar. Test de dispositivos
  físicos y latencia real no cubiertos por mocks.

Ejecutar navegador sólo con servidor loopback de candidato y credenciales
sintéticas, no sesión personal:

```sh
QA_APP_URL=http://127.0.0.1:18937 PLAYWRIGHT_MODULE=/ruta/autorizada/playwright node qa/ritual-history/browser.cjs
```
