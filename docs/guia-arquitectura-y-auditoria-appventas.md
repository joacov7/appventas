# AppVentas — guía de arquitectura, funcionamiento y auditoría

> Documento de referencia para futuras conversaciones y trabajo técnico. Describe lo que se observó en el código de la rama `main` durante la auditoría del 2 de diciembre de 2026. No reemplaza pruebas en producción ni inspección de datos reales.

## 1. Alcance y nivel de certeza

Se revisaron el esquema Prisma, el esquema SQL complementario, las páginas principales de tienda y administración, APIs de productos/precios/cotizador/pedidos/pagos, servicios de negocio y el inventario de rutas.

Inventario de `main` en el momento de la revisión:
- 62 páginas administrativas (incluidas subpáginas).
- 10 páginas de tienda/checkout.
- 154 route handlers de API.
- 32 archivos de servicios de negocio (incluidos tests).
- Aplicación Next.js con TypeScript, Prisma y PostgreSQL.

**Límite:** no se inspeccionó la base productiva ni sus registros, secretos, configuración real de Vercel, ni se ejecutó el sistema en navegador. Los hallazgos describen código y contratos observados; los valores reales y los flujos externos requieren pruebas controladas.

## 2. Mapa funcional del sistema

### Catálogo y productos
- Administración de productos, variantes, SKU, stock, imágenes, categorías, destacados e importación.
- Producto y variante son entidades distintas.
- Prisma `Product` contiene datos generales; `ProductVariant` contiene nombre de variante, SKU, precio y stock.
- APIs: `/api/productos`, `/api/productos/[id]`, `/api/variantes`, categorías, características, fabricante, stock masivo e importación.
- La tienda lista productos activos y variantes activas. El listado ordena variantes por precio ascendente.
- La ficha de producto permite seleccionar variante y agrega al carrito la variante seleccionada.

### Costos y precios (módulo central)
Hay dos estructuras que conviven:

1. **Precio operativo de la variante — Prisma `product_variants.price`**
   - Es el precio leído por la tienda pública.
   - También se usa para validación de carrito, creación de órdenes y repetición de pedidos.
   - El precio se guarda en el ítem de la orden como `unitPrice`, dejando una fotografía histórica del precio cobrado.
   - El catálogo PDF consulta `/api/productos` y toma `variants[0].price` (primera variante, ordenada ascendentemente). La tienda pública muestra el precio mínimo entre variantes en la tarjeta y el precio de la variante elegida en la ficha.
   - Por eso catálogo y tienda usan la misma fuente operativa de precio, aunque la presentación de productos con varias variantes no es idéntica.

2. **Ficha de costos y precios por segmento — SQL `product_pricing`**
   - Una fila por producto, no por variante.
   - Campos: `costo`, `precio_minorista`, `precio_mayorista`, `precio_distribuidor`, indicadores de precio manual, `precios_medios_pago`, `updated_at`.
   - La administra `PricingPanel` en la edición de producto, mediante `/api/productos/[id]/precio`.
   - El historial está en `price_history`.
   - Configuración global en `catalog_config`, clave `pricing_config`: márgenes por segmento y recargos por medio de pago.
   - Defaults observados en API: recargo sobre costo minorista 45%, mayorista 25%, distribuidor 15%; medios de pago configurados individualmente.
   - El panel calcula precios sugeridos como costo × (1 + recargo/margen configurado). Permite fijar precios manuales y volver a automático.
   - El indicador visual de rentabilidad del panel calcula ganancia como precio menos costo y porcentaje sobre precio de venta; no es el mismo concepto matemático que el recargo sobre costo usado para sugerir el precio.

**Importante:** `product_pricing` no es actualmente la fuente directa de lectura de la tienda pública. Es una ficha de costo/precios por segmento separada del precio de variante. Existen acciones masivas que copian valores entre ambas estructuras, descritas en la sección 4.

### Fabricantes y abastecimiento
- Tablas SQL `fabricantes` y `producto_fabricante`.
- Un producto puede asociarse a un fabricante, con costo de proveedor y código de proveedor.
- Fabricante tiene reglas configurables: margen, descuento B2B, recargo de medios de pago y moneda.
- El cotizador usa fabricante y descuento B2B como dato complementario.
- El costo usado por el cotizador prioriza `product_pricing.costo`; si no existe, usa `producto_fabricante.costo_proveedor`.

