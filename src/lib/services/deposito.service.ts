import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

// Depósito: preparación y despacho de pedidos. Las reglas críticas se validan
// en servidor; la interfaz nunca es la autoridad para cantidades ni estados.

export interface PedidoResumen {
  order_id: string;
  cliente: string;
  ciudad: string | null;
  total: number;
  items: number;
  creado: string;
  estado: string;
  armador: string | null;
  despachado_en?: string | null;
}

export async function pedidosParaArmar(filtro: "activos" | "despachados" | "todos" = "activos"): Promise<PedidoResumen[]> {
  await ensureSchema("deposito", "ordenes");
  const where =
    filtro === "despachados" ? "pp.estado = 'despachado'"
    : filtro === "todos" ? "TRUE"
    : "COALESCE(pp.estado, '') <> 'despachado'";
  const orden = filtro === "despachados" ? "pp.despachado_en DESC" : 'o."createdAt" DESC';
  const rows: any[] = await (prisma as any).$queryRawUnsafe(`
    SELECT o.id AS order_id, o."shippingAddress" AS dir, o.total::float AS total, o."createdAt" AS creado,
           COALESCE(pp.estado, 'para_armar') AS estado, pp.armador, pp.despachado_en,
           (SELECT COUNT(*)::int FROM order_items oi WHERE oi."orderId" = o.id) AS items
    FROM orders o
    LEFT JOIN pedido_preparacion pp ON pp.order_id = o.id
    WHERE ${where}
    ORDER BY ${orden}
    LIMIT 100
  `);
  return rows.map((r) => ({
    order_id: r.order_id,
    cliente: r.dir?.fullName ?? "Cliente",
    ciudad: r.dir?.city ?? null,
    total: Number(r.total),
    items: Number(r.items),
    creado: r.creado,
    estado: r.estado,
    armador: r.armador ?? null,
    despachado_en: r.despachado_en ?? null,
  }));
}

export interface ItemPrep {
  order_item_id: string;
  producto: string;
  variante: string | null;
  pedido: number;
  controlado: number;
  faltante: number;
}

export interface Preparacion {
  order_id: string;
  estado: string;
  armador: string | null;
  cliente: string;
  direccion: any;
  email: string | null;
  notas: string | null;
  items: ItemPrep[];
  completo: boolean;
  hayFaltante: boolean;
  liquidacion?: { subtotal: number; envio: number; total: number; moneda: string; estado: string } | null;
}

