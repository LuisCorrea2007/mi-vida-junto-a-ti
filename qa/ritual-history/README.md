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

### Revalidación de ausencia de vínculo (revisión P2)

La comprobación inicial sin una fila de membresía no basta para proteger
una espera por el ritual. Tras obtener el bloqueo exclusivo del ritual,
el RPC vuelve a comprobar que no exista ninguna membresía usando una
instantánea READ COMMITTED fresca. Ese segundo SELECT es el punto de
linealización del único caso sin fila que bloquear: solo se modifica el
propio registro; una vinculación concurrente que confirme posteriormente
se ordena después de ese punto. No se modifica el flujo de invitaciones
ni se afirma una exclusión mutua global de altas de pareja. El RPC rechaza
aislamiento no READ COMMITTED, sin depender de instantáneas antiguas.

Prueba de regresión determinista: A retiene la fila del ritual, B aparece
bloqueado realmente por el PID de A en `pg_blocking_pids`, C ejecuta
`create_couple_space()` y confirma la membresía, luego A recibe COMMIT.
B debe rechazar la intención antigua, sin crear una marca. Con
`RITUAL_RED_BASELINE=1 bash qa/ritual-history/run.sh` se reproduce la
versión anterior exacta 582674e2 y la prueba debe fallar en esa carrera;
sin la variable debe pasar. Ambos comandos son exclusivamente de laboratorio.

El preflight exige UNIQUE inmediato y validado de user_id, trigger de
capacidad BEFORE INSERT activo y cuerpo fuente esperado, RLS de parejas
y membresía, permisos efectivos sin inserciones directas ni bypass.
Comprueba también el grant legado UPDATE de miembros indirectamente por
la ausencia de política UPDATE/ALL (no lo revoca ni altera); el catálogo
estructural post-Cine ya evidencia UNIQUE, trigger, RLS y ACL explícita,
no demuestra cuerpos ni permisos efectivos bajo herencia. La migración
vuelve a comprobar en el servidor y aborta si hay divergencia. Casos
negativos sintéticos deshabilitan el trigger, retiran UNIQUE, y otorgan
INSERT en columna por separado, verificando rechazo y preservación de
todas las marcas. El resumen de UI no muestra conteos cacheados sin
lectura exitosa posterior al montaje o cuando la consulta está pausada.

### Preflight / postflight SQL editor (solo lectura)

`python3 qa/ritual-history/preflight_sql.py --check` verifica que los
dos SELECT generados correspondan byte a byte al guard de la migración.

- `preflight-readonly.sql`: 12 booleans (11 grupos de condiciones
  exactas del guard + RPC/política nueva ausentes), 2 filas de conteo y
  huella de tabla. Los cuerpos de tres funciones se comparan internamente;
  no se muestran cuerpos, valores, hashes individuales ni datos personales.
- `postflight-readonly.sql`: 5 booleans (RLS, política nueva, digest de
  cuerpo RPC esperado, permisos efectivos navegador/servicio) y mismas
  dos huellas. No ejecutar ningún RPC de escritura para comprobar.
- Ejecutar cada SELECT en el editor de SQL autorizado usando el rol
  previsto para migrar; si una condición es false, falta salida o hay
  error, detener. Comparar huellas pre/post; un cambio concurrente real
  podría alterarlas, no equivale automáticamente a pérdida de datos.
  La migración vuelve a ejecutar los guards bajo lock y transacción.
- Los SELECT solo retornan estructura booleana y conteo/huella agregada
  de `couple_rituals` y `ritual_completions`; ninguna consulta a filas
  de auth/storage/couples/members, ni ni siquiera hash individual.
- `run.sh` comprueba salida exacta y huellas en fixture sintético.
  No usar producción para depurar.