### Cotizador y ventas fuera de la tienda
- El cotizador busca productos y calcula presupuestos en el servidor mediante `cotizador.service.ts`.
- Canales observados: minorista y mayorista.
- Minorista toma el precio operativo que devuelve el servicio de productos.
- Mayorista toma `precio_mayorista`; si no está cargado, puede aplicar el descuento B2B del fabricante al precio minorista.
- Aplica recargo por medio de pago y un margen piso de 15% sobre costo (el servicio puede elevar el precio base para respetarlo).
- Admite ajuste manual por ítem y descuento global.
- Guarda presupuestos en tabla SQL `presupuestos`, genera PDF y texto de envío.
- Las ventas por mostrador, WhatsApp, Instagram y mayorista pueden registrarse fuera de la web en tabla SQL `ventas`; presupuestos aceptados se pueden convertir en venta de forma idempotente.

### Tienda, carrito, checkout y pagos
- El carrito del navegador conserva variantes y precios para la experiencia, pero el servidor vuelve a consultar variante, precio y stock al crear la orden.
- `POST /api/ordenes` consolida renglones repetidos, valida variantes, calcula importes desde base de datos y valida envío/cupones/referidos.
- Las órdenes web se guardan en Prisma (`orders`, `order_items`); transacciones en `transactions`.
- Preferencias de Mercado Pago se generan en `/api/pagos/preferencia`, con validación de titular o token HMAC para invitado e idempotencia/reutilización de preferencia.
- Webhook `/api/pagos/webhook`: valida firma, consulta el pago real a Mercado Pago, valida moneda e importe y actualiza transacción/orden y stock en transacción.
- El modelo de orden registra `userId` o `guestEmail`; los pedidos mayoristas se vinculan al email de sesión de cliente en el flujo observado.
- Envíos se administran mediante `shipping_options`; la orden recupera el precio desde la base, no desde el navegador.

### Mayoristas
- Portal con registro, login, sesión de cliente, historial y repetición de pedidos.
- El registro genera solicitud pendiente y notifica al administrador por Telegram.
- El middleware protege las rutas privadas del portal.
- El endpoint de pedidos mayoristas exige sesión aprobada.
- Hay configuración global de tienda `modoMayorista` y `pedidoMinimo`.
- Existe módulo de tiers de precio mayorista por cantidad o monto en `precio_tiers`.
- En el endpoint de órdenes revisado, los tiers se aplican al canal minorista, mientras que para mayorista se desactivan; el importe base mayorista sigue tomando `product_variants.price`.
- La repetición de pedido mayorista también reconstruye el importe desde `product_variants.price`.

### Catálogos
- `/admin/catalogos` es un generador configurable para Argentina y USA.
- Incluye identidad comercial, selección/orden de productos, opciones de precio, código, stock, portada, colores, estilos grid/premium, aclaraciones y vista previa.
- Exporta PDF, permite imprimir y descargar HTML estático.
- Puede subir el PDF a Cloudinary y configurarlo como archivo que utiliza el bot de WhatsApp.
- El catálogo no es hoy una tienda web independiente: el botón HTML exporta un archivo, no crea una URL dinámica administrable.
- El generador calcula un precio mayorista estimado a partir de un descuento porcentual predeterminado (20%) o de un precio personalizado guardado en la configuración del catálogo. No consulta directamente `product_pricing.precio_mayorista`.
- Para el precio minorista toma el precio de la primera variante del producto; el listado público muestra el mínimo de las variantes y la ficha muestra la variante seleccionada. Revisar esta diferencia cuando un producto tenga variantes con precios distintos.

### CRM, marketing y captación
- Captación de prospectos, enriquecimiento, deduplicación, scoring, perfiles, métricas y abordajes.
- Bandeja, pipeline de ventas, seguimiento de prospectos/presupuestos, rutas comerciales, postventa, referidos y newsletter.
- Meta Ads, campañas, métricas, herramientas de contenido, videos/reels e inteligencia de mercado/competidores.
- Captación social tiene estados e intención; el código observado explicita que no se debe enviar mensaje privado cuando no existe permiso de contacto.
- El pipeline WhatsApp maneja etapas como nuevo, calificado, presentado, negociación, ganado y perdido.

