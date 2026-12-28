# Nuestro Espacio

Rincón privado para dos: notas, galería, calendario, deseos, diario, diversión y videos.

## Desarrollo

```bash
bun install
bun run dev
```

La app corre en `http://localhost:8080`.

## Estructura

- `src/routes/` — páginas (rutas de archivo de TanStack Start)
- `src/routes/_authenticated/` — páginas que requieren sesión
- `src/components/` — interfaz compartida (`ui/` es shadcn generado)
- `src/hooks/`, `src/lib/` — lógica reutilizable
- `src/integrations/` — clientes generados del backend (no editar)

## QA local y privacidad (candidato, 27 dic 2026)

- `bun run test`: todas las suites. `bunx tsc --noEmit`: tipos.
- `bun run build`: compilación Cloudflare para publicar.
- `bun run preview`: compila un target Node local y abre 127.0.0.1:8080 (PORT configurable); evita el HTTP 500 de Vite preview con salida Cloudflare.
- `sh qa/run_security.sh`: PostgreSQL temporal con socket privado; requiere herramientas PostgreSQL en PATH. No utiliza ninguna base remota.
- La migración `20261228023000_secure_couple_invites_and_questions.sql` cambia el contrato de invitación: se generan códigos de un solo uso y 24 horas. Los códigos antiguos dejan de ser válidos. Un espacio con más de dos integrantes queda sin acceso compartido hasta revisión; ninguna fila se borra.
- Aplicar primero en una copia/staging con respaldo y revisar membresías existentes, RLS y restauración. Publicar el frontend y la migración coordinadamente; la interfaz anterior usa INSERT directo, que queda denegado, y la nueva usa las RPC. No ejecutar esta migración en producción sin autorización.

## Dependencias
Bun es el gestor canónico (`packageManager` y `bun.lock` con `--frozen-lockfile`). Se retiró el lockfile npm obsoleto para evitar instalar una resolución distinta. Actualizaciones de seguridad verificadas con `bun audit`, pruebas, ambos builds y QA de navegador; no se ha reescrito el historial Git ni borrado contenido de usuario.