export async function iniciarPreparacion(orderId: string, armador: string): Promise<void> {
  await ensureSchema("clientes", "deposito", "ordenes");
  await prisma.$transaction(async (tx) => {
    const orders: any[] = await tx.$queryRawUnsafe(
      'SELECT id, status, channel, "guestEmail" FROM orders WHERE id = $1 FOR UPDATE',
      orderId
    );
    if (!orders.length) throw new Error("Pedido no encontrado");
    if (["CANCELLED", "REFUNDED", "SHIPPED", "DELIVERED"].includes(orders[0].status)) {
      throw new Error("No se puede iniciar la preparación de un pedido cancelado o finalizado");
    }

    let channel = orders[0].channel as string | null;
    // Compatibilidad: reconocer órdenes mayoristas anteriores a la columna channel.
    if (!channel && orders[0].guestEmail) {
      const clients: any[] = await tx.$queryRawUnsafe(
        "SELECT id FROM clientes_mayoristas WHERE lower(email) = lower($1) AND aprobado = TRUE AND activo = TRUE LIMIT 1",
        orders[0].guestEmail
      );
      if (clients.length) {
        channel = "mayorista";
        await tx.$executeRawUnsafe("UPDATE orders SET channel = 'mayorista' WHERE id = $1", orderId);
      }
    }

    const existing: any[] = await tx.$queryRawUnsafe(
      "SELECT estado FROM pedido_preparacion WHERE order_id = $1 FOR UPDATE",
      orderId
    );
    if (["listo", "con_faltante", "despachado"].includes(existing[0]?.estado)) {
      throw new Error("La preparación ya fue cerrada; no se puede reabrir");
    }

    await tx.$executeRawUnsafe(`
      INSERT INTO pedido_preparacion (order_id, estado, armador, iniciado_en, updated_at)
      VALUES ($1, 'armando', $2, now(), now())
      ON CONFLICT (order_id) DO UPDATE
      SET estado = 'armando', armador = COALESCE(pedido_preparacion.armador, $2), updated_at = now()
    `, orderId, armador || null);

    const items: any[] = await tx.$queryRawUnsafe(`
      SELECT oi.id, oi."variantId" AS variant_id, oi.quantity, pv.stock
      FROM order_items oi
      JOIN product_variants pv ON pv.id = oi."variantId"
      WHERE oi."orderId" = $1
      ORDER BY pv.id, oi.id
      FOR UPDATE OF pv, oi
    `, orderId);
    if (!items.length) throw new Error("El pedido no tiene artículos");

    const existingReservations: any[] = await tx.$queryRawUnsafe(
      "SELECT order_item_id FROM stock_reservations WHERE order_id = $1",
      orderId
    );
    const reservationsAlreadyCreated = existingReservations.length > 0;

    for (const item of items) {
      let reservedQty = 0;
      if (channel === "mayorista") {
        if (reservationsAlreadyCreated) {
          const saved: any[] = await tx.$queryRawUnsafe(
            "SELECT reserved_qty, status FROM stock_reservations WHERE order_item_id = $1 AND order_id = $2",
            item.id, orderId
          );
          if (!saved.length || saved[0].status !== "RESERVED") {
            throw new Error("La reserva de stock de este pedido no está activa; requiere revisión administrativa");
          }
          reservedQty = Number(saved[0].reserved_qty);
        } else {
          const held: any[] = await tx.$queryRawUnsafe(
            "SELECT COALESCE(SUM(reserved_qty), 0)::int AS qty FROM stock_reservations WHERE variant_id = $1 AND status = 'RESERVED'",
            item.variant_id
          );
          const available = Math.max(0, Number(item.stock) - Number(held[0]?.qty ?? 0));
          reservedQty = Math.min(Number(item.quantity), available);
          await tx.$executeRawUnsafe(`
            INSERT INTO stock_reservations
              (order_item_id, order_id, variant_id, reserved_qty, status, created_at, updated_at)
            VALUES ($1, $2, $3, $4, 'RESERVED', now(), now())
          `, item.id, orderId, item.variant_id, reservedQty);
        }
      }

      await tx.$executeRawUnsafe(`
        INSERT INTO pedido_preparacion_item (order_item_id, order_id, controlado, faltante, updated_at)
        VALUES ($1, $2, 0, $3, now())
        ON CONFLICT (order_item_id) DO NOTHING
      `, item.id, orderId, channel === "mayorista" ? Number(item.quantity) - reservedQty : 0);
    }
  });
}

export async function getPreparacion(orderId: string): Promise<Preparacion | null> {
  await ensureSchema("deposito", "ordenes");
  const ord = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: { include: { product: { select: { name: true } }, variant: { select: { name: true } } } } },
  });
  if (!ord) return null;
  const prep: any[] = await (prisma as any).$queryRawUnsafe(
    "SELECT estado, armador FROM pedido_preparacion WHERE order_id = $1", orderId
  );
  const controles: any[] = await (prisma as any).$queryRawUnsafe(
    "SELECT order_item_id, controlado, faltante FROM pedido_preparacion_item WHERE order_id = $1", orderId
  );
  const cMap = new Map(controles.map((c) => [c.order_item_id, c]));

  const items: ItemPrep[] = ord.items.map((i) => {
    const c: any = cMap.get(i.id);
    return {
      order_item_id: i.id,
      producto: i.product?.name ?? "Producto",
      variante: i.variant?.name ?? null,
      pedido: i.quantity,
      controlado: Number(c?.controlado ?? 0),
      faltante: Number(c?.faltante ?? 0),
    };
  });
  const completo = items.every((i) => i.controlado + i.faltante === i.pedido);
  const hayFaltante = items.some((i) => i.faltante > 0);
  const dir: any = ord.shippingAddress ?? {};
  const liquidaciones: any[] = await (prisma as any).$queryRawUnsafe(
    "SELECT subtotal::float, shipping_cost::float AS envio, total::float, currency AS moneda, status AS estado FROM wholesale_order_settlements WHERE order_id = $1",
    orderId
  );

  return {
    order_id: ord.id,
    estado: prep[0]?.estado ?? "para_armar",
    armador: prep[0]?.armador ?? null,
    cliente: dir.fullName ?? "Cliente",
    direccion: dir,
    email: ord.guestEmail ?? null,
    notas: ord.notes ?? null,
    items,
    completo,
    hayFaltante,
    liquidacion: liquidaciones[0] ? {
      subtotal: Number(liquidaciones[0].subtotal),
      envio: Number(liquidaciones[0].envio),
      total: Number(liquidaciones[0].total),
      moneda: liquidaciones[0].moneda,
      estado: liquidaciones[0].estado,
    } : null,
  };
}