### Operaciones, administración e IA
- Depósito/preparación de pedidos, envíos, aclaraciones, cupones, virolas y productos personalizados.
- Dashboard reúne órdenes pendientes, depósito, conversaciones, prospectos, alertas de stock e ingresos del mes.
- Analytics informa ingresos aprobados, órdenes, ticket, conversión, productos principales y abandono de carrito.
- Finanzas combina transacciones aprobadas de la tienda y ventas registradas fuera de la web.
- Sistema de agentes/IA con configuración, ejecución, aprobaciones, decisiones, bitácora, gasto y memoria.
- WhatsApp y Telegram cuentan con configuración, webhooks, historial, plantillas y notificaciones.
- Los cron handlers automatizan tareas como agentes, briefing, carritos abandonados, cupones, suscripciones y pendientes de WhatsApp.

## 3. Flujos de datos principales

### Alta/edición de producto
Producto y variantes se mantienen en Prisma. El panel de edición permite editar datos generales, fotos, variantes, stock y precio operativo de cada variante. En la misma pantalla se monta `PricingPanel` para costo y precios por segmento y `FabricantePanel` para proveedor.

### Actualización de costo y precios
1. Usuario carga costo en `PricingPanel`.
2. Se leen márgenes/recargos desde `/api/precio-config`.
3. Se calculan sugerencias minorista/mayorista/distribuidor.
4. Se guarda en `product_pricing` y se registran cambios de los campos de precio/costo en `price_history`.
5. La escritura de esta ficha no sincroniza por sí sola el precio de las variantes.

### Precio de tienda y catálogo PDF
- Tienda: lee `product_variants.price`.
- Carrito: contiene un precio de presentación, pero validación/orden reconsulta la variante.
- Catálogo PDF: lee `/api/productos`, que incluye variantes ordenadas por `price`, y usa el precio de la primera.
- Por tanto, los tres están conectados a la misma fuente operativa de precio por variante; la ficha `product_pricing` es una estructura adicional de costo/precios de referencia que requiere sincronización explícita.

## 4. Hallazgos y riesgos a tratar

### P0 — Separación de precio minorista y mayorista
Hay dos endpoints administrativos que escriben masivamente en `product_variants.price`:
- `POST /api/productos/aplicar-mayorista`: copia `product_pricing.precio_mayorista` a todas las variantes del producto.
- `POST /api/productos/recalcular-minorista`: calcula `precio_minorista` desde `precio_mayorista` y además copia el resultado a `product_variants.price` para las variantes.

Eso cambia el precio que leen la tienda pública, el carrito, las órdenes y el catálogo PDF. No hay un precio operativo distinto por tipo de cliente en las lecturas públicas revisadas. El flag global `modoMayorista` afecta elementos de interfaz, pero no sustituye una resolución de precio por cliente en API.

### P0 — Fuente de precio no unificada
Conviven precio por variante en Prisma y precios por producto en `product_pricing`. Cotizador, catálogo, tienda y acciones masivas no resuelven todos el precio de la misma manera. Antes de automatizar cambios comerciales hay que definir una regla única y explícita.

### P1 — Modelo por producto frente a variantes
`product_pricing` guarda un costo y tres precios por producto; `product_variants` guarda un precio por variante. Si variantes tienen costos o precios distintos, la ficha por producto no alcanza para representarlos correctamente. Confirmar si el negocio necesita costo/precio por variante o si todos comparten la misma base.

### P1 — Catálogo mayorista
El catálogo mayorista usa un descuento predeterminado o precios custom, en vez de leer el precio mayorista calculado/cargado en la ficha de costos. Puede producir diferencias respecto del cotizador y el precio mayorista que se comunica por otros canales.

### P1 — Mínimo de compra mayorista
Hay configuración de pedido mínimo y tiers por cantidad/monto, pero en el endpoint de creación de orden revisado no se observó validación del mínimo de 10 unidades acordado. El mínimo debe validarse en backend al confirmar el pedido, contando unidades mixtas, y no confiar en el frontend.

### P1 — Consistencia de cotizador
El cotizador aplica un margen piso del 15%, recargo de medios de pago y reglas B2B del fabricante. El guardado del presupuesto conserva el precio aplicado en el JSON de ítems. Hay que revisar las reglas de descuento global y asegurar que no perforen el piso de margen: el servicio aplica el piso antes del descuento global.

