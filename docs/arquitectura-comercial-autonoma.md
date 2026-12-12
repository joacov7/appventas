# Arquitectura comercial autónoma — diagnóstico inicial

Fecha: 2026-12-02  
Alcance: revisión estática del código en la rama `feat/mate-prospect-capture` (PR #27). No se consultó la base de datos de producción ni se ejecutaron migraciones.

## Objetivo

Construir AppVentas como una operación comercial progresivamente autónoma: detectar oportunidades, calificarlas, conversar, convertir, cobrar, entregar, fidelizar y aprender de resultados, con límites de autorización y supervisión humana.

La condición previa es que los módulos compartan una identidad comercial coherente. No alcanza con sumar agentes que lean bases de datos separadas.

## Diagnóstico confirmado en código

Hoy conviven varias representaciones de una persona o comercio:

| Área | Tabla / modelo | Identificador actual | Uso observado |
|---|---|---|---|
| Captación B2B/OSM/manual | `prospectos` | `id` serial; `osm_id` único | Cartera, enriquecimiento, estado y seguimientos |
| Captación social | `social_prospects` | `id`; único `platform + externalCommentId` | Comentarios públicos, intención, score y permiso de contacto |
| Meta Ads | `meta_leads` | `id` serial | Leads por campaña |
| WhatsApp | `whatsapp_contactos` | `wa_id` | Segmento, nombre, etapa y estado operativo del bot |
| Portal mayorista | `clientes_mayoristas` | `id`; email único | Login, aprobación y cuenta mayorista |
| Tienda / autenticación | Prisma `User` → `users` | `id`; email único | Cuenta web y relación con órdenes |
| Comercio web | `orders` | `id`; `userId` opcional / `guestEmail` | Pedidos web |
| Ventas fuera de la web | `ventas` | `id` serial | Ventas manuales/WhatsApp/mostrador; guarda nombre, email y teléfono como texto |
| Presupuestos | `presupuestos` | `id` serial | Cotizaciones; no se observa una FK a un cliente canónico |
| Marketing | newsletter, referidos, carritos y reposición | principalmente email | Suscripciones y automatizaciones asociadas a email |

### Flujos y límites actuales

1. El endpoint de captación social guarda comentarios en `social_prospects`; no hay una relación estructural con `prospectos`, `meta_leads`, `whatsapp_contactos` o `clientes_mayoristas`.
2. La landing mayorista crea una solicitud y también una fila en `prospectos`. La cuenta de portal mayorista se crea por otro flujo y tiene su propia tabla.
3. El pipeline de `/api/ventas/pipeline` no es un pipeline global: obtiene conversaciones desde `whatsapp_mensajes` y etapa desde `whatsapp_contactos`.
4. El webhook WhatsApp procesa mensajes por `wa_id`; el historial también se agrupa por ese valor. En el código revisado no aparece una asociación con un cliente global.
5. Las órdenes web se vinculan opcionalmente a `users`; los invitados conservan `guestEmail` y dirección en JSON. No hay vínculo directo observado con prospectos, leads o contactos de WhatsApp.
6. La tabla `ventas` registra datos de cliente como texto libre, no como FK. Los presupuestos aceptados generan una venta idempotente por `presupuesto_id`, pero la venta no queda asociada a una identidad compartida.
7. `clientes_mayoristas` y `users` son dos sistemas de cuenta distintos. No se debe asumir que el mismo email implica una misma cuenta sin una regla explícita de vinculación.

## Problemas que bloquean la autonomía

- **Identidad fragmentada:** el mismo teléfono/email/usuario social puede existir en varias tablas sin vínculo.
- **Embudo dividido:** el pipeline de WhatsApp no muestra necesariamente prospectos sociales, Meta Ads o leads de la captación B2B.
- **Conversión sin continuidad:** una venta puede no poder atribuirse con certeza al prospecto, campaña, conversación o cliente que la originó.
- **Memoria incompleta:** el bot consulta historial WhatsApp y configuración/catálogo, pero no un historial comercial unificado de compras, presupuestos, incidencias y preferencias.
- **Analítica parcial:** las ventas web y ventas externas están separadas; cualquier métrica consolidada debe evitar doble conteo.
- **Riesgo operativo del esquema:** `ensureSchema` captura e ignora errores de cada sentencia y luego marca el ámbito como listo. Eso puede ocultar una creación/alteración fallida; antes de depender de nuevas tablas críticas, hay que mejorar observabilidad y verificación del esquema.

## Arquitectura objetivo propuesta

### 1. Identidad canónica: Contact

Crear una entidad central `contacts` (nombre provisional) como identidad comercial, no como reemplazo inmediato de los usuarios de autenticación.

Campos conceptuales iniciales:
- `id` UUID/CUID estable.
- `display_name`, `company_name`, `contact_type` (persona, comercio, empresa).
- `lifecycle_stage` (lead, calificado, cliente, inactivo; separado del estado de cada oportunidad).
- `created_at`, `updated_at`, `merged_into_id` para fusiones auditables si se necesitan.

### 2. Identificadores y canales: ContactPoint

Tabla `contact_points` para múltiples identidades por contacto:
- tipo: email, teléfono/WhatsApp, Instagram, Facebook, cuenta web u otro identificador externo.
- valor normalizado y valor original.
- plataforma/proveedor y verificación.
- estado de permiso/consentimiento por canal, finalidad, fuente y fecha.

No usar nombre de persona o nombre de comercio como clave de deduplicación. Email y teléfono sirven como señales, pero los conflictos y números compartidos requieren revisión.

### 3. Origen y oportunidades

- Mantener cada fuente original (Meta, comentario social, OSM, formulario, WhatsApp) como registro de procedencia.
- Incorporar `contact_id` nullable a los registros fuente durante la transición.
- Unificar oportunidades comerciales en un concepto de `opportunities`/pipeline con etapa, responsable, importe esperado, próxima acción, origen y timestamps.
- Una conversación WhatsApp es una interacción/canal, no la identidad ni la oportunidad por sí sola.
- Conservar eventos de actividad y cambios de estado para trazabilidad.

### 4. Transacciones y posventa

- Relacionar órdenes web, ventas externas, presupuestos y pagos con `contact_id` cuando se identifique de forma fiable.
- Mantener `User` y `clientes_mayoristas` como credenciales/cuentas durante la primera etapa; asociarlas al contacto después de resolver reglas de vinculación.
- No convertir ventas antiguas en relaciones confirmadas basándose solamente en coincidencias débiles.

### 5. Memoria comercial y agentes

Los agentes deben consultar una vista/servicio de contexto compartido que reúna:
- datos y canales verificados;
- permisos de contacto y finalidad;
- oportunidades y conversaciones;
- presupuestos, pedidos, ventas y pagos;
- productos/intereses, incidencias y postventa;
- origen, atribución y resultados de cada acción.

Cada acción autónoma debe tener política de autorización, presupuesto/cupo, registro de decisión, resultado y mecanismo de reversión o escalamiento.

## Migración segura por etapas

1. **Inventario de producción (solo lectura):** obtener conteos, constraints, índices, columnas reales, duplicados por email/teléfono y referencias existentes. No inferir el estado real de producción desde DDL.
2. **Modelo aditivo:** crear contactos, puntos de contacto, vínculos de origen y eventos sin borrar ni renombrar tablas existentes.
3. **Resolución de identidad:** normalización de emails/teléfonos; reglas deterministas conservadoras; cola de posibles duplicados para revisión humana.
4. **Escritura dual controlada:** nuevos registros crean/actualizan contacto y conservan escritura en el módulo legado; comparar resultados y monitorear fallos.
5. **Lectura unificada:** CRM/pipeline consulta contactos y oportunidades compartidos; conservar rutas y pantallas existentes durante la transición.
6. **Vincular transacciones:** asociar órdenes/ventas/presupuestos sólo con coincidencias confiables y trazables.
7. **Retiro gradual:** recién con métricas y auditoría, reducir dependencias de tablas/flows antiguos.

## Decisiones que no se deben tomar todavía

- No fusionar `User` con `clientes_mayoristas` sin definir cómo se vinculan contraseñas, sesiones, aprobaciones y pedidos históricos.
- No borrar ni consolidar `prospectos`, `social_prospects` o `meta_leads` antes de medir volumen, duplicados y dependencias.
- No enlazar automáticamente por nombre.
- No otorgar permiso de contacto por el mero hecho de que exista un registro o comentario público.
- No automatizar DMs, descuentos, precios, gasto publicitario ni compromisos comerciales sin políticas y límites explícitos.

## Próximas verificaciones necesarias

- Inspeccionar DDL real de producción y estado de migraciones Prisma.
- Revisar todos los consumidores de `prospectos`, `meta_leads`, `whatsapp_contactos`, `ventas` y `clientes_mayoristas`.
- Confirmar el esquema y el origen de `meta_leads` y de las campañas.
- Identificar si existen procesos de checkout/webhook que completen o modifiquen pedidos y pagos fuera del endpoint revisado.
- Definir el contrato de identidad y consentimiento antes de implementar escrituras.
- Añadir pruebas para deduplicación, contactos compartidos, cambios de email/teléfono, conversión de lead a cliente y trazabilidad de ventas.

## Estado

Este documento es un diagnóstico de código y una propuesta de arquitectura. No se ejecutaron consultas sobre producción, no se modificó el esquema de base de datos, no se fusionó el PR #27 y no se realizó despliegue.


## Segunda pasada: controles y riesgos operativos observados

Esta sección surge de inspeccionar los servicios y endpoints de deduplicación, captación, envío WhatsApp, Meta Leads, portal mayorista y órdenes en la rama auditada.

### Deduplicación existente: alcance limitado y carácter destructivo

`deduplicarProspectos()` trabaja únicamente sobre `prospectos`. Agrupa por perfil, teléfono/nombre/provincia y por nombre/provincia/ubicación; luego actualiza el ganador, mueve `prospecto_interacciones` y elimina las filas perdedoras dentro de una transacción.

Es útil para duplicados OSM/Google dentro de esa cartera, pero no deduplica contra `social_prospects`, `meta_leads`, `whatsapp_contactos`, `clientes_mayoristas` o `users`.

Además, es una fusión destructiva de filas. Antes de reutilizarla para una identidad global hay que inventariar todas las relaciones y campos de cada origen, crear referencias de procedencia y tener auditoría/reversión. No extender este algoritmo a tablas nuevas.

### Riesgo de contacto por WhatsApp

Los endpoints `/api/captacion/enviar-abordaje` y `/api/captacion/enviar-abordaje-lote` consultan prospectos con teléfono y envían una plantilla. El lote filtra `sin_whatsapp`, respeta presupuesto y limita ritmo, pero en el código revisado no exige una autorización/opt-in explícita para ese canal antes de enviar.

La landing mayorista exige consentimiento para responder la consulta y conserva `consentimiento_contacto` en `mayorista_solicitudes`; ese texto no equivale a permiso general de marketing ni debe heredarse a WhatsApp promocional. Los comentarios sociales quedan por defecto con `NOT_GRANTED`, que es una buena barrera, pero no hay todavía un registro único de permisos por persona/canal/finalidad.

**Control requerido antes de automatizar envíos:** consentimiento explícito, comprobable y vigente para el canal y la finalidad del mensaje; lista de supresión central; verificación de ventana/plantilla y políticas vigentes del proveedor; registro de evidencia; rate limits y presupuesto; aprobación humana inicial. Si no se puede demostrar el permiso, bloquear el envío.

### Borrado frente a trazabilidad

- `DELETE /api/captacion/prospectos/[id]` elimina directamente la fila de prospecto.
- `DELETE /api/meta/leads` elimina directamente el lead.
- La deduplicación también borra filas perdedoras después de mover interacciones.

Para una operación autónoma y auditable conviene reemplazar el borrado operativo por estados de archivo/descartado y registrar eventos. El borrado definitivo debe ser un proceso de privacidad/retención separado, autorizado y trazable; no confundirlo con deduplicar.

### Identidad mayorista y web

El portal mayorista autentica por email mediante una cookie separada y consulta `clientes_mayoristas`; el e-commerce usa `users` y NextAuth. El endpoint de órdenes usa el usuario autenticado para compradores web y `getClienteSesion()` para el canal mayorista, pero el modelo Prisma `Order` sólo contiene `userId` y `guestEmail`, no un identificador de cliente mayorista. Esto impide asumir una única historia de cliente para todas las compras.

### Controles técnicos que afectan la fiabilidad

- `ensureSchema` ignora errores DDL y marca el ámbito como listo; los nuevos objetos críticos necesitan migraciones verificables, health checks y errores visibles.
- El webhook WhatsApp procesa el primer `entry` y el primer `change` del payload. Debe revisarse el tratamiento de múltiples entries/changes y la verificación de firma del webhook antes de depender de él para automatizaciones críticas.
- La ingesta social parsea la fecha con `new Date(value)`; valores Unix numéricos (segundos o milisegundos) necesitan parser explícito y pruebas.
- La ingesta social normaliza identificadores mediante helper de strings; algunos proveedores pueden entregar IDs numéricos. Aceptar números de forma controlada.
- El cambio de estado social actualiza el prospecto y luego inserta el evento en sentencias separadas. Debe ser transaccional para que estado e historial no diverjan.
- El endpoint de historial WhatsApp recibe `limit` del query string sin clamp visible en el código revisado; limitarlo en servidor.

## Backlog de implementación recomendado

| Orden | Entregable | Criterio de aceptación |
|---|---|---|
| 0 | Congelar cambios de integración social no esenciales y mantener PR #27 en draft | No se habilitan nuevas capturas/envíos en producción |
| 1 | Auditoría de esquema real de producción y dependencias | Inventario de tablas, constraints, índices, referencias, conteos y consumidores |
| 2 | Contrato de identidad y consentimiento | Reglas escritas para normalización, vinculación, conflictos, opt-in, supresión y retención |
| 3 | Migraciones aditivas verificables para `contacts`, `contact_points`, `contact_source_links`, `contact_consents` y eventos | Migración repetible, rollback documentado, pruebas en base aislada |
| 4 | Servicio de resolución de identidad en modo observación | Sugiere coincidencias y explica razones; no fusiona ni altera datos existentes |
| 5 | Cola de revisión de posibles duplicados | Casos ambiguos requieren aprobación; evidencia y auditoría disponibles |
| 6 | Escritura dual desde una fuente piloto | Nuevos registros conservan tabla legada y crean vínculo central; métricas de consistencia |
| 7 | Vista unificada de contactos y oportunidades | CRM reúne canales sin duplicar conversaciones ni transacciones |
| 8 | Asociar órdenes/ventas/presupuestos | Sólo vínculos confiables; ingresos conciliados sin doble conteo |
| 9 | Agentes con permisos y límites | Acciones reversibles, trazables, con límites y escalamiento humano |

### Primera fuente piloto sugerida

Comenzar por el formulario mayorista, no por Meta/WhatsApp: ya exige un consentimiento limitado para responder, crea solicitud y prospecto en una misma sentencia y tiene un flujo de entrada acotado. La integración con `contacts` puede hacerse aditivamente, conservando ambos registros y guardando el permiso con finalidad exacta: **responder esa consulta**. No habilita campañas ni mensajes promocionales futuros.

Una vez validado ese flujo, incorporar Meta Leads y después WhatsApp bajo reglas de consentimiento específicas. La captación social se vinculará por identidad sólo cuando exista evidencia suficiente; el comentario público por sí solo no concede permiso para un mensaje privado.

## Alcance y límites de esta auditoría

La revisión se basa en archivos del repositorio y no en la base de datos viva. No confirma el estado real de las tablas, políticas configuradas en Meta, contratos de proveedores, variables de entorno ni datos históricos. Las recomendaciones de consentimiento y plataforma deben contrastarse con las políticas vigentes y con asesoramiento legal aplicable antes de habilitar envíos.


## Auditoría del circuito de compra manual (cliente derivado por vendedor)

### Flujo minorista implementado

1. El vendedor comparte un enlace de producto o catálogo.
2. El cliente ve ficha de producto, variantes, precio, stock visible, fotos y descripción.
3. Agrega variantes/cantidades al carrito (persistido en el navegador).
4. Completa checkout con nombre, email, teléfono y dirección postal.
5. El navegador consulta opciones de envío y valida stock.
6. `POST /api/ordenes` vuelve a consultar variantes/precios/stock y costo de envío en servidor; crea orden `PENDING`.
7. `POST /api/pagos/preferencia` genera o recupera preferencia de Mercado Pago, con credencial de pago firmada para invitado.
8. El cliente paga en Mercado Pago.
9. El webhook verifica firma en producción, consulta el pago real, comprueba moneda e importe, y procesa estado/stock en transacción.
10. Mercado Pago devuelve al cliente a páginas de aprobado, pendiente o fallo.

El backend recalcula precios y envío, lo cual es positivo: no confía en el precio enviado desde el navegador. El carrito se limpia al salir a Mercado Pago; si la preferencia falla, la orden queda creada y la interfaz informa que se puede reintentar, pero el cliente necesita conservar el contexto/credencial para hacerlo. Conviene comprobar esta recuperación en UX real.

### Flujo mayorista implementado

1. El cliente llega a `/mayoristas`, ve beneficios y una grilla de productos con un descuento anunciado.
2. Puede solicitar acceso desde el formulario o crear cuenta desde `/portal/registro`.
3. El registro crea una cuenta mayorista pendiente; se avisa al administrador por Telegram.
4. El administrador aprueba la cuenta desde Clientes mayoristas.
5. El cliente ingresa en `/portal/login`.
6. En modo mayorista, checkout consulta `/api/portal/me` y exige sesión aprobada.
7. El checkout crea una orden mayorista sin pago online ni costo de envío; el negocio coordina ambos manualmente.
8. Se muestra “Pedido recibido” y se intenta notificar por Telegram al administrador.

### Hallazgos críticos de conversión

**M1 — Fricción de alta mayorista antes de poder comprar.** El interesado que llega por una recomendación debe registrarse, esperar aprobación manual, recibir aviso y volver a iniciar sesión. No hay en el flujo inspeccionado un acceso de compra inmediato con aprobación automática ni una invitación de vendedor que precargue al contacto y preserve la atribución. Puede ser válido para controlar precios, pero es un punto de abandono alto y debe ser una decisión comercial explícita.

**M2 — El checkout mayorista exige datos de envío que después no usa para calcular el envío.** El esquema y formulario de checkout requieren nombre, teléfono, calle, ciudad, provincia y código postal. Sin embargo, el pedido mayorista se confirma como solicitud y se aclara que pago y envío se coordinan luego. Pedir dirección completa antes de cotizar transporte agrega fricción y puede generar una expectativa de envío no calculado. Propuesta: en el pedido inicial pedir contacto y localidad/provincia; solicitar dirección exacta cuando se acuerde transporte, salvo que sea retiro o envío cotizado en el acto.

**M3 — Riesgo de diferencia entre precio anunciado y precio realmente registrado en el pedido mayorista.** La landing calcula y muestra un descuento a partir de `mayorista_tiers`; la creación de la orden mayorista, en cambio, usa el precio vigente de `product_variants.price` y desactiva los descuentos de `precio_tiers`. Existe además una acción administrativa `/api/productos/aplicar-mayorista` que copia `product_pricing.precio_mayorista` a `product_variants.price`. Por código, el precio mostrado en landing y el precio guardado en el pedido no están atados a una misma regla/fuente. Si el proceso de actualización de precios no se ejecutó o quedó desactualizado, el cliente puede ver un precio y recibir otro. Es un bloqueo previo a escalar ventas mayoristas.

**M4 — La landing mezcla adquisición mayorista con comprador particular.** El formulario permite “Quiero comprar para mí”, pero se encuentra en una página titulada Canal Mayorista y el flujo resultante es solicitud, no checkout minorista. Ese segmento debería dirigirse al catálogo minorista o a una página específica; de lo contrario, se desvía al particular del proceso que corresponde.

**M5 — La promesa de atención y tiempos no tiene respaldo automático comprobado.** La landing dice “te contactamos en menos de 24hs”, pero el código inspeccionado sólo crea solicitud/prospecto y no establece SLA, recordatorio o asignación de responsable. El formulario muestra confirmación, pero no una referencia de solicitud ni un canal claro para consultar su estado.

**M6 — Los estados de pago requieren prueba de extremo a extremo.** El webhook tiene validación de firma e importe y lógica de procesamiento transaccional. Aun así, falta una prueba real/sandbox de aprobación, rechazo, pago pendiente, notificación duplicada, reembolso, expiración de preferencia y recuperación de checkout. La página de éxito presenta “Pago aprobado” basándose en el retorno del navegador; la confirmación definitiva debe depender del estado confirmado por webhook/servidor, no sólo de haber regresado desde Mercado Pago.

**M7 — Carrito persistido en el dispositivo, no asociado al contacto.** El carrito usa persistencia local Zustand. No se observa en el flujo inspeccionado que se vincule al contacto antes de checkout. Cambiar de dispositivo/navegador o limpiar almacenamiento puede perder el carrito; tampoco permite que vendedor y comprador compartan una cotización/carrito estable.

**M8 — El recorrido carece de un identificador de atribución de vendedor visible en el pedido.** El checkout admite cupón y código de referido, pero no se observó un parámetro de vendedor/comisionista persistido en orden. Para el proceso “yo contacto al comercio y lo envío a la página”, se necesita enlace individual o código de vendedor que sobreviva navegación, carrito y pago, y quede guardado en la orden para medir conversión y comisión.

### Recorrido manual objetivo recomendado

Para un comercio contactado personalmente, ofrecer dos caminos claros:

- **Compra directa minorista:** enlace a producto/catálogo → carrito → checkout corto → envío/pago claros → confirmación de pago y pedido.
- **Compra mayorista:** enlace de vendedor a catálogo mayorista con precios consistentes → carrito → datos mínimos de contacto y localidad → solicitud de pedido → vendedor confirma stock, precio final y transporte → cliente recibe enlace/medio de pago → pago registrado → despacho y seguimiento.

En ambos casos el sistema debe guardar: vendedor de origen, contacto, productos/cantidades, precio mostrado, precio confirmado, estado de pedido, pago, transporte, eventos y próxima acción. La persona que vende debe poder ver dónde se detuvo el comprador y retomar manualmente sin pedirle que repita todo.

### Pruebas manuales antes de automatizar

- Abrir el enlace desde WhatsApp en un celular sin sesión y completar una compra minorista como invitado.
- Repetir con una variante sin stock y con stock que se agota durante checkout.
- Probar envío con una, varias y ninguna opción activa.
- Probar cupón válido, vencido y agotado; referido propio y ajeno.
- Probar pago aprobado, rechazado, pendiente, duplicado y webhook retrasado en sandbox.
- Confirmar que el correo de confirmación y la notificación al vendedor/admin coinciden con el estado real.
- Hacer pedido mayorista con cuenta pendiente, aprobada e inactiva.
- Comparar en cada producto el precio de landing, catálogo, carrito, orden creada y precio final acordado.
- Medir cuántos pasos/pantallas y campos exige el alta mayorista y el checkout móvil.
- Repetir el recorrido desde el enlace de vendedor y comprobar que el origen queda guardado en la orden.

### Prioridad inmediata

Antes de agentes de prospección o mensajes automáticos, corregir M2, M3, M4, M6 y M8; luego hacer una compra sandbox documentada desde un teléfono real. No cambiar reglas de precio ni publicar cambios sin revisar la configuración comercial y los precios activos. Esta auditoría se basa en código de la rama y no acredita que las variables, preferencias, cuentas de Mercado Pago, emails, opciones de envío o datos de producción estén correctamente configurados.


## Política comercial minorista y mayorista — decisión acordada

Esta política define el comportamiento inicial de la tienda. Los valores de precios y márgenes deben configurarse con datos reales; no se fijan porcentajes de descuento por defecto.

### Canales y acceso

- Mantener una sola tienda y una sola identidad de usuario, con modalidad comercial minorista o mayorista.
- El acceso minorista es público y muestra el precio minorista.
- La lista/precio mayorista sólo se muestra cuando corresponde la modalidad mayorista. No exponerla en páginas públicas ni indexables.
- La condición mayorista se aplica al pedido cuando alcanza el mínimo comercial definido.

### Mínimo mayorista inicial

- Mínimo: **10 unidades por pedido**.
- Se permite surtido libre: las 10 unidades pueden ser cualquier combinación de productos del catálogo habilitados para venta mayorista.
- El mínimo se calcula por cantidad total de unidades del pedido, no por SKU ni por unidades iguales.
- Por debajo de 10 unidades no se aplica la condición mayorista.
- No excluir categorías o productos en esta primera versión; la regla es general “por ahora”.

### Precio por volumen y protección de margen

- Alcanzar el mínimo habilita la condición mayorista base.
- Para pedidos de volumen significativamente superior, puede ofrecerse una mejora de precio adicional, pero no se calcula ni aplica automáticamente en esta etapa.
- La mejora adicional requiere cotización/autorización humana y comprobación del margen real por producto/pedido.
- No definir porcentajes ni escalas automáticas hasta contar con costos, comisiones, impuestos, logística y margen mínimo configurado.
- No copiar el precio mayorista sobre el precio minorista compartido del producto. Los dos precios deben mantenerse separados y calcularse desde una fuente de verdad única para catálogo, carrito, checkout, cotización y orden.
- El servidor debe recalcular elegibilidad, unidades y precio final; nunca confiar en importes enviados por el navegador.

### Pendientes antes de implementación

1. Confirmar si las unidades se cuentan por unidad comercial o por pack/caja cuando existan presentaciones múltiples.
2. Definir productos no elegibles sólo si en el futuro aparece una excepción comercial.
3. Definir si el cliente mayorista debe completar una validación inicial de comercio/reventa o si el mínimo de 10 unidades basta para habilitarlo.
4. Configurar margen mínimo y mecanismo de autorización para cotizaciones especiales.

Esta política registra las decisiones conversadas; no implica que el comportamiento ya esté implementado ni que se haya cambiado el código del checkout.
