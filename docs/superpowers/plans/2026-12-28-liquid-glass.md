# Luz de Cristal · implementación Aurora

**Goal:** Nueva capa de navegación y controles tipo Liquid Glass, más un taller personal de apariencia. Refinamiento visual del producto existente, no cambio de rutas, identidad, datos ni permisos.

## Research lock
Refero style searches (tres ángulos) no disponibles por NO_SUBSCRIPTION. No contratar. Investigación sustitutiva primaria:
- [Apple HIG Materials](https://developer.apple.com/design/human-interface-guidelines/materials) y [Apple Liquid Glass](https://developer.apple.com/documentation/technologyoverviews/liquid-glass): dirección principal, capa funcional flotante sobre contenido; reflejo fino, translucidez legible, material sólido si accesibilidad lo exige. No clonar activos o tecnología nativa.
- [Apple HIG Color](https://developer.apple.com/design/human-interface-guidelines/color/): acento reservado a acción/selección, contraste descansado; controles sobre fotografía nunca dependen del píxel de fondo.
- [Material 3 Color](https://m3.material.io/styles/color/system/overview): roles emparejados accesibles, semilla personal no aplicada literalmente a texto. Solo este principio, no geometría Material.
- [Adobe Spectrum design tokens](https://spectrum.adobe.com/page/design-tokens) y [Spectrum colors](https://spectrum.adobe.com/foundations/color): alias semánticos centralizados y estados significativos independientes del tema. No usar su paleta/identidad.
- Existing DESIGN.md, Prisma CSS, Ajustes, home-layout, AuthGate (owner verificado). Conservar Figtree, Fraunces selectivo, Lazo, navegación y arquetipos.

Distintivo: una ventana de previsualización de luz con reflejo en el borde, tres muestras de material sobre el mismo acento; la UI real cambia en directo. El cristal auténtico de iOS está disponible en SDK de Apple; CSS aproxima su lenguaje (reflejo, volumen y separación), no imita refracción nativa ni promete 60 FPS.

## Decisions
- Perfil verificado + dispositivo: v2 JSON limitado a enumeraciones y color #RRGGBB válido. No red ni datos de pareja. v1 conservado como preferencia inocua del dispositivo y fallback de migración, no se escribe global tras guardar.
- Contexto en AuthGate, que ya valida propietario, sin tocar callback de sesión de __root.tsx. En cambio de cuenta/desmontaje, restaurar base sin variables de cuenta anterior. Portal CSS en html para overlays. No nombre, foto o contenido en ajustes.
- Ajustes con presets Aurora, Cielo, Brisa, Pétalo + semilla propia, bordes serenos/suaves/curvos, densidad cómoda/compacta/amplia y material automático/cristal/sólido con intensidad clara/equilibrada/helada. Light only (actual color-scheme: light); no falso modo oscuro. Guardar, descartar, reset en borrador; aviso exacto de error de persistencia y cambio solo en la sesión.
- Color derivado hacia fondo claro, tinta oscura; primario ajustado hasta contraste >=4.5 contra blanco y superficies derivadas. Estado crítico destructivo independiente. Capa funcional con filtro localizado (header, nav) y fallback opaco, tarjetas de contenido sin blur añadido; film luminoso y geometría CSS. No animar blur ni color.
- Respeto incondicional de reduced-transparency, reduce motion y forced colors; opción sólido disponible incluso si plataforma no ofrece preferencia del sistema.
- Verificación: unidad RED/GREEN validación, persistencia, cuenta A/B, contraste semillas, escape CSS, cleanup. Typecheck después de slot. QA navegador 280 CSS/390/768/1366, DPR4, 200% texto, teclado/touch horizontal, cancelar/reload, cuentas sintéticas, almacenamiento bloqueado. Medir/comparar fotografía/lectura, menú y panel. No prueba con cuenta real ni publicar.