### P1 — Analytics/finanzas
El servicio financiero combina transacciones web y ventas offline, pero algunas métricas del dashboard/analytics usan únicamente órdenes/transacciones web. Evitar comparar indicadores de pantallas distintas como si compartieran idéntica cobertura.

### P2 — Experiencia y UI
- El panel admin tiene muchas secciones y subrutas; conviene priorizar navegación y búsqueda de acciones.
- El generador de catálogos funciona en escritorio y usa pestañas en móvil para configuración/productos/vista previa; conviene revisar su recorrido táctil y la vista previa.
- Tienda pública tiene grilla responsive de dos columnas en móvil, búsqueda, filtros, orden y ficha con selección de variantes.
- Esta auditoría fue estática; no se declara validación visual real en dispositivos ni auditoría de accesibilidad completa.

## 5. Decisiones comerciales confirmadas (no cambiar sin nueva indicación)
- Precio minorista y precio mayorista deben existir en paralelo.
- Mínimo mayorista: 10 unidades surtidas en total; se pueden combinar productos y variantes.
- No aplicar descuentos extra automáticos por volumen por ahora; los pedidos mayores pueden cotizarse manualmente tras revisar margen.
- No exponer precios mayoristas a compradores minoristas.
- El catálogo PDF debe mantenerse como formato útil; la publicación web dinámica puede convivir como canal principal.
- La regla comercial acordada debe respetar márgenes estrechos; no inventar porcentajes ni rebajas.

## 6. Orden recomendado de trabajo

1. Mapear exactamente qué pantalla/API escribe cada precio y quién lo consume.
2. Definir el nivel de costo/precio: producto o variante.
3. Diseñar el servicio único de resolución de precio por canal/cliente.
4. Corregir lecturas y escrituras para que tienda, catálogo, carrito, orden, cotizador y portal utilicen esa regla.
5. Incorporar validación de mínimo mayorista de 10 unidades surtidas en backend.
6. Corregir catálogo mayorista para que lea precio mayorista real; retirar el descuento fijo de 20% como sustituto.
7. Agregar pruebas unitarias/integración para precios, variantes, descuentos, mínimo, stock y permisos.
8. Hacer auditoría visual navegando las pantallas en escritorio y móvil; esta etapa no se considera completada por la revisión estática.

## 7. Archivos de referencia revisados

- `prisma/schema.prisma`
- `src/lib/db/schema.ts`
- `src/components/admin/PricingPanel.tsx`
- `src/lib/services/pricing.service.ts`
- `src/lib/services/cotizador.service.ts`
- `src/lib/services/finanzas.service.ts`
- `src/lib/services/dashboard.service.ts`
- `src/lib/services/ventas.service.ts`
- `src/app/api/productos/[id]/precio/route.ts`
- `src/app/api/productos/costos/route.ts`
- `src/app/api/productos/recalcular-minorista/route.ts`
- `src/app/api/productos/aplicar-mayorista/route.ts`
- `src/app/api/productos/route.ts`
- `src/app/api/productos/[id]/route.ts`
- `src/app/api/cotizador/productos/route.ts`
- `src/app/api/cotizador/calcular/route.ts`
- `src/app/api/ordenes/route.ts`
- `src/app/api/carrito/validar/route.ts`
- `src/app/api/pagos/preferencia/route.ts`
- `src/app/api/pagos/webhook/route.ts`
- `src/app/api/mayorista/tiers/route.ts`
- `src/app/api/portal/pedidos/route.ts`
- `src/app/api/store-config/route.ts`
- `src/app/api/precio-config/route.ts`
- `src/app/api/catalogos/route.ts`
- `src/app/api/analytics/route.ts`
- `src/app/api/ventas/route.ts`
- `src/app/api/fabricantes/route.ts`
- `src/app/api/whatsapp/catalogo/route.ts`
- `src/middleware.ts`
- `src/components/store/ProductCard.tsx`
- `src/components/store/CatalogoControls.tsx`
- `src/components/layout/Navbar.tsx`
- `src/app/(store)/productos/page.tsx`
- `src/app/(store)/producto/[slug]/page.tsx`
- `src/app/(admin)/admin/catalogos/page.tsx`
- `src/app/(admin)/admin/productos/page.tsx`
- `src/app/(admin)/admin/productos/[id]/editar/page.tsx`
- `src/app/(admin)/admin/fabricantes/page.tsx`
- `src/app/(admin)/admin/cotizador/page.tsx`
- `src/app/(admin)/admin/ventas/page.tsx`
- `src/app/(admin)/admin/pipeline/page.tsx`
- `src/app/(admin)/admin/postventa/page.tsx`
- `src/app/(admin)/admin/seguimiento/page.tsx`
- `src/app/(admin)/admin/analytics/page.tsx`
- `src/app/(admin)/admin/configuracion/page.tsx`

