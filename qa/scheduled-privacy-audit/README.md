# Auditoría y contrato propuesto: notas programadas y cápsulas

**Solo auditoría.** Fuente fijada a d020d5c86794bc0d907d176d460253fe5592d50c. Catálogo estructural autorizado posterior a Cine, sin inspeccionar registros ni objetos reales. No se modifica producto, integración o producción. Verificar metadatos actuales antes de desplegar cualquier cambio.

## Intención y alcance observado

- **Notas:** `Programar (opcional)`, input de tipo date; `scheduled_date` SQL DATE nullable, sin zona horaria o instante. No promete ocultar ni entregar automáticamente. La fecha se guarda; listado y detalle muestran contenido inmediatamente a pareja vigente. Timeline/aniversario excluyen fechas futuras del relato después de descargar títulos.
- **Cápsulas:** «Escribe algo hoy y déjalo sellado hasta la fecha que elijas. Nadie puede leerlo antes.» Input datetime-local, convertido por JS a ISO; `open_at` SQL timestamptz, `opened_at` nullable. RLS impide lectura a pareja antes de la fecha, pero permite al autor leer el cuerpo sellado, que la app descarga. Después de fecha la pareja puede leerlo aunque no pulse «Abrir ahora». El botón marca opened_at desde reloj cliente, actualmente ceremonial.

| Superficie | Evidencia y brecha |
|---|---|
| Listado /notas | notas.index: selecciona título, cuerpo, fecha, autor, categoría; alcance pareja vigente sin gate temporal. |
| Detalle /notas/ID | notas.$id: select('*'), renderiza título/cuerpo, consulta hijos en paralelo sin comprobar primero acceso padre; no gate de fecha. |
| Búsqueda/favoritas | global-search: consulta títulos sin fecha, aun estando verificada membresía. |
| Panel / estadísticas | panel: últimas notas sin fecha; recuentos dinámicos de notas y cápsulas; estadísticas no distinguen vencimiento. |
| Recuerdos / PDF | memory-timeline: selecciona títulos/fecha, filtra cliente mediante memoryHistory. Revalida RLS antes de PDF, pero RLS no protege notas futuras. |
| Aniversario/mes | components/recuerdos: recibe títulos; descarta futuras localmente. Contador mensual sin filtro. |
| Libro anual / print PDF | libro: pagina títulos/cuerpos por fecha de creación, no fecha programada; window.print e historias pueden incluir futuras. |
| Copia privada | private-backup: valida propietario de cada nota; conserva propias programadas. No incluye cápsulas. |
| Avisos | Creación nota: aviso genérico inmediato a pareja confirmada, independientemente de fecha; no título/cuerpo/ID. Respuestas: aviso contiene título, debe protegerse. Cápsula: aviso genérico con fecha, antes de abrir. No worker de entrega programada. |
| Cápsulas | capsulas: carga título/cuerpo de todas las filas permitidas; busca cuerpo sellado si autor. Global search consulta título y open_at; NextCapsule consulta título/open_at aunque muestra mensaje genérico. |
| Realtime | Catálogo publica columnas completas de notas, hijos y cápsulas, sin filtro de publicación; cliente invalida consultas. No asumir seguridad del payload sin prueba raw autenticada. |
| Adjuntos | notas.$id sube a media, ruta owner/uuid.ext; hijo almacena file_path o URL. useSignedUrl emite 1h y caché 50min. Catálogo público no acredita políticas storage.objects; cápsulas contienen file_path/file_type históricos. |

## Metadatos de autorización observados

RLS habilitada; anon grants efectivos CRUD, sin política autenticada aplicable. `notes_select = same_space(user_id)`; owner INSERT/UPDATE/DELETE. Hijos replies/reactions/attachments: SELECT same_space(child.user_id), INSERT/DELETE owner child, sin padre visible; FK note_id a notes. UUID conocido podría permitir insertar en padre no autorizado (probar en fixture). No trasladar contribuciones de ex pareja a nueva pareja por inferencia.

Cápsulas SELECT: owner OR (same_space(owner) AND open_at<=now()). INSERT/DELETE owner. UPDATE: owner OR same_space(owner) en USING y CHECK, todos los campos UPDATE, sin límite temporal/mutabilidad. Trigger updated_at únicamente. UI comprueba reloj cliente, usa id + opened_at IS NULL y retorna id; no equivale a capacidad backend. Probar UPDATE de pareja vencida y futura (sin presumir semántica de RLS UPDATE sin SELECT) en PG aislado.

