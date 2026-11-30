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

    const preference = await getMpPreference().create({
      body: {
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

    // Guardar el preference_id en la transacción
    await prisma.transaction.upsert({
      where: { mpPreferenceId: preference.id } as never,
      create: {
        orderId: order.id,
        mpPreferenceId: preference.id ?? null,
        mpExternalRef: order.id,
        status: "PENDING",
      },
      update: {
        mpPreferenceId: preference.id ?? null,
      },
    });

    return NextResponse.json({
      preferenceId: preference.id,
      initPoint: preference.init_point,
      sandboxInitPoint: preference.sandbox_init_point,
    });
  } catch (error) {
    console.error("[PREFERENCE_ERROR]", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    return NextResponse.json(
      { error: "Error al crear la preferencia de pago" },
      { status: 500 }
    );
  }
}