## 8. Cómo usar este documento
Antes de proponer cambios en AppVentas, leer esta guía y después comprobar el código actual de los archivos involucrados. Este documento es un mapa de contexto, no sustituye revisar la rama/commit vigente: debe actualizarse cuando cambien modelos, rutas o reglas comerciales.


## 9. Profundización del módulo de carga de costos y precios (2 de diciembre de 2026)

### Dónde se encuentra y cómo se usa

La pantalla está integrada en la edición de cada producto: `/admin/productos/[id]/editar`. En esa misma pantalla conviven tres bloques que guardan información por separado:

1. **Variantes:** cada variante tiene nombre, SKU, precio y stock. Al guardar el formulario principal, la página envía cada variante a `PUT /api/variantes/[id]` o `POST /api/variantes`. El campo precio se escribe directamente en `product_variants.price`.
2. **Fabricante:** bloque independiente `FabricantePanel`.
3. **Precio inteligente:** bloque independiente `PricingPanel`, debajo del formulario principal. No forma parte del submit del formulario de edición.

### Flujo real de Precio inteligente

1. Al montar, consulta `GET /api/precio-config` para traer márgenes y recargos, y `GET /api/productos/[id]/precio` para recuperar costo, precios por segmento, banderas manuales e historial.
2. El administrador ingresa un único costo para el producto.
3. Para cada segmento calcula automáticamente: `costo × (1 + recargo/100)`. Los porcentajes globales se configuran en Configuración general → Márgenes de precio.
4. Se puede pasar cada segmento a edición manual, volver a automático o elegir un redondeo sugerido. Los redondeos disponibles elevan el precio al siguiente múltiplo de $10, $50, $100 o $500.
5. Muestra una rentabilidad calculada como `(precio - costo) / precio × 100`, que es margen sobre venta, aunque la regla de sugerencia es un recargo sobre costo.
6. Muestra precios minoristas teóricos por medio de pago, calculados sobre el precio minorista efectivo.
7. Al pulsar Guardar precios, envía costo, tres precios, flags manuales y precios por medio de pago a `POST /api/productos/[id]/precio`. Ese endpoint hace upsert exclusivamente en `product_pricing` y agrega historial para costo y los tres precios por segmento.

**Consecuencia:** el botón Guardar precios del panel no modifica `product_variants.price`. Para modificar el precio publicado hay que editar el precio de la variante o ejecutar una de las acciones de sincronización masiva. El guardado de la ficha de costos y el guardado de variantes son independientes.

### Configuración global

En `/admin/configuracion`, el bloque “Márgenes de precio” guarda en `catalog_config` con clave `pricing_config`:
- Recargos sobre costo: minorista, mayorista y distribuidor (defaults 45%, 25% y 15%; rango de UI 1–80%).
- Recargos por medio de pago: efectivo, transferencia, débito, crédito 1/3/6 cuotas, MercadoPago y e-cheq.

Cambiar estos porcentajes no recalcula automáticamente todos los productos guardados ni los precios de las variantes. Afecta las sugerencias que se calculen después y los cálculos del cotizador que consultan la configuración.

En el mismo apartado de configuración existe “Modo de la tienda”: activa un flag global `modoMayorista` y configura un pedido mínimo monetario. Ese flag de presentación no equivale por sí solo a un motor de precios separado por cliente. La sincronización de precios a variantes sigue siendo una operación distinta.

### Riesgos adicionales observados en la implementación

