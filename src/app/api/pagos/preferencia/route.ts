import { NextRequest, NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "crypto";
import { getMpPreference } from "@/lib/mercadopago";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { z } from "zod";

const bodySchema = z.object({
  orderId: z.string().min(1),
  paymentToken: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
});

function isValidGuestPaymentToken(orderId: string, email: string, token?: string): boolean {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret || !token) return false;
  const expected = createHmac("sha256", secret)
    .update(`guest-payment:${orderId}:${email.trim().toLowerCase()}`)
    .digest();
  const received = Buffer.from(token, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    const body = await req.json();
    const { orderId } = bodySchema.parse(body);

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            product: { select: { name: true, imageUrls: true } },
            variant: { select: { name: true } },
          },
        },
      },
    });

    if (!order) {
      return NextResponse.json({ error: "Orden no encontrada" }, { status: 404 });
    }

    // Mercado Pago es exclusivo del canal minorista.
    // Para pedidos históricos sin channel, contrastar el email contra clientes mayoristas aprobados.
    let esMayorista = (order as any).channel === "mayorista";
    if (!esMayorista && !(order as any).channel && order.guestEmail) {
      const clientes: any[] = await prisma.$queryRawUnsafe(
        "SELECT id FROM clientes_mayoristas WHERE lower(email) = lower($1) AND aprobado = TRUE AND activo = TRUE LIMIT 1",
        order.guestEmail
      );
      esMayorista = clientes.length > 0;
    }
    if (esMayorista) {
      return NextResponse.json(
        { error: "Los pedidos mayoristas no se pagan por Mercado Pago. Contactá a administración para registrar transferencia o efectivo." },
        { status: 409 }
      );
    }

    if (order.status !== "PENDING") {
      return NextResponse.json({ error: "Esta orden ya no está pendiente de pago." }, { status: 409 });
    }

    // Las órdenes de usuarios requieren sesión del titular.
    if (order.userId) {
      if (order.userId !== session?.user?.id) {
        return NextResponse.json({ error: "Sin autorización" }, { status: 403 });
      }
    } else if (!order.guestEmail || !isValidGuestPaymentToken(order.id, order.guestEmail, body.paymentToken)) {
      // Un orderId por sí solo no habilita a generar una preferencia de pago.
      return NextResponse.json({ error: "Credencial de pago inválida" }, { status: 403 });
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL!;
    if (!appUrl) {
      return NextResponse.json({ error: "La tienda no tiene configurada la URL de retorno." }, { status: 503 });
    }

    // Serializar los reintentos por orden para reutilizar la preferencia pendiente.
    const result = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe<{ id: string; status: string }[]>(
        `SELECT id, status FROM orders WHERE id = $1 FOR UPDATE`,
        order.id
      );
      if (!locked[0] || locked[0].status !== "PENDING") {
        throw new Error("ORDER_NOT_PENDING");
      }

      const existing = await tx.transaction.findFirst({
        where: {
          orderId: order.id,
          status: "PENDING",
          mpPreferenceId: { not: null },
        },
        orderBy: { createdAt: "desc" },
      });

      if (existing?.mpPreferenceId) {
        // Si no se puede recuperar la preferencia, no crear otra: evita duplicar cobros.
        const previous = await getMpPreference().get({ preferenceId: existing.mpPreferenceId });
        if (!previous.init_point && !previous.sandbox_init_point) {
          throw new Error("PREFERENCE_RECOVERY_FAILED");
        }
        return {
          preferenceId: existing.mpPreferenceId,
          initPoint: previous.init_point,
          sandboxInitPoint: previous.sandbox_init_point,
        };
      }

      const preferenceCreatedAt = new Date();
      const preferenceExpiresAt = new Date(preferenceCreatedAt.getTime() + 30 * 60 * 1000);
      const preference = await getMpPreference().create({
        requestOptions: { idempotencyKey: `appventas-preference-${order.id}` },
        body: {
          expires: true,
          expiration_date_from: preferenceCreatedAt.toISOString(),
          expiration_date_to: preferenceExpiresAt.toISOString(),
          external_reference: order.id,
          items: [
            ...order.items.map((item) => ({
              id: item.variantId,
              title: `${item.product.name} - ${item.variant.name}`,
              quantity: item.quantity,
              unit_price: Number(item.unitPrice),
              currency_id: "ARS" as const,
              picture_url: item.product.imageUrls[0] ?? undefined,
            })),
            ...(Number(order.shippingCost) > 0
              ? [{
                  id: "shipping",
                  title: "Costo de envío",
                  quantity: 1,
                  unit_price: Number(order.shippingCost),
                  currency_id: "ARS" as const,
                }]
              : []),
          ],
          back_urls: {
            success: `${appUrl}/checkout/exito`,
            pending: `${appUrl}/checkout/pendiente`,
            failure: `${appUrl}/checkout/fallo`,
          },
          auto_return: "approved",
          notification_url: `${appUrl}/api/pagos/webhook`,
          payer: session?.user?.email
            ? { email: session.user.email }
            : order.guestEmail
            ? { email: order.guestEmail }
            : undefined,
          metadata: { order_id: order.id },
        },
      });

      if (!preference.id || (!preference.init_point && !preference.sandbox_init_point)) {
        throw new Error("PREFERENCE_CREATE_INCOMPLETE");
      }

      await tx.transaction.create({
        data: {
          orderId: order.id,
          mpPreferenceId: preference.id,
          mpExternalRef: order.id,
          status: "PENDING",
        },
      });

      return {
        preferenceId: preference.id,
        initPoint: preference.init_point,
        sandboxInitPoint: preference.sandbox_init_point,
      };
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("[PREFERENCE_ERROR]", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    if (error instanceof Error && error.message === "ORDER_NOT_PENDING") {
      return NextResponse.json({ error: "Esta orden ya no está pendiente de pago." }, { status: 409 });
    }
    if (error instanceof Error && error.message === "PREFERENCE_RECOVERY_FAILED") {
      return NextResponse.json({ error: "No pudimos recuperar el enlace de pago anterior. Contactá al comercio antes de volver a intentar el pago." }, { status: 503 });
    }
    return NextResponse.json(
      { error: "Error al crear la preferencia de pago" },
      { status: 500 }
    );
  }
}