Cachés: detalle/hijos, libro/aniversario/cápsulas/stats no incluyen pareja vigente; invalidación de miembros cubre notas/nota/buscar/timeline pero no todos hijos, libro, recuerdos, cápsulas o URLs. Datos anteriores pueden quedar hasta refresh/error. La protección de archivos ya firmados no es instantánea. Datos ya vistos/imprimidos no se pueden deshacer.

## Contrato de producto propuesto

### Notas nuevas: publicación opcional explícita

Mantener compartir inmediatamente sin fecha. Ofrecer modo opt-in «Publicar en una fecha»: autor conserva título/cuerpo propios, puede revisar, editar con CAS, cancelar o publicar ahora con acción explícita. Pareja no recibe título/cuerpo/ID/hijos/cuenta/búsqueda/export/previews/avisos antes de vencimiento. Fijar destinatario de nuevas programadas al confirmar, exigir vínculo vigente al liberar; tras desvinculación/re-pareja devolver revisión al autor, nunca enviar a ex o nueva pareja por inferencia. Modelo histórico same_space comparte datos del dueño con pareja vigente, no contiene destinatario permanente.

**Legacy:** conservar filas, fechas y contenido; no reinterpretar automáticamente. Para notas históricas con fecha futura dos alternativas: (A) mantener fecha organizativa y relabel «Fecha prevista (no oculta ni envía)», pedir opt-in de publicación; (B) suspender visibilidad futura heredada a pareja hasta revisión del autor, documentando cambio de acceso que puede ocultar algo ya conocido. No inventar zona/destinatario ni convertir silenciosamente. Históricas vencidas/sin fecha conservan acceso existente.

**Tiempo:** nuevas fecha civil + zona IANA explícita (preview), validada en servidor; derivar release_at timestamptz de inicio del día en esa zona, persistir fecha/zona/instante. Reloj servidor authoritative. Probar DST, fecha inválida, día internacional, 29 febrero, igualdad exacta y cambio de zona/dispositivo. Legacy sin zona no se convierte a UTC/Guayaquil por suposición. «Se verá al actualizar/abrir la app»; no prometer entrega/aviso automático con app cerrada.

### Cápsulas: sello real o copy honesta

Conservar instantes open_at y abiertos históricos (no re-cerrar ni migrar datos destructivamente). Recomendación acorde a texto: cuerpo/archivo no enviados a credenciales de ambos antes del vencimiento; autor puede gestionar metadata propia, cancelar; pareja solo placeholder/aviso genérico si mantiene esa opción, sin título sensible. El autor recuerda lo escrito: no afirmar cero conocimiento/cifrado. Después de due, clic ceremonial marca apertura una vez servidor; si se pretende exigir clic para leer incluso después de fecha, definirlo explícitamente. Alternativa de menor cambio: proteger solo de pareja y cambiar copy «Tu pareja no podrá leerlo antes»; no llamar sello de ambos. Fecha ya es timestamptz, no reinterpretar antiguas por cambio de zona; mostrar zona al crear.

## Orden de implementación (no implementado)

1. **Cápsulas recorte compatible mínimo, independiente semántica de lectura**. Capacidad apertura exclusivamente dueño o pareja vigente, due según reloj DB, opened_at null→timestamp servidor. No UPDATE de owner/title/content/file_path/open_at/created_at; política de apertura temporal, grants mínimos y trigger guard inmutable, considerar updated_at existente. Para despliegue compatible con cliente legado: temporalmente UPDATE(opened_at) + trigger que fija tiempo servidor y RLS; después RPC estrecha idempotente open_capsule_v1(id), bloqueo de fila, membresía vigente, safe search_path y no EXECUTE público/anon. No revocar operación vieja antes de compatibilidad comprobada. INSERT web exige dueño, futuro servidor y opened_at null. DELETE dueño + confirmación; service_role/importación auditada; **no modificar filas históricas**. Backend test owner/pair/revoked/outsider/anon, fecha adelantada cliente, transición una vez, concurrencia y fallo limpio; no prometer revocación retroactiva/in-flight sin estrategia serializada.
2. Notas publicación: estado explícito, fecha/zona/instante, vínculo/destinatario para nuevas. SELECT autor OR pareja vigente autorizada + release due. No acceso fila futura desde REST, no solo esconder CSS. CAS owner y publish/cancel explícitos, no cambiar de compartida a secreto si pudo leerse. Legado según decisión anterior, cero borrado/movimiento.
3. Hijos permisos ligados a padre actualmente visible/colaborable + same_space(child.user_id) para preservar privacidad del autor histórico. No INSERT por UUID desconocido/ajeno. DELETE propias contribuciones mediante capacidad estrecha incluso tras revocación si procede, sin revelar padre; no cascada nueva. Adjuntos programados solo si storage RLS/dedicated private bucket parent-bound + firma corta/proxy probado. Evitar orphans, no mover ni rotar archivos existentes sin plan. Firmados antiguos pueden continuar hasta vencimiento.
4. Sello de ambos: separar payload privado fuera de Realtime o RPC/vista redacted + revocar SELECT efectivo columnas cuerpo/archivo (grant de tabla supera columna). No dejar API antigua select('*') accesible; rollout aditivo y compatibilidad explícita. Verificar hashes/recuento de copia sintética, no borrar originales. Título propio permitido en metadata, pareja no recibe título/cuerpo pre-release; test REST y Realtime raw.
5. Uniformidad de todos los caminos listados. Memoria/álbum compartido excluye futuras incluso propias; backup privado autor conserva sus notas. Claves privadas cuenta/pareja, revalidación al montar, abortar y purgar scope antiguo en detalle/hijos/libro/aniversario/cápsulas/URLs, fail-closed en error, revalidar antes de exportar. Realtime columnas mínimas, test payload autenticado. No persistir contenido privado sin autorización.
6. Avisos: nueva programada no avisa antes de publicar; sin worker ahora. Reloj servidor al reconsultar mount/online/visibility; refetch local para app abierta, nada de garantía si cerrada. Si job futuro se solicita, autorización explícita y receptor estable + membresía al ejecutar, idempotencia/dedup, contenido genérico, nunca auto-enviar a ex ni terceros.