- El costo y los precios por segmento están a nivel producto, pero el precio de venta publicado está a nivel variante. No hay costo individual por variante en este panel.
- El panel no verifica `res.ok` en la respuesta del POST antes de mostrar el estado “Precios guardados”; un error HTTP podría no comunicarse correctamente en pantalla.
- La configuración global permite guardar porcentajes, pero no hay recálculo automático de fichas existentes al cambiarla.
- Los precios por medio de pago se calculan desde el precio minorista efectivo, pero no son los precios que la tienda pública usa como precio base de la variante.
- El formulario principal de edición de producto y el panel de precios son independientes. Guardar uno no guarda el otro.
- Las acciones masivas `aplicar-mayorista` y `recalcular-minorista` escriben en todas las variantes vinculadas al producto, sin distinguir variante, y pueden reemplazar precios que se hayan ajustado manualmente en la edición del producto.
- `recalcular-minorista` calcula el precio minorista desde el mayorista y lo copia a las variantes. No usa el precio minorista manual de cada ficha como origen.
- `aplicar-mayorista` copia el mayorista de producto a todas las variantes, por lo que puede hacer que variantes que tenían precios diferentes pasen a tener el mismo precio.
- La API `POST /api/productos/[id]/precio` registra historial de costo y precios por segmento, pero no se observó validación de negocio para impedir costos/precios negativos o inconsistentes en el servidor.

### Regla de seguridad recomendada antes de modificar código

No ejecutar ni automatizar las dos acciones masivas actuales hasta definir explícitamente la fuente de verdad y el comportamiento por variante. El cambio de arquitectura debería preservar simultáneamente:
- costo y precios por canal;
- precio propio de cada variante cuando corresponda;
- precio minorista visible para público minorista;
- precio mayorista visible solo para clientes mayoristas autorizados;
- catálogo y cotizador coherentes con el mismo resolvedor de precios.

Esta profundización se basa en lectura estática de los archivos `PricingPanel.tsx`, `productos/[id]/editar/page.tsx`, `configuracion/page.tsx`, `precio-config/route.ts`, `productos/[id]/precio/route.ts`, `productos/recalcular-minorista/route.ts`, `productos/aplicar-mayorista/route.ts`, `pricing.service.ts` y `cotizador.service.ts`. No se ejecutaron acciones en la base productiva ni se alteraron precios.


## 10. Segunda pasada de auditoría: seguridad de APIs y ciclo de órdenes (2 de diciembre de 2026)

Esta sección agrega verificaciones puntuales realizadas sobre el código disponible en la rama por defecto al momento de esta pasada. No se ejecutaron pruebas ni operaciones contra la base productiva.

### Hallazgos confirmados

#### P0 — Endpoint de costos sin autenticación
- GET /api/productos/[id]/precio no llama a isAdmin(), isAuth() ni otro control de sesión.
- Devuelve product_pricing completo y hasta 20 registros de price_history.
- La respuesta incluye costo, precios minorista/mayorista/distribuidor, flags manuales y cambios históricos.
- El POST sí exige administrador, pero eso no protege la lectura.
- Acción requerida: exigir rol administrador en GET y responder 401/403 antes de consultar la tabla. No exponer costo a clientes ni visitantes.

#### P0 — Stock mayorista no validado al crear la orden
- En POST /api/ordenes, la validación variant.stock < item.quantity se ejecuta solamente cuando !esMayorista.
- El canal mayorista omite esa comprobación, aunque el webhook de pago descuenta stock para todas las órdenes aprobadas.
- Riesgo: una orden mayorista puede crearse por una cantidad superior al stock disponible; si el pago se aprueba, el webhook intenta descontar y lanza INSUFFICIENT_STOCK, revirtiendo su transacción. Esto puede dejar un pago acreditado sin que la orden quede procesada.
- Acción requerida: validar stock también para mayoristas y definir reserva/liberación de stock durante el ciclo de pago para evitar ventas concurrentes.

#### P1 — Mínimo mayorista de 10 unidades mixtas no aplicado en backend
- El endpoint consolida renglones repetidos por variante y calcula totalQty.
- No se encontró una condición que rechace pedidos mayoristas con menos de 10 unidades.
- La regla acordada es 10 unidades totales, combinando productos y variantes.
- Acción requerida: validar totalQty >= 10 cuando canal === "mayorista", después de consolidar renglones y antes de crear la orden. No confiar en la interfaz.

#### P1 — No hay reserva de stock al crear una orden web
- La creación de la orden consulta stock antes de abrir la transacción que crea la orden, pero no decrementa ni reserva unidades.
- El descuento se intenta al aprobar el pago en el webhook mediante UPDATE condicional (stock >= quantity), dentro de una transacción.
- El UPDATE condicional evita stock negativo, pero no garantiza disponibilidad para el comprador que ya pagó.
- Acción requerida: implementar una reserva con vencimiento/idempotencia al crear la orden y liberar al cancelar/expirar; o definir un mecanismo equivalente que impida cobrar órdenes que ya no pueden cumplirse.