export async function actualizarItem(
  orderId: string,
  orderItemId: string,
  controlado: number,
  faltante: number
): Promise<void> {
  await ensureSchema("deposito", "ordenes");
  if (!Number.isSafeInteger(controlado) || !Number.isSafeInteger(faltante) || controlado < 0 || faltante < 0) {
    throw new Error("Las cantidades deben ser números enteros no negativos");
  }

  await prisma.$transaction(async (tx) => {
    const prep: any[] = await tx.$queryRawUnsafe(
      "SELECT estado FROM pedido_preparacion WHERE order_id = $1 FOR UPDATE",
      orderId
    );
    if (!prep.length) throw new Error("Primero debés iniciar la preparación");
    if (prep[0].estado !== "armando") throw new Error("La preparación no está abierta");

    const rows: any[] = await tx.$queryRawUnsafe(
      'SELECT oi.id, oi.quantity, o.channel FROM order_items oi JOIN orders o ON o.id = oi."orderId" WHERE oi.id = $1 AND oi."orderId" = $2 FOR UPDATE OF oi',
      orderItemId,
      orderId
    );
    if (!rows.length) throw new Error("El artículo no pertenece a este pedido");
    const cantidadPedida = Number(rows[0].quantity);
    if (controlado + faltante !== cantidadPedida) {
      throw new Error("La cantidad controlada más la faltante debe coincidir exactamente con la cantidad pedida");
    }

    if (rows[0].channel === "mayorista") {
      const reservation: any[] = await tx.$queryRawUnsafe(
        "SELECT reserved_qty, status FROM stock_reservations WHERE order_item_id = $1 AND order_id = $2 FOR UPDATE",
        orderItemId, orderId
      );
      if (!reservation.length || reservation[0].status !== "RESERVED") {
        throw new Error("La reserva de stock no está activa para este artículo");
      }
      if (controlado > Number(reservation[0].reserved_qty)) {
        throw new Error("No se puede preparar más cantidad que la reservada; revisá el faltante o solicitá autorización");
      }
    }

    await tx.$executeRawUnsafe(`
      INSERT INTO pedido_preparacion_item (order_item_id, order_id, controlado, faltante, updated_at)
      VALUES ($1, $2, $3, $4, now())
      ON CONFLICT (order_item_id) DO UPDATE
      SET controlado = $3, faltante = $4, updated_at = now()
      WHERE pedido_preparacion_item.order_id = $2
    `, orderItemId, orderId, controlado, faltante);
  });
}

