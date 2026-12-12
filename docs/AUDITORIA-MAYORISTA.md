# Auditoría funcional y plan de adecuación — AppVentas mayorista

## Decisión de producto

**AppVentas se desarrolla prioritariamente como plataforma de venta mayorista B2B.** El canal minorista queda fuera del alcance comprometido de esta etapa. Se conserva lo que ya exista y no se elimina ni reescribe sin necesidad, pero no se le asignan nuevas prioridades salvo que una dependencia técnica lo requiera.

El criterio rector es que un comercio pueda comprar de forma simple y que el equipo pueda procesar el pedido de punta a punta: tomarlo, confirmar disponibilidad, prepararlo, liquidar el total definitivo, cobrarlo, despacharlo y hacer seguimiento.

## Flujo mayorista objetivo

1. **Catálogo y condiciones comerciales:** catálogo para clientes habilitados, listas/precios aplicables, promociones y condiciones claramente identificadas.
2. **Toma del pedido:** el cliente compra desde el portal o un vendedor carga el pedido en su nombre. Se registra cliente, vendedor/comisionista si corresponde, cantidades, precios de referencia, fecha y canal.
3. **Recepción y notificación:** el pedido aparece en una bandeja de pendientes y el equipo recibe una alerta inequívoca de pedido nuevo pendiente de procesar.
4. **Preparación en depósito:** depósito inicia preparación, informa cantidades preparadas, faltantes y reemplazos autorizados. No administra dinero ni confirma pagos.
5. **Liquidación:** al cerrar la preparación, el sistema calcula el total definitivo con cantidades efectivamente preparadas y precios/condiciones válidos.
6. **Cobranza:** se comunica al cliente el total final y los datos de pago. El pago queda pendiente hasta su confirmación por un usuario autorizado o conciliación automática confiable.
7. **Despacho:** solo se habilita cuando la preparación está cerrada y se cumple la condición de pago o crédito autorizado. Se registra responsable, fecha, bultos, etiqueta/remito y transporte.
8. **Seguimiento y postventa:** cliente y vendedor consultan estado e historial; incidencias, devoluciones y cancelaciones conservan trazabilidad.

## Estados mayoristas que el sistema debe representar

Adaptar los nombres al modelo actual para evitar migraciones innecesarias, pero cubrir inequívocamente estos hitos:

- RECIBIDO: ingresó y espera procesamiento.
- EN_PREPARACION: depósito comenzó.
- PREPARADO: cantidades confirmadas y preparación cerrada.
- PENDIENTE_DE_COBRO: total definitivo informado; falta acreditar/confirmar pago.
- PAGADO: pago confirmado o condición de crédito aprobada.
- LISTO_PARA_DESPACHO: cumple preparación y regla comercial de liberación.
- DESPACHADO: salida física registrada una sola vez.
- ENTREGADO: entrega confirmada, si se utiliza seguimiento.
- CANCELADO / INCIDENCIA: salidas controladas con motivo.

Las transiciones deben estar centralizadas, validadas en servidor y limitadas por rol. No permitir cambios arbitrarios desde endpoints genéricos.

## Hallazgos de auditoría estática que afectan al mayorista

### P0 — Bloqueantes operativos

1. **Candado de despacho incompleto**
   - Archivos observados: src/lib/services/deposito.service.ts y src/app/api/deposito/[orderId]/route.ts.
   - El método de despacho observado actualiza el estado sin comprobar suficientemente preparación cerrada y condición de cobro.
   - Corrección: validar preparación, pago/crédito, estado permitido y ausencia de despacho previo dentro de una transacción.

2. **Confirmación de pago mayorista**
   - El circuito debe incluir total definitivo, aviso al cliente, registro y confirmación del pago, con auditoría del operador.
   - Separar pedido recibido, preparado, pendiente de cobro y pagado. Depósito no puede marcar pagos.

3. **Control de cantidades**
   - Archivo observado: src/lib/services/deposito.service.ts.
   - La actualización de ítems no valida suficientemente pertenencia del ítem al pedido ni limita la cantidad preparada a la solicitada.
   - Corrección: validar pertenencia, límites, faltantes/reemplazos y concurrencia en servidor.

4. **Stock mayorista**
   - Archivo observado: src/app/api/ordenes/route.ts.
   - El canal mayorista evita una validación de stock aplicada al minorista; el flujo de transferencia externa no tiene demostrado un descuento/reserva equivalente al webhook de Mercado Pago.
   - Corrección: definir política explícita de reserva/descuento (al aceptar, iniciar o cerrar preparación), liberar al cancelar y proteger contra ventas concurrentes. Evitar doble descuento.

### P1 — Integridad y control

5. **Máquina de estados y permisos**
   - Archivo observado: src/app/api/ordenes/[id]/route.ts.
   - El PATCH administrativo permite cambios amplios de estado.
   - Corrección: transiciones permitidas por rol y etapa, validación server-side y motivo para excepciones.

6. **Auditoría de operaciones**
   - Registrar actor, acción, fecha, estado anterior/nuevo, cantidades, importes, medio y referencia de pago, motivo de cancelación/ajuste y despacho.

7. **Notificaciones accionables**
   - Distinguir pedidos nuevos pendientes de preparación, preparados pendientes de cobro y listos para despacho.
   - Incluir destinatario, reintentos y registro de entrega/error; no depender de una notificación aislada.

8. **Pedido repetido**
   - Archivo observado: src/app/api/portal/pedidos/route.ts.
   - Verificar que repetir un pedido cree una nueva orden vinculada al cliente y respete listas/precios/stock y el circuito mayorista completo.

### P2 — Robustez y operación