#### P1 — Precio operativo y ficha de precios siguen desacoplados
- GET /api/productos/[id]/precio sirve el panel administrativo, pero el POST actualiza solamente product_pricing.
- POST /api/productos/aplicar-mayorista copia precio_mayorista a todas las variantes.
- POST /api/productos/recalcular-minorista calcula minorista desde mayorista y copia el resultado a todas las variantes.
- Ambas acciones requieren administrador, pero pueden destruir diferencias de precio por variante y cambiar el precio que ve la tienda.
- Acción requerida: mantener estas acciones deshabilitadas operativamente hasta que exista una resolución única de precios por canal y variante, con vista previa, confirmación y registro de auditoría.

### Controles positivos verificados

- POST /api/productos/[id]/precio, los cambios de configuración de precios y las dos acciones masivas revisadas sí verifican rol administrador.
- middleware.ts protege las páginas /admin/* y el portal /portal/*; las APIs no quedan protegidas automáticamente por ese middleware y deben revisarse individualmente.
- El webhook de Mercado Pago valida firma HMAC (falla cerrado en producción si falta MP_WEBHOOK_SECRET), consulta el pago a Mercado Pago, comprueba ARS e importe para pagos aprobados y serializa el procesamiento por orden con bloqueo de fila.
- El webhook descuenta stock con una actualización condicional dentro de una transacción y evita stock negativo. Esto no sustituye la reserva previa, por el riesgo descrito arriba.
- package.json define scripts test (Vitest), smoke (config separada) y build; esta pasada no ejecutó esos comandos.

### Alcance pendiente para declarar la auditoría integral completa

1. Inventario sistemático de los 154 route handlers: autenticación, autorización por rol/propiedad, validación Zod, rate limiting, exposición de datos y tratamiento de errores.
2. Revisión de webhooks e integraciones externas (WhatsApp/Meta, Resend, Cloudinary, scraping, cron y proveedores IA), incluidos secretos, autenticación, reintentos y límites.
3. Revisión de privacidad y protección de datos personales en prospectos, clientes, conversaciones, analytics y memoria de agentes.
4. Revisión de SQL raw, ensureSchema, migraciones, índices, constraints y compatibilidad con Neon/pooler.
5. Ejecución de tests, lint, typecheck y build en un entorno controlado; pruebas de integración para concurrencia de stock, cupones, pagos, referidos y permisos.
6. Auditoría visual y funcional de tienda, checkout, portal mayorista y administración en escritorio y móvil.
7. Revisión de configuración de Vercel, variables de entorno, cron schedules y estado real de despliegues, sin revelar ni copiar secretos.

Estado: auditoría ampliada, no integral cerrada. Los hallazgos P0/P1 anteriores deben resolverse antes de considerar confiables los flujos de precios y checkout. No se modificó código de aplicación, no se alteró la base de datos y no se hizo deploy.


## 11. Tercera pasada: webhooks, cron y portal mayorista (2 de diciembre de 2026)

Alcance: lectura estática de los route handlers de WhatsApp, crons y portal mayorista, más sus servicios directos. No se ejecutaron requests ni se enviaron mensajes.

### P0 — Webhook entrante de WhatsApp sin validación de firma
Archivo: src/app/api/whatsapp/webhook/route.ts
- GET valida el verify token de Meta para el handshake.
- POST procesa el body recibido sin validar X-Hub-Signature-256 contra el app secret de Meta.
- La verificación del GET no autentica las llamadas POST posteriores.
- El POST puede procesar mensajes y disparar respuestas salientes, transcripción de audio, alertas Telegram y recordatorios.
- Riesgo: un tercero podría falsificar eventos entrantes y provocar actividad del bot, spam saliente o contaminación de conversaciones.
- Acción: verificar HMAC-SHA256 sobre el body crudo con el secreto de la app Meta, comparación timing-safe y rechazo 401 ante firma ausente/inválida. Agregar pruebas para firma válida, inválida, ausente y body alterado.

### P0 — Cron del Jefe sin autenticación
Archivo: src/app/api/cron/jefe/route.ts
- GET no recibe request ni verifica CRON_SECRET.
- Ejecuta generación/persistencia del resumen del Jefe y puede enviar reporte por Telegram.
- Riesgo: endpoint invocable públicamente, con consumo de recursos/IA y efectos externos repetibles.
- Acción: exigir Authorization Bearer CRON_SECRET y fallar cerrado si no está configurado en todos los entornos desplegados.

### P1 — Cron de WhatsApp pendientes permite ejecución si falta el secreto
Archivo: src/app/api/cron/whatsapp-pendientes/route.ts
- Si CRON_SECRET está definido, compara Authorization; si no está definido, continúa sin autenticación, incluso sin distinguir producción.
- Acción: adoptar política fail-closed consistente con agentes y exigir secreto siempre.

### P1 — Varios crons fallan abiertos fuera de producción
Archivos: briefing, carritos-abandonados, suscripciones y cupones-reservas.
- Si CRON_SECRET falta en producción, devuelven 503.
- Si falta fuera de producción, permiten ejecutar la tarea sin autenticación.
- Esto puede ser intencional para desarrollo local, pero debe controlarse por entorno y nunca habilitarse en previews accesibles públicamente.
- Acción: exigir secreto en todos los entornos remotos; permitir bypass solo bajo condición explícita de desarrollo local.

### P1 — Portal: repetición de pedidos no reutiliza el flujo de checkout
Archivo: src/app/api/portal/pedidos/route.ts
- GET filtra pedidos por guestEmail igual al email de la sesión mayorista.
- POST comprueba que el pedido original pertenece al email de la sesión.
- Crea una nueva orden directamente con product_variants.price, sin reutilizar POST /api/ordenes.
- No valida stock disponible, mínimo mayorista de 10 unidades, precio mayorista vigente desde product_pricing, estado/actividad de las variantes, ni reserva de stock.
- No crea preferencia de pago ni valida condiciones de entrega; genera una orden que parece lista para preparación.
- Riesgo: repetir pedidos puede generar órdenes sin disponibilidad y con precio/canal incorrectos.
- Acción: extraer un servicio común de creación de órdenes que aplique resolución de precio por canal, stock, mínimo de compra, condiciones comerciales y estado de pago; usarlo tanto en checkout como en repetición.

### P1 — Login/registro mayorista sin limitación de intentos visible
Archivos: src/app/api/portal/login/route.ts y registro/route.ts; servicio clientes.service.ts.
- Login recibe JSON directamente, consulta por email y verifica contraseña; no se encontró rate limiting ni demora progresiva en este flujo.
- Registro valida email con regex simple y contraseña mínima de 6 caracteres en el servicio, pero no se encontró rate limiting, schema Zod de payload ni límites de longitud para nombre/empresa/teléfono.
- La respuesta de login usa mensaje genérico para credenciales incorrectas, punto positivo.
- Acción: rate limit por IP + email normalizado, límites de tamaño, schema validado y contraseña con política más robusta. Mantener aprobación manual para habilitar la cuenta.

### P1 — Cron de carrito y reposición: envío y marcado no atómicos
Archivos: cron/carritos-abandonados y cron/suscripciones.
- Ambos consultan filas elegibles, envían email y después actualizan estado/fecha.
- No se observó claim/lock transaccional previo al envío ni una clave de idempotencia por evento.
- Dos ejecuciones simultáneas pueden seleccionar la misma fila y enviar mensajes duplicados antes de marcarla.
- Acción: reclamar filas atómicamente con estado intermedio/lease o SKIP LOCKED, registrar idempotency key y marcar resultado; reintentar fallos sin duplicar envíos exitosos.

### Controles positivos verificados
- Portal middleware exige cookie de cliente y rol cliente para páginas no públicas.
- GET de pedidos requiere sesión y filtra por email; POST de repetición comprueba propiedad del pedido original.
- El registro mayorista crea cuentas pendientes; el servicio no habilita automáticamente la cuenta.
- Las APIs de ventas y pipeline revisadas exigen isAdmin().
- Cron de agentes y los crons briefing/carritos/suscripciones/cupones-reservas verifican Bearer CRON_SECRET cuando está configurado; los casos sin secreto se detallan arriba.

### Estado de esta pasada
Se agregan 7 hallazgos concretos de seguridad/operación (2 P0 y 5 P1). El inventario global de 154 route handlers sigue pendiente; esta muestra no permite afirmar que las demás APIs estén protegidas o desprotegidas.
