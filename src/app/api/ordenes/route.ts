import { NextRequest, NextResponse } from "next/server";
import { createHmac } from "crypto";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { z } from "zod";
import { ensureSchema } from "@/lib/db/schema";
import { getClienteSesion } from "@/lib/cliente-auth";
import { loadPrimeraCompra } from "@/lib/primera-compra";
import { normalizarPct } from "@/lib/descuento";

async function getTiersFromDB(): Promise<{ min_qty: number; descuento_pct: number }[]> {
  try {
    return await prisma.$queryRawUnsafe<{ min_qty: number; descuento_pct: number }[]>(
      `SELECT min_qty, descuento_pct::float FROM precio_tiers WHERE activo = true ORDER BY min_qty ASC`
    );
  } catch {
    return [];
  }
}

function getTierDiscount(tiers: { min_qty: number; descuento_pct: number }[], qty: number): number {
  const applicable = tiers.filter((t) => qty >= t.min_qty).sort((a, b) => b.min_qty - a.min_qty);
  return applicable[0]?.descuento_pct ?? 0;
}

const shippingSchema = z.object({
  fullName: z.string().min(1),
  phone: z.string().min(1),
  street: z.string().min(1),
  city: z.string().min(1),
  province: z.string().min(1),
  postalCode: z.string().min(1),
});

const createOrderSchema = z.object({
  items: z.array(z.object({
    variantId: z.string().min(1),
    quantity: z.number().int().positive(),
    unitPrice: z.number().nonnegative(),
  })).min(1),
  shippingAddress: shippingSchema,
  shippingOptionId: z.string().optional(),
  couponCode: z.string().trim().min(1).optional(),
  referralCode: z.string().trim().min(1).optional(),
  guestEmail: z.string().email().optional(),
  notes: z.string().optional(),
  canal: z.enum(["minorista", "mayorista"]).optional(),
});

const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

function createGuestPaymentToken(orderId: string, email: string): string | null {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) return null;
  return createHmac("sha256", secret)
    .update(`guest-payment:${orderId}:${email.trim().toLowerCase()}`)
    .digest("hex");
}

