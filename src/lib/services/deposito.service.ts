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
}

export async function iniciarPreparacion(orderId: string, armador: string): Promise<void> {
  await ensureSchema("deposito", "ordenes");
  await prisma.$transaction(async (tx) => {
    const orders = await tx.$queryRawUnsafe<any[]>(
      'SELECT id, status FROM orders WHERE id = $1 FOR UPDATE',
      orderId
    );
    if (!orders.length) throw new Error("Pedido no encontrado");
    if (["CANCELLED", "REFUNDED", "SHIPPED", "DELIVERED"].includes(orders[0].status)) {
      throw new Error("No se puede iniciar la preparación de un pedido cancelado o ya despachado");
    }

    const existing = await tx.$queryRawUnsafe<any[]>(
      "SELECT estado FROM pedido_preparacion WHERE order_id = $1 FOR UPDATE",
      orderId
    );
    if (["listo", "con_faltante", "despachado"].includes(existing[0]?.estado)) {
      throw new Error("La preparación ya fue cerrada; no se puede reabrir desde esta acción");
    }

    await tx.$executeRawUnsafe(`
      INSERT INTO pedido_preparacion (order_id, estado, armador, iniciado_en, updated_at)
      VALUES ($1, 'armando', $2, now(), now())
      ON CONFLICT (order_id) DO UPDATE
      SET estado = 'armando', armador = COALESCE(pedido_preparacion.armador, $2), updated_at = now()
    `, orderId, armador || null);

    await tx.$executeRawUnsafe(`
      INSERT INTO pedido_preparacion_item (order_item_id, order_id, controlado, faltante)
      SELECT oi.id, oi."orderId", 0, 0
      FROM order_items oi
      WHERE oi."orderId" = $1
      ON CONFLICT (order_item_id) DO NOTHING
    `, orderId);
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
      'SELECT id, quantity FROM order_items WHERE id = $1 AND "orderId" = $2 FOR UPDATE',
      orderItemId,
      orderId
    );
    if (!rows.length) throw new Error("El artículo no pertenece a este pedido");
    const cantidadPedida = Number(rows[0].quantity);
    if (controlado + faltante > cantidadPedida) {
      throw new Error("La cantidad controlada más la faltante no puede superar la cantidad pedida");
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
    const prep: any[] = await tx.$queryRawUnsafe(
      "SELECT estado FROM pedido_preparacion WHERE order_id = $1 FOR UPDATE",
      orderId
    );
    if (!prep.length) return { ok: false, error: "Primero debés iniciar la preparación" };
    if (prep[0].estado !== "armando") return { ok: false, error: "La preparación no está abierta" };

    const rows: any[] = await tx.$queryRawUnsafe(`
      SELECT oi.quantity, COALESCE(pi.controlado, 0) AS controlado, COALESCE(pi.faltante, 0) AS faltante
      FROM order_items oi
      LEFT JOIN pedido_preparacion_item pi
        ON pi.order_item_id = oi.id AND pi.order_id = oi."orderId"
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

    const hayFaltante = rows.some((r) => Number(r.faltante) > 0);
    const estado = hayFaltante ? "con_faltante" : "listo";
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
      "SELECT id, status FROM orders WHERE id = $1 FOR UPDATE",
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

    await tx.$executeRawUnsafe(
      "UPDATE pedido_preparacion SET estado = 'despachado', despachado_en = now(), updated_at = now() WHERE order_id = $1",
      orderId
    );
    await tx.order.update({ where: { id: orderId }, data: { status: "SHIPPED" as any } });
  });
}