export async function cerrarPreparacion(orderId: string): Promise<{ ok: boolean; estado?: string; error?: string }> {
  await ensureSchema("deposito", "ordenes");
  return prisma.$transaction(async (tx) => {
    const orderRows: any[] = await tx.$queryRawUnsafe(
      'SELECT id, channel, "shippingCost" AS shipping_cost FROM orders WHERE id = $1 FOR UPDATE',
      orderId
    );
    if (!orderRows.length) return { ok: false, error: "Pedido no encontrado" };
    if (["CANCELLED", "REFUNDED", "SHIPPED", "DELIVERED"].includes(String((await tx.$queryRawUnsafe<any[]>("SELECT status FROM orders WHERE id = $1", orderId))[0]?.status))) {
      return { ok: false, error: "El pedido está cancelado o finalizado" };
    }
    const prep: any[] = await tx.$queryRawUnsafe(
      "SELECT estado FROM pedido_preparacion WHERE order_id = $1 FOR UPDATE",
      orderId
    );
    if (!prep.length) return { ok: false, error: "Primero debés iniciar la preparación" };
    if (prep[0].estado !== "armando") return { ok: false, error: "La preparación no está abierta" };

    const rows: any[] = await tx.$queryRawUnsafe(`
      SELECT oi.id, oi.quantity, COALESCE(pi.controlado, 0) AS controlado, COALESCE(pi.faltante, 0) AS faltante, o.channel
      FROM order_items oi
      JOIN orders o ON o.id = oi."orderId"
      LEFT JOIN pedido_preparacion_item pi ON pi.order_item_id = oi.id AND pi.order_id = oi."orderId"
      WHERE oi."orderId" = $1
      FOR UPDATE OF oi
    `, orderId);
    if (!rows.length) return { ok: false, error: "El pedido no tiene artículos para preparar" };

    const incompletos = rows.some((r) => Number(r.controlado) + Number(r.faltante) !== Number(r.quantity));
    const invalidos = rows.some((r) =>
      Number(r.controlado) < 0 || Number(r.faltante) < 0 ||
      Number(r.controlado) + Number(r.faltante) > Number(r.quantity)
    );
    if (invalidos) return { ok: false, error: "Hay cantidades inválidas en la preparación" };
    if (incompletos) return { ok: false, error: "Todavía hay ítems sin controlar. Completá cantidades preparadas y faltantes antes de cerrar." };

    if (rows[0].channel === "mayorista") {
      for (const item of rows) {
        const changed = await tx.$executeRawUnsafe(`
          UPDATE stock_reservations
          SET reserved_qty = $2,
              status = CASE WHEN $2 = 0 THEN 'RELEASED' ELSE 'RESERVED' END,
              released_at = CASE WHEN $2 = 0 THEN now() ELSE released_at END,
              updated_at = now()
          WHERE order_item_id = $1 AND order_id = $3 AND status = 'RESERVED'
        `, item.id, Number(item.controlado), orderId);
        if (changed !== 1) return { ok: false, error: "No se pudo ajustar la reserva de stock; requiere revisión" };
      }
    }

    const hayFaltante = rows.some((r) => Number(r.faltante) > 0);
    const estado = hayFaltante ? "con_faltante" : "listo";

    if (orderRows[0].channel === "mayorista") {
      const lineRows: any[] = await tx.$queryRawUnsafe(`
        SELECT oi.id AS order_item_id, oi."variantId" AS variant_id,
               oi."productId" AS product_id, oi."unitPrice"::numeric AS unit_price,
               oi.quantity AS quantity_ordered,
               COALESCE(pi.controlado, 0)::int AS quantity_prepared,
               COALESCE(pi.faltante, 0)::int AS quantity_missing,
               (COALESCE(pi.controlado, 0)::numeric * oi."unitPrice"::numeric) AS line_total
          FROM order_items oi
          LEFT JOIN pedido_preparacion_item pi
            ON pi.order_item_id = oi.id AND pi.order_id = oi."orderId"
         WHERE oi."orderId" = $1
         ORDER BY oi.id
      `, orderId);
      const subtotal = lineRows.reduce((sum, line) => sum + Number(line.line_total), 0);
      const roundedSubtotal = Math.round((subtotal + Number.EPSILON) * 100) / 100;
      const shippingCost = Number(orderRows[0].shipping_cost ?? 0);
      const total = Math.round((roundedSubtotal + shippingCost + Number.EPSILON) * 100) / 100;
      const snapshot = lineRows.map((line) => ({
        orderItemId: line.order_item_id,
        variantId: line.variant_id,
        productId: line.product_id,
        ordered: Number(line.quantity_ordered),
        prepared: Number(line.quantity_prepared),
        missing: Number(line.quantity_missing),
        unitPrice: Number(line.unit_price),
        subtotal: Math.round((Number(line.line_total) + Number.EPSILON) * 100) / 100,
      }));
      await tx.$executeRawUnsafe(`
        INSERT INTO wholesale_order_settlements
          (order_id, subtotal, shipping_cost, total, currency, lines, status, created_at, updated_at)
        VALUES ($1, $2, $3, $4, 'ARS', $5::jsonb, 'PENDING', now(), now())
        ON CONFLICT (order_id) DO NOTHING
      `, orderId, roundedSubtotal, shippingCost, total, JSON.stringify(snapshot));
      const saved: any[] = await tx.$queryRawUnsafe(
        "SELECT subtotal::numeric AS subtotal, shipping_cost::numeric AS shipping_cost, total::numeric AS total FROM wholesale_order_settlements WHERE order_id = $1 FOR UPDATE",
        orderId
      );
      if (!saved.length) return { ok: false, error: "No se pudo guardar la liquidación final" };
      const paidRows: any[] = await tx.$queryRawUnsafe(
        "SELECT COALESCE(SUM(amount), 0)::numeric AS paid FROM transactions WHERE \"orderId\" = $1 AND status = 'APPROVED'",
        orderId
      );
      const paid = Number(paidRows[0]?.paid ?? 0);
      const finalAmount = Number(saved[0].total);
      const paymentState = paid >= finalAmount - 0.01 && paid <= finalAmount + 0.01
        ? "PAID" : paid > finalAmount + 0.01 ? "OVERPAID" : paid > 0 ? "PARTIAL" : "PENDING";
      await tx.$executeRawUnsafe(
        "UPDATE wholesale_order_settlements SET status = $2, updated_at = now() WHERE order_id = $1",
        orderId, paymentState
      );
      // El webhook de pago valida contra orders.total: sincronizar el total final
      // dentro de esta misma transacción y conservar el snapshot inmutable.
      await tx.$executeRawUnsafe(
        'UPDATE orders SET subtotal = $2, total = $3, "updatedAt" = now() WHERE id = $1',
        orderId, saved[0].subtotal, saved[0].total
      );
    }

    await tx.$executeRawUnsafe(
      "UPDATE pedido_preparacion SET estado = $2, cerrado_en = now(), updated_at = now() WHERE order_id = $1",
      orderId,
      estado
    );
    return { ok: true, estado };
  });
}

