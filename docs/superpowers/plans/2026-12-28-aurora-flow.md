# Aurora Flow — plan de implementación

Objetivo: evolucionar Aurora Glass con interacciones útiles, respuesta veraz y movimiento accesible. Referencias: 60fps.design (Amie Actions, Family Fluid Tab Switch, Calendar), Adobe Spectrum Motion Fundamentals y Motion Behaviors. Sin nuevos servicios, cambios de datos, permisos o esquema. No publicar hasta autorización específica.

- Chat: últimos 100 mensajes primero, cargar historial, preservar borrador si el envío falla, no confundir aviso fallido con guardado fallido, fecha agrupada, indicador de nuevos mensajes y volver al final. Validar orden y estado.
- Galería: seleccionar por ID estable, visor accesible con teclado y foco, navegación consistente, reacción/estrella con error visible, controles de edición según permisos existentes, progreso de carga. Validar continuidad tras actualización y orden.
- Calendario: fechas locales sin UTC accidental, exportación válida de día completo o cita de una hora, escapes iCalendar, respuesta confirmada por servidor y propuesta desde el día seleccionado. Validar fin de mes, segundos y contenido multilínea.
- Lista: progreso basado en datos reales, filtros vacíos diferenciados, acciones protegidas en vuelo y confirmación de guardado/aviso, estado de carga/error.
- Movimiento: feedback 100–160ms, paneles 220ms, transición de mes y visor 220ms; sin parallax ni blur animado; respetar reducción de movimiento.
- QA: prueba roja de funciones nuevas, verde; navegador aislado con Supabase simulado, pruebas corpus y matriz 41 rutas; build/typecheck; revisión manual de diffs y capturas. Mantener producción intacta.

Hallazgo QA: si se recargaba inmediatamente después de confirmar o revertir un pendiente, una instantánea de caché todavía no actualizada podía mostrar el estado anterior. Se ordena la revalidación después de restaurar caché por identidad y se fuerza la reconsulta al montar chat, galería, calendario y tareas; se mantienen las fronteras de caché por cuenta y el estado offline. La prueba de edición después de revertir y recargar reproduce el defecto.
