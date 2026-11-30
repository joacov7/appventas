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

    // El procesamiento del pago y el descuento de stock se confirman juntos.
    // Una notificación repetida o atrasada nunca revierte un pago aprobado.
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
          amount: payment.transaction_amount != null ? String(payment.transaction_amount) : null,
          rawResponse: payment as object,
        },
        update: {
          statusDetail: payment.status_detail ?? null,
          rawResponse: payment as object,
        },
      });

      const storedTransaction = await tx.transaction.findUnique({
        where: { mpPaymentId: String(paymentId) },
        select: { orderId: true, status: true },
      });
      if (!storedTransaction || storedTransaction.orderId !== externalRef) {
        throw new Error("PAYMENT_ORDER_MISMATCH");
      }

      // Los estados APPROVED y REFUNDED son terminales para notificaciones
      // tardías; un evento pending/rejected no puede hacer retroceder la orden.
      if (storedTransaction.status === "APPROVED" || storedTransaction.status === "REFUNDED") {
        return false;
      }

      const transition = await tx.transaction.updateMany({
        where: {
          mpPaymentId: String(paymentId),
          orderId: externalRef,
          status: { notIn: ["APPROVED", "REFUNDED"] },
        },
        data: {
          status: transactionStatus,
          statusDetail: payment.status_detail ?? null,
          paymentMethodId: payment.payment_method_id ?? null,
          paymentTypeId: payment.payment_type_id ?? null,
          amount: payment.transaction_amount != null ? String(payment.transaction_amount) : null,
        },
      });

      if (transition.count !== 1) return false;

      if (transactionStatus === "APPROVED") {
        const orderForStock = await tx.order.findUnique({
          where: { id: externalRef },
          include: { items: true },
        });
        if (!orderForStock) throw new Error("ORDER_NOT_FOUND");

        // UPDATE condicional: nunca deja que el stock quede negativo.
        // Si un artículo no alcanza, se revierte toda la transacción,
        // incluida la transición del pago a APPROVED.
        for (const item of orderForStock.items) {
          const stockUpdate = await tx.productVariant.updateMany({
            where: { id: item.variantId, stock: { gte: item.quantity } },
            data: { stock: { decrement: item.quantity } },
          });
          if (stockUpdate.count !== 1) {
            throw new Error("INSUFFICIENT_STOCK");
          }
        }
      }

      await tx.order.update({
        where: { id: externalRef },
        data: { status: orderStatus },
      });

      return transactionStatus === "APPROVED";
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
    if (error instanceof Error && error.message === "INSUFFICIENT_STOCK") {
      console.error("[WEBHOOK_CRITICAL] Pago aprobado pero stock insuficiente; requiere revisión manual.");
      return NextResponse.json({ received: true });
    }
    if (error instanceof Error && error.message === "PAYMENT_ORDER_MISMATCH") {
      console.error("[WEBHOOK_SECURITY] El payment ID ya está asociado a otra orden.");
      return NextResponse.json({ received: true });
    }
    console.error("[WEBHOOK_ERROR]", error);
    return NextResponse.json({ received: true });
  }
}