export async function marcarDespachado(orderId: string): Promise<void> {
  await ensureSchema("deposito", "ordenes");
  await prisma.$transaction(async (tx) => {
    const orders: any[] = await tx.$queryRawUnsafe(
      "SELECT id, status, channel FROM orders WHERE id = $1 FOR UPDATE",
      orderId
    );
    if (!orders.length) throw new Error("Pedido no encontrado");
    if (["CANCELLED", "REFUNDED", "SHIPPED", "DELIVERED"].includes(orders[0].status)) {
      throw new Error("El pedido está cancelado o ya fue despachado");
    }

    const prep: any[] = await tx.$queryRawUnsafe(
      "SELECT estado, cerrado_en, despachado_en FROM pedido_preparacion WHERE order_id = $1 FOR UPDATE",
      orderId
    );
    if (!prep.length || !["listo", "con_faltante"].includes(prep[0].estado) || !prep[0].cerrado_en) {
      throw new Error("No se puede despachar: primero debe cerrarse correctamente la preparación");
    }
    if (prep[0].despachado_en) throw new Error("Este pedido ya fue despachado");

    if (orders[0].channel === "mayorista") {
      const settlement: any[] = await tx.$queryRawUnsafe(
        "SELECT status, total FROM wholesale_order_settlements WHERE order_id = $1 FOR UPDATE",
        orderId
      );
      if (!settlement.length || settlement[0].status !== "PAID") {
        throw new Error("No se puede despachar: la liquidación final todavía no está pagada en su totalidad");
      }
      const reservations: any[] = await tx.$queryRawUnsafe(
        "SELECT order_item_id, variant_id, reserved_qty, status FROM stock_reservations WHERE order_id = $1 ORDER BY variant_id FOR UPDATE",
        orderId
      );
      const itemCount: any[] = await tx.$queryRawUnsafe(
        'SELECT COUNT(*)::int AS qty FROM order_items WHERE "orderId" = $1',
        orderId
      );
      if (!reservations.length || reservations.length !== Number(itemCount[0]?.qty ?? 0) || reservations.some((r) =>
        (r.status !== "RESERVED" && !(r.status === "RELEASED" && Number(r.reserved_qty) === 0))
      )) {
        throw new Error("No hay reservas activas completas para este pedido; no se puede confirmar la salida");
      }

      for (const reservation of reservations) {
        if (Number(reservation.reserved_qty) === 0) {
          if (reservation.status === "RESERVED") {
            await tx.$executeRawUnsafe(
              "UPDATE stock_reservations SET status = 'RELEASED', released_at = now(), updated_at = now() WHERE order_item_id = $1 AND status = 'RESERVED'",
              reservation.order_item_id
            );
          }
          continue;
        }
        if (reservation.status !== "RESERVED") throw new Error("La reserva del artículo ya no está activa");
        const stockUpdate = await tx.productVariant.updateMany({
          where: { id: reservation.variant_id, stock: { gte: Number(reservation.reserved_qty) } },
          data: { stock: { decrement: Number(reservation.reserved_qty) } },
        });
        if (stockUpdate.count !== 1) throw new Error("El stock físico cambió y no alcanza para completar el despacho");
        await tx.$executeRawUnsafe(
          "UPDATE stock_reservations SET status = 'CONSUMED', consumed_at = now(), updated_at = now() WHERE order_item_id = $1 AND status = 'RESERVED'",
          reservation.order_item_id
        );
      }
    }

    await tx.$executeRawUnsafe(
      "UPDATE pedido_preparacion SET estado = 'despachado', despachado_en = now(), updated_at = now() WHERE order_id = $1",
      orderId
    );
    await tx.order.update({ where: { id: orderId }, data: { status: "SHIPPED" as any } });
  });
}