## QA de aceptación

Matriz owner, pareja actual, ex pareja revocada, nueva pareja, outsider, anon, service_role. Notas legacy nula/futura/vencida y nuevo opt-in; REST direct/join/child/search/export/count/storage/realtime, fecha exacta y zona. Cápsula permiso apertura, cliente reloj adelantado, double click/concurrent CAS, inmutabilidad, owner-only cancel, revocación y nulos históricos; verificar hash antes/después. UX 280px DPR4 text200 y reintento. Sin datos reales, sin enviar avisos.

`node qa/scheduled-privacy-audit/source-audit.cjs` reproduce 12 observaciones fuente RED, no prueba producción ni decide semántica legacy. `run-pg-red.sh` será fixture PG15 aislado con socket privado y rollback; ejecutar solo con slot autorizado. No es una migración.

## 7. Minimum guarded candidate (laboratorio, no live apply)

Two independent source migrations, not strict seal/publication:
- 20261228205000_scope_capsule_opening.sql: patch authenticating current owner/pair due unopened transition, grants UPDATE(opened_at) only; SQL trigger pins server timestamp, immutable browser fields, insert future and unopened; preserves SELECT, DELETE, service-role/table-owner path and all old rows. Existing direct PATCH with id/opened_at IS NULL/RETURNING id still valid and server enforces CAS. An unqualified UPDATE(opened_at) can mark multiple *due* authorized rows (same current access); strict single-row capability would need later RPC. Direct pre-date reads by author unchanged; UI must not claim strict seal solved. Statement snapshot still allows already-authorized in-flight action, not retroactive erasure.
- 20261228210000_scope_note_child_parent.sql: each child INSERT requires current parent visible under existing notes RLS; SELECT self-owned child OR same_space(child author) AND parent visible. This intentionally preserves self-read/delete after unlink, yet cannot share it to a new partner without parent authorization. Existing note date visibility unchanged; future scheduling policy will propagate through parent RLS. No storage/realtime guarantee beyond the relational gate, no data movement or row edits.

Both pin current helper definitions, expected policy shapes/roles/schema, refuse unexpected extra policies and test repeat-safe application. The green runner tests guard refusal, original row fingerprint, owner/pair due/future, direct browser update compatibility, server timestamps, invalid inserts, immutable fields, repeat/concurrent CAS, outsider and revoked actors, new pair child isolation, self-delete, legacy current note date semantics. Hypothetical parent gate is temporarily tested only inside rollback to prove inheritance, not implemented in production. New migrations must be separately reviewed/PG-tested and metadata-preflighted before any publication.

Review revision: the final immutable-field trigger is named `zz_ne_capsule_open_guard_v1`, ordered after the existing `time_capsules_updated` trigger. It tolerates only its generated updated_at mutation, verifies final immutable fields, and forces opened_at from server. Guard pins exact trigger count/identities and its own function-body hash; no assertion that the catalog exposed the generic timestamp function body. Trusted service_role BYPASSRLS is explicitly modeled with a rollback probe. The concurrency harness waits until A reaches PostgreSQL PgSleep *after* UPDATE, then observes B's real lock-blocking PID pointing to A before requiring exactly one transition. No blind startup sleep or false overlap claim.