export async function POST(req: NextRequest) {
  try {
    await ensureSchema("ordenes", "pricing");
    const session = await auth();
    const body = createOrderSchema.parse(await req.json());
    // Consolidar renglones repetidos para validar y descontar el stock total real
    // por variante, no cada renglón por separado.
    const quantitiesByVariant = new Map<string, number>();
    for (const item of body.items) {
      quantitiesByVariant.set(
        item.variantId,
        (quantitiesByVariant.get(item.variantId) ?? 0) + item.quantity
      );
    }
    body.items = Array.from(quantitiesByVariant, ([variantId, quantity]) => ({
      variantId,
      quantity,
      unitPrice: 0,
    }));
    const esMayorista = body.canal === "mayorista";
    await ensureSchema("config");
    const storeRows: any[] = await (prisma as any).$queryRawUnsafe(
      "SELECT config FROM catalog_config WHERE tipo = $1", "storefront_management"
    );
    const storeManagement = storeRows[0]?.config ?? { retail: { enabled: true }, wholesale: { enabled: true } };
    const cfgRows: any[] = await (prisma as any).$queryRawUnsafe(
      "SELECT config FROM catalog_config WHERE tipo = $1", "store_config"
    );
    const pedidoMinimo = Number(cfgRows[0]?.config?.pedidoMinimo) || 0;
    const pedidoMinimoCantidad = Number(cfgRows[0]?.config?.pedidoMinimoCantidad) || 0;
    const channelEnabled = esMayorista ? storeManagement.wholesale?.enabled !== false : storeManagement.retail?.enabled !== false;
    if (!channelEnabled) {
      return NextResponse.json({ error: `La tienda ${esMayorista ? "mayorista" : "minorista"} está temporalmente desactivada.` }, { status: 403 });
    }

    let emailPedido = body.guestEmail ?? null;
    if (esMayorista) {
      const ses = await getClienteSesion();
      if (ses) {
        emailPedido = ses.email;
      } else if (storeManagement.wholesale?.loginRequired !== false) {
        return NextResponse.json(
          { error: "Necesitás iniciar sesión como mayorista para hacer un pedido." },
          { status: 401 }
        );
      } else {
        // Login opcional: pedido mayorista como invitado, con email válido del formulario.
        const email = String(emailPedido ?? "").trim().toLowerCase();
        if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
          return NextResponse.json({ error: "Ingresá un email válido para tu pedido." }, { status: 400 });
        }
        emailPedido = email;
      }
    }

    // Una compra de invitado debe poder generar su credencial de pago.
    // Evita crear órdenes huérfanas si falta el secreto o el email.
    if (!session?.user?.id && !esMayorista) {
      if (!emailPedido) {
        return NextResponse.json({ error: "Ingresá un email para continuar con el pago." }, { status: 400 });
      }
      if (!process.env.AUTH_SECRET && !process.env.NEXTAUTH_SECRET) {
        console.error("[ORDER_ERROR] Falta AUTH_SECRET/NEXTAUTH_SECRET para pagos de invitados");
        return NextResponse.json({ error: "El pago como invitado no está disponible temporalmente. Iniciá sesión o contactá al comercio." }, { status: 503 });
      }
    }

    const variantIds = [...new Set(body.items.map((i) => i.variantId))];
    const variants = await prisma.productVariant.findMany({
      where: { id: { in: variantIds }, active: true },
    });

    // Fuente de verdad por canal: nunca usar ProductVariant.price como fallback.
    const productIds = [...new Set(variants.map((v) => v.productId))];
    const pricingRows = productIds.length
      ? (await (prisma as any).$queryRawUnsafe(
          `SELECT product_id, precio_minorista, precio_mayorista, descuento_pct
           FROM product_pricing WHERE product_id = ANY($1::text[])`,
          productIds
        )) as { product_id: string; precio_minorista: string | number | null; precio_mayorista: string | number | null; descuento_pct: string | number | null }[]
      : [];
    const pricingByProduct = new Map(pricingRows.map((row) => [row.product_id, row]));
    const priceByVariant = new Map<string, number>();
    const pctByVariant = new Map<string, number>();
    for (const variant of variants) {
      const pricing = pricingByProduct.get(variant.productId);
      const rawPrice = esMayorista ? pricing?.precio_mayorista : pricing?.precio_minorista;
      const channelPrice = rawPrice == null ? NaN : Number(rawPrice);
      if (!Number.isFinite(channelPrice) || channelPrice <= 0) {
        return NextResponse.json(
          { error: `El producto "${variant.name}" no tiene un precio ${esMayorista ? "mayorista" : "minorista"} válido. Revisá sus precios antes de continuar.` },
          { status: 409 }
        );
      }
      priceByVariant.set(variant.id, channelPrice);
      pctByVariant.set(variant.id, normalizarPct(pricing?.descuento_pct));
    }

    for (const item of body.items) {
      const variant = variants.find((v) => v.id === item.variantId);
      if (!variant) {
        return NextResponse.json({ error: "Uno de los productos ya no está disponible." }, { status: 409 });
      }
      if (!esMayorista && variant.stock < item.quantity) {
        return NextResponse.json(
          { error: `Stock insuficiente para "${variant.name}".` },
          { status: 409 }
        );
      }

    }

    // El costo de envío se recupera de la base; nunca se acepta el importe del navegador.
    let shippingCost = 0;
    if (!esMayorista && body.shippingOptionId) {
      const shipping = await prisma.shippingOption.findFirst({
        where: { id: body.shippingOptionId, active: true },
      });
      if (!shipping) {
        return NextResponse.json({ error: "La opción de envío ya no está disponible. Actualizá la página." }, { status: 409 });
      }
      shippingCost = money(Number(shipping.price));
    } else if (!esMayorista) {
      const activeShippingCount = await prisma.shippingOption.count({ where: { active: true } });
      if (activeShippingCount > 0) {
        return NextResponse.json({ error: "Seleccioná una opción de envío." }, { status: 400 });
      }
    }

    const priceTiers = esMayorista ? [] : await getTiersFromDB();
    const totalQty = body.items.reduce((sum, item) => sum + item.quantity, 0);
    const tierPct = getTierDiscount(priceTiers, totalQty);

    const pricedItems = body.items.map((item) => {
      const variant = variants.find((v) => v.id === item.variantId)!;
      const basePrice = money(priceByVariant.get(variant.id)!);
      const pct = pctByVariant.get(variant.id) ?? 0;
      const enOferta = pct > 0;
      // Si el producto tiene descuento propio, no se le aplica además el tier/escala.
      const unitPrice = enOferta
        ? money(basePrice * (1 - pct / 100))
        : money(basePrice * (1 - tierPct / 100));
      return { ...item, basePrice, enOferta, unitPrice, lineTotal: money(unitPrice * item.quantity) };
    });

    const grossSubtotal = money(pricedItems.reduce((sum, item) => sum + item.lineTotal, 0));
    // Pedido mínimo (mayorista): se valida también en el servidor para que no se
    // pueda saltar aunque el cliente no lo bloquee.
    if (esMayorista && pedidoMinimo > 0 && grossSubtotal < pedidoMinimo) {
      return NextResponse.json(
        { error: `El pedido no alcanza el mínimo de $${pedidoMinimo.toLocaleString("es-AR")}. Agregá más productos.` },
        { status: 400 }
      );
    }
    if (esMayorista && pedidoMinimoCantidad > 0 && totalQty < pedidoMinimoCantidad) {
      return NextResponse.json(
        { error: `El pedido mínimo es de ${pedidoMinimoCantidad} unidades. Agregá más productos.` },
        { status: 400 }
      );
    }
    const baseSubtotal = money(body.items.reduce((sum, item) => {
      const variant = variants.find((v) => v.id === item.variantId)!;
      return sum + priceByVariant.get(variant.id)! * item.quantity;
    }, 0));
    // Base elegible para cupón/referido/primera compra: SOLO los renglones sin
    // descuento propio. Los productos en oferta no reciben otras promos.
    const promoBase = money(pricedItems.reduce((sum, item) => sum + (item.enOferta ? 0 : item.lineTotal), 0));
    let couponDiscount = 0;
    let couponId: string | null = null;
    let couponMaxUses: number | null = null;
    let couponExpiresAt: Date | null = null;

    if (body.couponCode && !esMayorista) {
      const coupon = await prisma.coupon.findUnique({ where: { code: body.couponCode.toUpperCase() } });
      if (!coupon || !coupon.active) {
        return NextResponse.json({ error: "El cupón ya no es válido." }, { status: 400 });
      }
      if (coupon.expiresAt && coupon.expiresAt < new Date()) {
        return NextResponse.json({ error: "El cupón está vencido." }, { status: 400 });
      }
      if (coupon.maxUses !== null && coupon.uses >= coupon.maxUses) {
        return NextResponse.json({ error: "El cupón alcanzó su límite de usos." }, { status: 400 });
      }
      if (coupon.minAmount && baseSubtotal < Number(coupon.minAmount)) {
        return NextResponse.json({ error: `El cupón requiere una compra mínima de $${Number(coupon.minAmount).toLocaleString("es-AR")}.` }, { status: 400 });
      }
      // Los cupones se aplican sobre el subtotal ya ajustado por escala,
      // evitando que el descuento acumulado supere el valor de los productos.
      couponDiscount = coupon.type === "PERCENT"
        ? money(promoBase * Number(coupon.value) / 100)
        : money(Math.min(Number(coupon.value), promoBase));
      couponId = coupon.id;
      couponMaxUses = coupon.maxUses;
      couponExpiresAt = coupon.expiresAt;
    }

    let referralDiscount = 0;
    let validatedReferralCode: string | null = null;
    if (body.referralCode && !esMayorista) {
      await ensureSchema("marketing");
      const referrals = await prisma.$queryRawUnsafe<{ codigo: string; email: string; activo: boolean }[]>(
        `SELECT codigo, email, activo FROM referidos WHERE codigo = $1`,
        body.referralCode.toUpperCase()
      );
      if (!referrals.length || !referrals[0].activo) {
        return NextResponse.json({ error: "El código de referido ya no es válido." }, { status: 400 });
      }
      // Para clientes autenticados, no confiar en el email enviado por el navegador:
      // también validar siempre contra el email real de la sesión.
      const buyerEmails = [emailPedido, session?.user?.email]
        .filter((email): email is string => typeof email === "string" && email.trim().length > 0)
        .map((email) => email.trim().toLowerCase());
      const referrerEmail = referrals[0].email.trim().toLowerCase();
      if (buyerEmails.includes(referrerEmail)) {
        return NextResponse.json({ error: "No podés utilizar tu propio código de referido." }, { status: 400 });
      }
      const referralPct = Number(process.env.REFERIDOS_DESCUENTO_PCT ?? 10);
      if (Number.isFinite(referralPct) && referralPct > 0) {
        referralDiscount = money(promoBase * Math.min(referralPct, 100) / 100);
        validatedReferralCode = referrals[0].codigo;
      }
    }

    // Descuento de primera compra (automático, configurable y activable). Aplica en
    // minorista y mayorista a clientes sin compras previas. No se acumula con cupón ni
    // referido (en mayorista esos no existen); en mayorista SÍ se suma al descuento por
    // escala. Nunca toca productos con oferta propia (se calcula sobre promoBase).
    let firstPurchaseDiscount = 0;
    if (!couponId && !validatedReferralCode) {
      const pc = await loadPrimeraCompra();
      if (pc.enabled && pc.value > 0 && (!pc.minAmount || baseSubtotal >= pc.minAmount)) {
        const identifiers: any[] = [];
        if (session?.user?.id) identifiers.push({ userId: session.user.id });
        if (emailPedido) identifiers.push({ guestEmail: { equals: emailPedido, mode: "insensitive" } });
        if (identifiers.length) {
          // Minorista: cuenta solo compras pagadas. Mayorista: un pedido es una
          // solicitud sin pago, así que cuenta cualquier pedido no cancelado.
          const estadosPrevios = esMayorista
            ? ["PENDING", "PROCESSING", "SHIPPED", "DELIVERED"]
            : ["PROCESSING", "SHIPPED", "DELIVERED"];
          const previas = await prisma.order.count({
            where: { status: { in: estadosPrevios as any }, OR: identifiers },
          });
          if (previas === 0) {
            firstPurchaseDiscount = pc.type === "PERCENT"
              ? money(promoBase * pc.value / 100)
              : money(Math.min(pc.value, promoBase));
          }
        }
      }
    }

    const totalDiscount = Math.min(promoBase, money(couponDiscount + referralDiscount + firstPurchaseDiscount));
    // Distribuir el descuento SOLO entre los renglones elegibles (sin oferta propia),
    // proporcional a su peso, para que el total guardado cuadre sin importes negativos.
    let remainingDiscount = totalDiscount;
    const ultimoElegible = (() => {
      for (let i = pricedItems.length - 1; i >= 0; i--) if (!pricedItems[i].enOferta) return i;
      return -1;
    })();
    const itemsWithPrice = pricedItems.map((item, index) => {
      let discountForLine = 0;
      if (!item.enOferta && totalDiscount > 0) {
        const share = index === ultimoElegible
          ? remainingDiscount
          : money(totalDiscount * (item.lineTotal / (promoBase || 1)));
        discountForLine = Math.min(item.lineTotal, share);
        remainingDiscount = money(remainingDiscount - discountForLine);
      }
      const discountedLine = money(item.lineTotal - discountForLine);
      const effectiveUnitPrice = money(discountedLine / item.quantity);
      return { ...item, effectiveUnitPrice, effectiveSubtotal: money(effectiveUnitPrice * item.quantity) };
    });

    const subtotal = money(itemsWithPrice.reduce((sum, item) => sum + item.effectiveSubtotal, 0));
    const total = money(subtotal + shippingCost);

    const order = await prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          userId: session?.user?.id ?? null,
          guestEmail: emailPedido,
          shippingAddress: body.shippingAddress,
          notes: body.notes,
          subtotal: subtotal.toString(),
          shippingCost: shippingCost.toString(),
          total: total.toString(),
          items: {
            create: itemsWithPrice.map((item) => ({
              variantId: item.variantId,
              productId: variants.find((v) => v.id === item.variantId)!.productId,
              quantity: item.quantity,
              unitPrice: item.effectiveUnitPrice.toString(),
              subtotal: item.effectiveSubtotal.toString(),
            })),
          },
        },
        include: { items: true },
      });

      if (validatedReferralCode) {
        await tx.$executeRawUnsafe(
          `INSERT INTO referido_pedidos (order_id, codigo, email_comprador, descuento_pct)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (order_id) DO NOTHING`,
          created.id,
          validatedReferralCode,
          emailPedido,
          promoBase > 0 ? money((referralDiscount / promoBase) * 100) : 0
        );
      }

      if (couponId) {
        // Reserva el uso con una condición atómica para evitar superar maxUses.
        const couponUse = await tx.coupon.updateMany({
          where: {
            id: couponId,
            active: true,
            ...(couponMaxUses !== null ? { uses: { lt: couponMaxUses } } : {}),
            ...(couponExpiresAt ? { expiresAt: { gt: new Date() } } : {}),
          },
          data: { uses: { increment: 1 } },
        });
        if (couponUse.count !== 1) throw new Error("COUPON_LIMIT_REACHED");
        await tx.$executeRawUnsafe(
          `INSERT INTO coupon_reservations (order_id, coupon_id, status, expires_at)
           VALUES ($1, $2, 'RESERVED', NOW() + INTERVAL '35 minutes')
           ON CONFLICT (order_id) DO NOTHING`,
          created.id,
          couponId
        );
      }
      return created;
    });

    return NextResponse.json({
      ...order,
      appliedReferralCode: validatedReferralCode,
      discount: totalDiscount,
      paymentToken: !order.userId && order.guestEmail
        ? createGuestPaymentToken(order.id, order.guestEmail)
        : undefined,
    }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    console.error("[ORDER_ERROR]", error);
    if (error instanceof Error && error.message === "COUPON_LIMIT_REACHED") {
      return NextResponse.json({ error: "El cupón alcanzó su límite de usos." }, { status: 409 });
    }
    const msg = error instanceof Error ? error.message : "Error al crear la orden";
    return NextResponse.json({ error: `Error al crear la orden: ${msg}` }, { status: 500 });
  }
}
