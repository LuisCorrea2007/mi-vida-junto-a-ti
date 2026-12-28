# Nuestro Espacio · Café

Reference: Coffee Shop Mobile App Design (Community), Figma node 421:1289, visual review 27 Dec 2026. Adapted for an intimate two-person app, no coffee-commerce copy/assets.
Palette: espresso #24211F, background #FAF8F5, white #FFFFFF, dark caramel #955834 (accessible controls), light caramel #B47A52 accent, ink #28231F. Figtree for UI/display; Fraunces only for intentional quotations. Spacing 4/8/12/16/24/36. Rounded 10–20 px, restrained shadows. Header dark, photo or graphic card faces, horizontal secondary categories, five bottom destinations. Cohesive shared UI tokens in src/styles.css; private photo cards continue to use signed URLs. All routes, auth, forms, reads/writes remain in existing modules. Navigation is a presentation layer only.

## Integral 60fps — evolución de Café

Inspiración: [Health selection interaction](https://60fps.design/shots/health-sleep-feeling-rested-option-selection-interaction), [60fps gallery and motion](https://60fps.design/). Referencias complementarias vistas en índice: Kuvera Dashboard Screen Transition y Threads Custom Reactions Preview Animation. Se adaptan sus principios de feedback inmediato, continuidad visual y reacción compacta, no sus pantallas, marcas ni videos.

Cada ruta del área autenticada tiene un arquetipo registrado en `src/lib/screen-design.ts` (40 rutas base, más lector de nota). Encabezados propios: comunicación directa, papel editorial para correspondencia y diario, medios en espresso, planificación cálida, juego de alto contraste, cuenta sobria. Galería y portada utilizan imágenes privadas ya autorizadas por el backend, nunca se exportan en las evidencias. Las pestañas, botones y formularios reutilizan primitivas Radix accesibles. Dialog de creación marcado como sheet solo en móvil; los overlays complejos mantienen su disposición. Foco visible y reduced-motion respetados. Duraciones de 140–220 ms para gestos rutinarios; efecto visual de métricas 350 ms. La etiqueta 60fps es una referencia de diseño; no garantiza FPS en todos los equipos.

La navegación es fija, cinco destinos y selector animado de transformación. El chat desplaza solo el hilo, no la página; el compositor y la navegación no compiten por el mismo espacio. El teclado y 320/390/768/1366 px se verifican en navegador. Los datos, permisos, sesiones, reglas y servicios se conservan; no hay migraciones.

## Aurora Glass — paleta final en evaluación

El usuario pidió abandonar Café. Se usó una armonía análoga de azul bruma y lavanda, equilibrada por rosa/durazno poco saturados. Fondo #F3F4FB, lavanda #E7E4F5, azul #E1EEF7, rosa #F7E3ED, durazno #FBE8DE; tinta #2E3047, texto secundario #545B73 y acento funcional #62518E. Los colores pastel se reservan para superficies y acentos; etiquetas/acciones usan tinta suficientemente oscura. Gradiente ambiental fijo y sin movimiento; vidrio con fondos alfa y borde luminoso. Desenfoque localizado con fallback opaco y reduced-transparency. Se conserva el sistema de interacción y todos los módulos de la versión integral, y la publicación exige autorización de Luis.

La preferencia de transparencia del sistema se detectó activa en Chrome del Mac. Ajustes > Apariencia ofrece Automático, Aurora Glass y Sólido. La elección afecta solo la presentación y se guarda en el navegador, nunca en la base de datos ni en la configuración del sistema operativo. Predeterminado Automático; el usuario puede elegir vidrio explícitamente. QA emula ambas preferencias únicamente en el navegador de prueba y verifica la persistencia.

## Aurora Flow — interacción y funcionalidad

Referencias examinadas: [60fps Amie Actions](https://60fps.design/shots/amie-actions), [60fps Family Fluid Tab Switch](https://60fps.design/shots/family-fluid-tab-switch-text-morph-interaction), [Adobe Spectrum Motion Fundamentals](https://spectrum.adobe.com/foundations/motion/motion-fundamentals), [Motion Behaviors](https://spectrum.adobe.com/foundations/motion/motion-behaviors). Feedback de 120ms, entradas de 220ms con ease-out, fotografía con entrada centrada discreta, sin desenfoque animado. No se copian activos; respeta reduced-motion. Estado de guardado real separado del aviso opcional, calendario con fechas locales y exportación válida, visor de recuerdos por ID estable, historial/chat paginado, progreso compartido real de tareas. No cambia esquema, autenticación ni permisos.

## Lumen · carta viva

Rediseño de interfaz de extremo a extremo: navegación de escritorio en rail accesible y dock de cinco áreas flotante en pantallas compactas, controles ne-field con foco contrastado, error/disabled inequívocos, input de 16px en móvil; sistema de superficies de vidrio lechoso con menta, azul, lavanda y rosa, tipografía Figtree/Fraunces. Transiciones de 120–245ms centradas en intención y teclado, sin interferir con reduced-motion. Referencias: Adobe Spectrum Text Field/Motion y 60fps Amie Search Sheet. El buscador ahora incluye las 40 rutas base y búsqueda de registros con cancelar consultas, error parcial y navegación interna. No cambiar permisos ni escribir datos reales desde QA.
