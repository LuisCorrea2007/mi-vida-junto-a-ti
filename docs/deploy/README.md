# Recuperación controlada de despliegue
El 28 de diciembre de 2026, consulta de catálogo en Lovable confirmó 72 tablas públicas con RLS activado y ausencia de couple_worlds, couple_world_players, dedicated_books, dedicated_book_chapters. Bucket media privado. No se inspeccionaron filas personales. La ausencia explica modo local del mundo y falta de almacenamiento de libros. No se observó la vulnerabilidad de RLS chapters en vivo porque la tabla no existe; se reprodujo en fixture histórico.
`20261228_install_world_and_books.sql` crea exclusivamente esas cuatro tablas vacías con sus políticas y publicación Realtime, una transacción, ningún borrado ni cambio de filas existentes; aborta si hay tablas parciales, helpers incompatibles o ya existe instalación. SHA256 c69c4cd70198596c39bb50e3669cac9b22989e0bd18e581179d5b213a8284249. No ejecutar como migración secuencial detrás de las migraciones históricas CREATE; es reparación explícita de un entorno con las cuatro tablas faltantes. Ejecutar una sola vez con aprobación del propietario, después de comparar catálogo. Postcheck: catálogos y RLS/policies, no copiar datos reales.
QA PostgreSQL 18.6 aislado: 17 grupos pasaron (catálogo, libros 6, mundo 5, servidor/tamaño, 4 guardas/rollback). Reproducir con `sh qa/backend-world-books/run.sh` usando PostgreSQL local en PATH. Instancia temporal socket Unix, datos sintéticos exclusivamente. No conectar servicio real.

## Ejecución real autorizada
28-12-2026 (UTC) tras aprobación explícita del propietario: preflight comprobó 4 tablas ausentes, los 3 helpers y publicación explícita. Se ejecutó el SQL exacto de instalación atómica; resultado Lovable "Query succeeded". Postflight de solo lectura: 4 tablas RLS, 15 políticas, 3 entradas Realtime, 0 filas en las 4 tablas nuevas. Se verificó igualdad de recuentos pre/post de espacios, miembros, fotos, notas, mensajes privados y preguntas. No se inspeccionó contenido. No ejecutarlo de nuevo (aborta si existe cualquiera). La prueba funcional de sincronización en producción es separada de este catálogo; no se han creado recuerdos nuevos ni enviado avisos desde QA.

## Endurecimiento previo a publicar Lumen
- Catálogo real: 76 tablas públicas, 72 heredaron privilegios DDL excesivos; corregir sin modificar filas. Los cuatro scripts se ejecutan manualmente y separados, con transacciones y guardas. Los juegos multijugador antiguos de Drizzle 0015 están deprecados; se conserva el historial sin escritura cliente (no afecta mundo Phaser ni juegos locales).
- `20261228_owner_receipt_coupon.sql`: propiedad inmutable, recibo de cumplido y canje transaccional; `20261228_archive_legacy_games.sql`: archivo de juegos antiguos; `20261228_revoke_browser_ddl_privileges.sql`: retira TRUNCATE/TRIGGER de roles navegador manteniendo CRUD y service_role; `20261228_locked_book_dedication.sql`: requiere cliente actualizado (RPC `ne_read_book_dedication_v1` y polling visible; no suscripción de libro privado).
- Ejecutar pruebas sintéticas con `qa/backend-security-hardening/run.sh`, `run-book.sh`, `run-ddl.sh` en PostgreSQL local (PATH, instancia descartable). No se prueban ataques sobre cuenta real.

### Shared records integrity (2026-12-28)
Applied with the owner's explicit approval on Lovable production (2026-12-28 Ecuador).
`20261228_shared_integrity.sql`: three RLS tables, immutable ownership/IDs,
server-supplied task completion receipt, first partner answer and one author judgment.
No existing row mutations. Pre/post row counts and database-side fingerprints matched
for all affected tables; triggers enabled and owner/ID update privileges denied.
Local `qa/shared-integrity/run.sh green`: 34 checks (including repeat apply and
backup restore on synthetic database); previous security suite 10 groups green.
Production tasks/trivia/watchlist views loaded without errors. No write QA on real records.
