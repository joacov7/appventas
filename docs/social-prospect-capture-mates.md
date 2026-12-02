# Captación inteligente de prospectos materos

## Objetivo

Detectar conversaciones públicas relevantes en Facebook e Instagram relacionadas con mates, bombillas, materas, termos, tablas y cuchillería; clasificarlas con IA y convertirlas en oportunidades trazables dentro de AppVentas.

AppVentas sigue siendo infraestructura comercial propia. Este módulo no se ofrece como SaaS ni crea un CRM paralelo.

## Flujo

1. **Fuentes:** el operador registra páginas competidoras, publicaciones públicas y hashtags/consultas permitidas. Cada fuente tiene plataforma, URL, tipo y estado.
2. **Captura:** adaptadores Apify ejecutan actores configurados por entorno. Primera integración propuesta:
   - Instagram: `apify/instagram-scraper` para URLs de posts/reels públicos y comentarios disponibles.
   - Facebook: `apify/facebook-comments-scraper` para URLs de publicaciones públicas.
   - Los IDs de Actor son configuración, no valores hardcodeados. No se automatiza login, acceso a grupos privados ni evasión de controles.
3. **Normalización:** mapear cada comentario a plataforma, ID externo, autor público disponible, permalink, texto y fecha. Deduplicar por plataforma + ID de comentario.
4. **Clasificación IA:** determinar intención, segmento, productos mencionados, resumen, razones y respuesta sugerida. Si no hay evidencia suficiente, usar UNKNOWN; nunca inventar teléfono, ubicación, presupuesto o intención.
5. **Scoring:** priorizar intención explícita y encaje comercial, no popularidad ni atributos personales.
6. **Revisión:** bandeja de prospectos con comentario original, enlace a la conversación, clasificación, puntaje y borrador de respuesta.
7. **Contacto:** el operador publica/responde desde la plataforma o usa canales oficiales cuando existe permiso. No enviar DMs fríos, automatizar comentarios, etiquetar usuarios ni hacer campañas masivas a partir de datos raspados.
8. **Resultado:** registrar respuesta, conversación, venta o descarte para medir conversión.

## Taxonomía inicial

### Intención
- BUYING_NOW: pide comprar, disponibilidad o dónde adquirir.
- ASKING_PRICE: consulta precio o presupuesto.
- ASKING_RECOMMENDATION: pide recomendación de mate, bombilla o accesorio.
- LOOKING_FOR_RESELLER: busca punto de venta o revendedor.
- WHOLESALE_INTEREST: consulta por cantidad, reventa o precio mayorista.
- COMPLAINT: expresa insatisfacción con un proveedor/producto; requiere tacto, sin aprovecharse de datos sensibles.
- GENERAL_INTEREST / IRRELEVANT / UNKNOWN.

### Segmento
Comprador minorista, revendedor, comercio, mayorista, fabricante o desconocido.

## Puntaje explicable (0–100)

- +35 compra explícita / disponibilidad.
- +25 consulta de precio.
- +20 intención mayorista o de reventa.
- +15 pide recomendación o dónde comprar.
- +10 menciona una categoría que comercializamos.
- -30 comentario irrelevante, sorteo, spam o conversación ajena a compra.
- -20 comentario antiguo (más de 90 días).
- -15 autor/mensaje ya gestionado o duplicado.

Limitar a 0–100. La IA debe guardar scoreReasons para que el equipo entienda cada prioridad. No inferir edad, salud, religión, ideología ni otros atributos sensibles.

## Reglas de contacto y privacidad

- Usar solo contenido público y fuentes cuyo acceso/captura esté permitido por las condiciones vigentes de la plataforma y del proveedor.
- La captura no equivale a permiso para enviar mensajes privados.
- Por defecto, `contactPermission=NOT_GRANTED`. Un comentario público puede habilitar una respuesta contextual pública (`PUBLIC_REPLY_ONLY`), no un DM promocional.
- Los mensajes privados se gestionan mediante APIs oficiales y solo cuando existe opt-in o una conversación iniciada por la persona, respetando las ventanas y políticas de Meta.
- Respetar solicitudes de no contacto y mantener lista de supresión.
- Minimizar datos: no recolectar ni almacenar teléfonos, emails o datos de perfil que no sean necesarios; establecer retención y borrado.
- La IA prepara borradores; una persona revisa y publica.

## Componentes técnicos

- Prisma/PostgreSQL: SocialCaptureSource, SocialCaptureRun, SocialProspect y SocialProspectEvent.
- Captura: servicio server-side Apify con token en secreto de entorno; ejecución asíncrona y límites de gasto.
- Ingesta: webhook autenticado o polling de estado + lectura de dataset.
- IA: usar el proveedor ya configurado en AppVentas; salida estructurada validada con Zod.
- UI: panel Captación social con filtros por plataforma, intención, segmento, puntaje y estado.
- Métricas: comentarios procesados, prospectos calificados, respuestas, conversaciones iniciadas, ventas atribuidas y costo por prospecto.

## Variables de entorno propuestas

- `APIFY_API_TOKEN`
- `APIFY_INSTAGRAM_ACTOR_ID` (default documentado: `apify/instagram-scraper`)
- `APIFY_FACEBOOK_COMMENTS_ACTOR_ID` (default documentado: `apify/facebook-comments-scraper`)
- `SOCIAL_CAPTURE_MAX_ITEMS_PER_RUN`
- `SOCIAL_CAPTURE_MAX_COST_USD`

Nunca exponer el token al navegador ni incluirlo en logs.

## Entrega por etapas

### Etapa 1 — Modelo y diseño (esta rama)
Persistencia, taxonomía, scoring, reglas de privacidad y especificación de integración.

### Etapa 2 — Ingesta normalizada (primer bloque)
- Se provisionan en PostgreSQL las tablas y enums sociales del modelo Prisma desde `ensureSchema("captacion")`.
- Endpoint administrativo `POST /api/captacion/social/ingest` para recibir lotes normalizados de hasta 100 comentarios de Facebook o Instagram.
- Normaliza campos comunes de datasets, descarta filas sin ID de comentario, permalink o texto y deduplica por plataforma + ID externo.
- Aplica una clasificación inicial determinista por palabras clave y puntaje explicable; no se presenta como clasificación IA.
- La ingesta nunca otorga permiso de contacto: todos los registros nuevos quedan en `NOT_GRANTED`.
- Las actualizaciones no revierten estados de supresión, descarte ni resultados cerrados (`DO_NOT_CONTACT`, `DISMISSED`, `WON`, `LOST`).

Pendiente dentro de esta etapa: cliente Apify server-side, alta/gestión de fuentes, ejecución asíncrona, límites de gasto, lectura de datasets y reintentos. El endpoint actual es la puerta de entrada para datos normalizados, no ejecuta actores Apify por sí solo.


### Etapa 3 — IA y bandeja
Clasificador estructurado, scoring determinista, borradores de respuesta y panel operativo.

### Etapa 4 — Medición
Embudo, atribución de ventas y control de costos.

## Criterios de aceptación

- Un mismo comentario nunca crea dos prospectos.
- Cada prospecto conserva permalink y fuente de origen.
- La clasificación desconocida no se fuerza a una categoría.
- Ningún DM ni comentario se publica automáticamente.
- El sistema respeta DO_NOT_CONTACT y la lista de supresión.
- Los límites de ejecución y costo se aplican antes de llamar a Apify.