9. **Webhook Mercado Pago**
   - Archivo observado: src/app/api/pagos/webhook/route.ts.
   - Se observaron respuestas de recepción incluso ante errores inesperados.
   - Corrección: persistir eventos, aplicar idempotencia, conciliación y política de reintentos alineada con el contrato vigente del proveedor.

10. **Datos y migraciones**
    - Evitar que el esquema o las migraciones oculten errores parciales. Mantener consistencia ante fallos en cambios de estado, preparación, cobros y stock.

11. **Reportes mayoristas**
    - Reportes mínimos: pedidos por estado, ventas por cliente, vendedor/comisionista y producto, faltantes, cobros pendientes, deuda/saldo si existe crédito, preparación y despachos.

## Reglas comerciales a confirmar antes de codificar

- ¿Todos los pedidos se pagan antes del despacho o hay clientes con cuenta corriente/crédito autorizado?
- ¿Cuándo se reserva el stock: al ingresar, iniciar preparación o cerrar preparación?
- ¿Quién confirma transferencias y qué evidencia exige?
- ¿Se permiten reemplazos? ¿Quién los autoriza: depósito, vendedor o cliente?
- ¿Qué modalidades de entrega existen: retiro, transporte propio, expreso u otras?
- ¿Los precios quedan congelados al ingresar el pedido o se recalculan al preparar?

Hasta confirmar cada regla, no asumir crédito ni liberar despacho automáticamente.

## Plan de ejecución

### Etapa 1 — Cerrar el circuito mayorista (prioridad máxima)
- Estados y transiciones mayoristas.
- Preparación con control de cantidades, faltantes y total definitivo.
- Pendiente de cobro y confirmación auditada.
- Bloqueo de despacho sin preparación, pago o crédito autorizado.
- Transacciones e idempotencia para preparación, cobro, stock y despacho.

### Etapa 2 — Operación diaria
- Bandejas: pedidos nuevos, en preparación, pendientes de cobro y listos para despacho.
- Alertas diferenciadas por etapa y responsable.
- WhatsApp con total definitivo y datos de pago.
- Etiquetas/remito y seguimiento del despacho.
- Portal del cliente con estado e historial.

### Etapa 3 — Herramientas comerciales mayoristas
- Clientes, listas de precios, vendedores/comisionistas, condiciones de pago y crédito si se aprueba.
- Reportes de venta, margen, cobranza, deuda y rendimiento comercial.
- Catálogos PDF vinculados a listas y vigencia de precios.
- Pruebas de permisos, seguridad, recuperación y conciliación.

## Alcance minorista

El minorista queda **fuera de la prioridad y del alcance de entrega de esta etapa**. No invertir trabajo nuevo en optimizar checkout minorista, carrito B2C o automatizaciones de consumidor final. Mantener compatibilidad con lo existente cuando sea necesario, pero no permitir que sus necesidades condicionen o compliquen el flujo mayorista.

## Criterios de aceptación obligatorios

- Un pedido mayorista nuevo aparece en una bandeja de pendientes y genera una notificación inequívoca.
- Depósito prepara y registra faltantes sin poder confirmar cobros.
- El total definitivo coincide con cantidades preparadas y precios aplicables.
- No se despacha un pedido no preparado, no pagado ni cubierto por crédito autorizado.
- No se prepara un ítem ajeno al pedido ni se exceden cantidades sin autorización.
- Un pago, evento o despacho no puede aplicarse dos veces.
- Cancelaciones liberan reservas según la política definida.
- Pedidos concurrentes no comprometen la misma unidad disponible.
- Cada cambio crítico registra actor, fecha, acción y valores anteriores/nuevos.
- El cliente consulta estado y detalle del pedido.
- Las pruebas automatizadas cubren el flujo normal y los intentos de saltar controles.

## Protocolo de trabajo

- No reescribir ni eliminar funcionalidades existentes sin justificarlo.
- Revisar código y pruebas actuales antes de modificar.
- Trabajar por cambios pequeños y revisables, preferentemente mediante PR.
- Ejecutar typecheck, lint, tests y build aplicables; informar resultados reales.
- Cada PR informa archivos, riesgo cubierto, migraciones, pruebas y criterios de aceptación.
- No marcar una tarea como terminada sin verificar comportamiento en código y pruebas.


## Reglas comerciales confirmadas

Estas reglas fueron definidas por el usuario y prevalecen sobre cualquier supuesto anterior:

1. **Modalidad de cobro por cliente:** puede ser pago anticipado o cuenta corriente.
2. **Cuenta corriente:** combina límite máximo de deuda y plazo de pago configurable por cliente. Debe mostrar saldo utilizado, crédito disponible, cargos, vencimientos, cobros parciales y deuda vencida. No asignar límites ni plazos arbitrarios. Las excepciones al crédito requieren rol autorizado, motivo y auditoría.
3. **Reserva de stock:** no reservar al ingresar el pedido. Reservar de forma atómica cuando depósito inicia la preparación. Liberar la reserva al cancelar y convertirla en salida definitiva al despachar, sin doble descuento.
4. **Precio:** congelar el precio unitario al confirmar/crear el pedido. Si la lista cambia después, el pedido conserva ese precio. Al cerrar preparación, recalcular el total usando cantidades efectivamente preparadas y precios unitarios congelados, salvo ajuste explícito autorizado y auditado.

### Implicaciones para el despacho

- Pago anticipado: exigir pago confirmado antes de liberar despacho.
- Cuenta corriente: permitir despacho solo si el crédito está habilitado y se cumplen límite y política de vencimientos/mora.
- La regla de mora y bloqueo debe ser configurable; no inventar tolerancias predeterminadas.

### Tareas de implementación

- Issue #30: circuito operativo mayorista, preparación, reservas, precios congelados, validación de pago/crédito y despacho.
- Issue #31: cuenta corriente, límite, vencimientos, pagos parciales, ledger y cobranza.
