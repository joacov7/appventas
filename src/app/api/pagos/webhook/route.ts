import { NextRequest, NextResponse } from "next/server";
import { getMpPayment } from "@/lib/mercadopago";
import { prisma } from "@/lib/prisma";
import { createHmac } from "crypto";
import type { TransactionStatus, OrderStatus } from "@prisma/client";
import { sendOrderConfirmationToCustomer, sendNewOrderNotificationToAdmin } from "@/lib/emails";

// Mapeo de estados MP → estados internos
const MP_STATUS_MAP: Record<string, TransactionStatus> = {
  approved: "APPROVED",
  pending: "PENDING",
  in_process: "IN_PROCESS",
  rejected: "REJECTED",
  cancelled: "CANCELLED",
  refunded: "REFUNDED",
};

const ORDER_STATUS_MAP: Record<TransactionStatus, OrderStatus> = {
  APPROVED: "PROCESSING",
  PENDING: "PENDING",
  IN_PROCESS: "PENDING",
  REJECTED: "PENDING",
  CANCELLED: "CANCELLED",
  REFUNDED: "REFUNDED",
};

function verifyWebhookSignature(req: NextRequest, rawBody: string): boolean {
  const webhookSecret = process.env.MP_WEBHOOK_SECRET;
  // Sin secret: solo permitir en desarrollo — en producción rechazar (fail-closed)
  if (!webhookSecret) return process.env.NODE_ENV !== "production";

  const xSignature = req.headers.get("x-signature");
  const xRequestId = req.headers.get("x-request-id");
  const dataId = req.nextUrl.searchParams.get("data.id");

  if (!xSignature) return false;

  const parts = xSignature.split(",");
  const tsEntry = parts.find((p) => p.startsWith("ts="));
  const v1Entry = parts.find((p) => p.startsWith("v1="));
  if (!tsEntry || !v1Entry) return false;

  const ts = tsEntry.split("=")[1];
  const v1 = v1Entry.split("=")[1];

  const signedTemplate = `id:${dataId};request-id:${xRequestId};ts:${ts};`;
  const hmac = createHmac("sha256", webhookSecret)
    .update(signedTemplate)
    .digest("hex");

  return hmac === v1;
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();

    if (!verifyWebhookSignature(req, rawBody)) {
      console.warn("[WEBHOOK] Firma inválida");
      return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
    }

    const body = JSON.parse(rawBody);
    const { type, data } = body;

    // Solo procesamos notificaciones de pagos
    if (type !== "payment") {
      return NextResponse.json({ received: true });
    }

    const paymentId = data?.id as string;
    if (!paymentId) {
      return NextResponse.json({ error: "Payment ID faltante" }, { status: 400 });
    }

    // Consultar el pago en MP para obtener el estado real
    const payment = await getMpPayment().get({ id: paymentId });

    const mpStatus = payment.status ?? "pending";
    const externalRef = payment.external_reference;

    if (!externalRef) {
      console.error("[WEBHOOK] Sin external_reference en pago", paymentId);
      return NextResponse.json({ received: true });
    }

    const order = await prisma.order.findUnique({ where: { id: externalRef } });
    if (!order) {
      console.error("[WEBHOOK] Orden inexistente para external_reference", externalRef);
      return NextResponse.json({ received: true });
    }

    // Validar el importe antes de aprobar la orden o descontar stock.
    if (mpStatus === "approved") {
      const paidAmount = Number(payment.transaction_amount);
      const expectedAmount = Number(order.total);
      if (!Number.isFinite(paidAmount) || Math.abs(paidAmount - expectedAmount) > 0.01) {
        console.error("[WEBHOOK] Importe no coincide", {
          paymentId, externalRef, paidAmount, expectedAmount,
        });
        return NextResponse.json({ error: "Importe del pago no coincide" }, { status: 409 });
      }
    }

    const transactionStatus: TransactionStatus =
      MP_STATUS_MAP[mpStatus] ?? "PENDING";
    const orderStatus: OrderStatus = ORDER_STATUS_MAP[transactionStatus];

    // El cambio de estado es atómico e idempotente: una notificación repetida
    // no vuelve a descontar stock ni dispara otra confirmación.
    const shouldProcessApproved = await prisma.$transaction(async (tx) => {
      await tx.transaction.upsert({
        where: { mpPaymentId: String(paymentId) },
        create: {
          orderId: externalRef,
          mpPaymentId: String(paymentId),
          mpExternalRef: externalRef,
          status: transactionStatus === "APPROVED" ? "PENDING" : transactionStatus,
          statusDetail: payment.status_detail ?? null,
          paymentMethodId: payment.payment_method_id ?? null,
          paymentTypeId: payment.payment_type_id ?? null,
          amount: payment.transaction_amount ? String(payment.transaction_amount) : null,
          rawResponse: payment as object,
        },
        update: {
          statusDetail: payment.status_detail ?? null,
          rawResponse: payment as object,
        },
      });

      const transition = await tx.transaction.updateMany({
        where: { mpPaymentId: String(paymentId), status: { not: transactionStatus } },
        data: {
          status: transactionStatus,
          statusDetail: payment.status_detail ?? null,
          paymentMethodId: payment.payment_method_id ?? null,
          paymentTypeId: payment.payment_type_id ?? null,
          amount: payment.transaction_amount ? String(payment.transaction_amount) : null,
        },
      });

      await tx.order.update({ where: { id: externalRef }, data: { status: orderStatus } });

      if (transactionStatus !== "APPROVED" || transition.count !== 1) return false;

      const orderForStock = await tx.order.findUnique({
        where: { id: externalRef },
        include: { items: true },
      });
      if (!orderForStock) return false;

      for (const item of orderForStock.items) {
        await tx.productVariant.update({
          where: { id: item.variantId },
          data: { stock: { decrement: item.quantity } },
        });
      }
      return true;
    });

    // Sólo la primera transición a APPROVED dispara la confirmación.
    if (shouldProcessApproved) {
      const order = await prisma.order.findUnique({
        where: { id: externalRef },
        include: {
          items: {
            include: {
              product: { select: { name: true } },
              variant: { select: { name: true } },
            },
          },
        },
      });

      if (order) {
        // Enviar emails (no bloqueamos si falla)
        const addr = order.shippingAddress as Record<string, string> | null;
        const emailData = {
          orderId: order.id,
          customerName: addr?.fullName ?? "Cliente",
          customerEmail: order.guestEmail ?? "",
          items: order.items.map((i) => ({
            productName: i.product.name,
            variantName: i.variant.name,
            quantity: i.quantity,
            unitPrice: Number(i.unitPrice),
            subtotal: Number(i.subtotal),
          })),
          subtotal: Number(order.subtotal),
          shippingCost: Number(order.shippingCost),
          discount: Number(order.subtotal) + Number(order.shippingCost) - Number(order.total),
          total: Number(order.total),
          shippingAddress: {
            street: addr?.street ?? "",
            city: addr?.city ?? "",
            province: addr?.province ?? "",
            postalCode: addr?.postalCode ?? "",
          },
        };

        if (emailData.customerEmail) {
          sendOrderConfirmationToCustomer(emailData).catch(console.error);
        }
        sendNewOrderNotificationToAdmin(emailData).catch(console.error);
      }
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("[WEBHOOK_ERROR]", error);
    // Siempre devolver 200 para que MP no reintente indefinidamente
    return NextResponse.json({ received: true });
  }
}
