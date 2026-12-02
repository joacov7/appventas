import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";
import { loadWhatsAppConfig } from "@/lib/whatsapp-config";
import {
  type Segmento, detectarSegmento, interpretarRespuestaSegmento, preguntaSegmento,
  getContacto, setSegmento, marcarEsperandoSegmento, botSilenciado,
} from "@/lib/whatsapp-segmento";
import { loadBotTextos, loadBotCatalogo, loadBotIA, loadPoliticaVentas, loadBotMenu, renderBotMenu, politicaVentasPrompt, render, type BotTextos } from "@/lib/bot-config";
import { loadAclaraciones } from "@/lib/services/aclaraciones.service";

// Palabras que disparan el envío de las aclaraciones/condiciones.
const CONDICIONES_TRIGGERS = /\b(env[ií]os?|despachos?|garant[ií]a|condiciones|aclaraci|compra m[ií]nima|m[ií]nimo|seguro)\b/i;

async function aclaracionesMessage(): Promise<string> {
  const items = await loadAclaraciones();
  if (!items.length) return "";
  return `📋 *Aclaraciones y condiciones*\n\n${items.map(i => `*${i.titulo}*\n${i.texto}`).join("\n\n")}`;
}

// Respuesta natural con IA: se usa cuando el mensaje no cae en ningún flujo.
// Toma el historial reciente + info del negocio y contesta con contexto.
// Devuelve null si la IA está apagada o falla (para caer al menú de siempre).
async function respuestaIA(waId: string, texto: string, seg: Segmento, tienda: string): Promise<string | null> {
  try {
    const ia = await loadBotIA();
    if (!ia.activo) return null;

    const [{ aiComplete }, aclar, cat, politica] = await Promise.all([
      import("@/lib/ai"),
      loadAclaraciones(),
      loadBotCatalogo(),
      loadPoliticaVentas(),
    ]);
    const destino = cat.modo === "drive" && cat.drive_url ? cat.drive_url : `${APP_URL}/productos`;
    const polTxt = politicaVentasPrompt(politica);

    const persona = ia.nombre
      ? `Te llamás ${ia.nombre} y sos el asistente de ${tienda}.`
      : `Sos el asistente de ${tienda}.`;
    const sys = [
      `${persona} Es una tienda de mates y productos regionales que atiende por WhatsApp.`,
      `Personalidad: cálido, cercano y con buena onda, como alguien del equipo que te atiende bien. Español rioplatense (voseo), mensajes cortos, algún emoji con medida.`,
      `Importante: sos un ASISTENTE VIRTUAL, no una persona real. No mientas sobre eso: si te preguntan si sos un bot/persona, respondé con naturalidad que sos el asistente virtual de la tienda y que podés derivar a alguien del equipo cuando haga falta.`,
      `El cliente es del segmento: ${seg}.`,
      `Catálogo / tienda online: ${destino}`,
      aclar.length ? `Condiciones del negocio: ${aclar.map(a => `${a.titulo}: ${a.texto}`).join(" | ")}` : "",
      polTxt,
      `Reglas: NO inventes precios ni stock: si preguntan por el precio de un producto puntual, decí que se lo confirmás y ofrecé el catálogo. Si es algo que no podés resolver, ofrecé derivar a una persona del equipo. No prometas plazos ni condiciones que no figuren arriba.`,
      ia.instrucciones ? `Instrucciones extra del dueño: ${ia.instrucciones}` : "",
    ].filter(Boolean).join("\n");

    // Historial reciente (el mensaje actual ya quedó registrado como entrante).
    const rows: any[] = await (prisma as any).$queryRawUnsafe(
      `SELECT direccion, texto FROM whatsapp_mensajes WHERE wa_id = $1 ORDER BY creado_en DESC LIMIT 10`, waId);
    const historial = rows.reverse()
      .filter(r => r.direccion === "entrante" || r.direccion === "saliente")
      .map(r => ({ role: (r.direccion === "entrante" ? "user" : "assistant") as "user" | "assistant", content: String(r.texto ?? "") }));
    if (!historial.length || historial[historial.length - 1].content !== texto) {
      historial.push({ role: "user", content: texto });
    }

    const out = await aiComplete({ system: sys, messages: historial, temperature: 0.7, maxTokens: 300, feature: "bot-ia" });
    return out?.trim() || null;
  } catch {
    return null;
  }
}

// Nombre de la tienda para el placeholder {tienda}.
async function nombreTienda(): Promise<string> {
  try {
    const rows: any[] = await (prisma as any).$queryRawUnsafe(
      `SELECT config FROM catalog_config WHERE tipo = 'store_config'`);
    return rows[0]?.config?.storeName || "Regionales por Mayor";
  } catch { return "Regionales por Mayor"; }
}

// Categorías (rubros) que tienen al menos un producto con stock.
async function categoriasConProductos(): Promise<{ id: string; name: string; slug: string }[]> {
  try {
    return await (prisma as any).$queryRawUnsafe(`
      SELECT DISTINCT c.id, c.name, c.slug
      FROM categories c
      JOIN products p ON p."categoryId" = c.id AND p.active = true
      JOIN product_variants v ON v."productId" = p.id AND v.active = true AND v.stock > 0
      WHERE c.active = true
      ORDER BY c.name
    `);
  } catch { return []; }
}

// Busca una categoría cuyo nombre matchee lo que escribió el cliente.
function matchCategoria(texto: string, cats: { id: string; name: string; slug: string }[]) {
  const t = texto.toLowerCase().trim();
  if (t.length < 3) return null;
  return cats.find(c => t.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(t)) ?? null;
}

// Productos de una categoría (con precio según segmento).
async function productosDeCategoria(catId: string) {
  try {
    return await (prisma as any).$queryRawUnsafe(`
      SELECT p.id, p.name, p.slug, MIN(v.price)::float AS price
      FROM products p
      JOIN product_variants v ON v."productId" = p.id AND v.active = true AND v.stock > 0
      WHERE p."categoryId" = $1 AND p.active = true
      GROUP BY p.id, p.name, p.slug, p.featured
      ORDER BY p.featured DESC, p.name
      LIMIT 8
    `, catId);
  } catch { return []; }
}

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://regionalespormayor.com.ar";

// ── Send a text message via Meta Cloud API ───────────────────────────────────

async function registrarError(to: string, texto: string) {
  // Deja el error visible en el Historial (direccion 'error') para diagnosticar
  try {
    await ensureSchema("whatsapp");
    await (prisma as any).$executeRawUnsafe(
      `INSERT INTO whatsapp_mensajes (wa_id, direccion, texto) VALUES ($1, 'error', $2)`,
      to, texto.slice(0, 800)
    );
  } catch { /* no crítico */ }
}

// Argentina: los wa_id entrantes vienen como 54 + 9 + área + número, pero para
// ENVIAR hay que sacar ese "9" o Meta acepta el mensaje y no lo entrega.
function normalizarDestino(to: string): string {
  const d = to.replace(/[^\d]/g, "");
  if (d.startsWith("549") && d.length >= 12) return "54" + d.slice(3);
  return d;
}

export async function sendWhatsAppMessage(to: string, text: string): Promise<{ ok: boolean; error?: string; wamId?: string }> {
  const { accessToken, phoneNumberId } = await loadWhatsAppConfig();
  if (!accessToken || !phoneNumberId) {
    await registrarError(to, "WhatsApp no configurado: falta Access Token o Phone Number ID en el admin.");
    return { ok: false, error: "no configurado" };
  }
  const destino = normalizarDestino(to);
  try {
    const res = await fetch(
      `https://graph.facebook.com/v19.0/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: destino,
          type: "text",
          text: { body: text },
        }),
      }
    );
    if (!res.ok) {
      const err = await res.text();
      console.error("[WA Bot] Send error:", err);
      await registrarError(to, `Error al enviar (HTTP ${res.status}): ${err}`);
      return { ok: false, error: err };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, wamId: data?.messages?.[0]?.id };
  } catch (e: any) {
    await registrarError(to, `Error de conexión al enviar: ${e?.message ?? "desconocido"}`);
    return { ok: false, error: e?.message };
  }
}

// Envía una imagen o documento (PDF) por su URL pública, con texto opcional.
export async function sendWhatsAppMedia(
  to: string, url: string, tipo: "image" | "document", caption?: string
): Promise<{ ok: boolean; error?: string; wamId?: string }> {
  const { accessToken, phoneNumberId } = await loadWhatsAppConfig();
  if (!accessToken || !phoneNumberId) {
    await registrarError(to, "WhatsApp no configurado: falta Access Token o Phone Number ID en el admin.");
    return { ok: false, error: "no configurado" };
  }
  const destino = normalizarDestino(to);
  const media: any = { link: url };
  if (caption) media.caption = caption.slice(0, 1024);
  if (tipo === "document") media.filename = (url.split("/").pop() || "archivo").slice(0, 60);
  try {
    const res = await fetch(`https://graph.facebook.com/v19.0/${phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: destino, type: tipo, [tipo]: media }),
    });
    if (!res.ok) {
      const err = await res.text();
      await registrarError(to, `Error al enviar ${tipo} (HTTP ${res.status}): ${err}`);
      return { ok: false, error: err };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, wamId: data?.messages?.[0]?.id };
  } catch (e: any) {
    await registrarError(to, `Error de conexión al enviar ${tipo}: ${e?.message ?? "desconocido"}`);
    return { ok: false, error: e?.message };
  }
}

// ── Log messages to DB ───────────────────────────────────────────────────────

async function ensureTable() {
  await ensureSchema("whatsapp");
}

async function logMessage(waId: string, direccion: "entrante" | "saliente", texto: string) {
  try {
    await ensureTable();
    await (prisma as any).$executeRawUnsafe(
      `INSERT INTO whatsapp_mensajes (wa_id, direccion, texto) VALUES ($1, $2, $3)`,
      waId, direccion, texto
    );
  } catch { /* non-critical */ }
}

// ── Product search ───────────────────────────────────────────────────────────

async function searchProducts(query: string) {
  return prisma.product.findMany({
    where: {
      active: true,
      OR: [
        { name: { contains: query, mode: "insensitive" } },
        { description: { contains: query, mode: "insensitive" } },
      ],
    },
    include: { variants: { where: { active: true, stock: { gt: 0 } }, orderBy: { price: "asc" }, take: 2 } },
    take: 5,
  });
}

async function getFeaturedProducts() {
  return prisma.product.findMany({
    where: { active: true, variants: { some: { active: true, stock: { gt: 0 } } } },
    include: { variants: { where: { active: true, stock: { gt: 0 } }, orderBy: { price: "asc" }, take: 1 } },
    orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
    take: 6,
  });
}

// Recomendaciones prudentes: solo artículos activos, con stock y de la misma
// categoría del producto consultado. No se inventan relaciones ni combos.
async function getCategoryRecommendations(categoryId: string, excludeIds: string[]) {
  return prisma.product.findMany({
    where: {
      active: true,
      categoryId,
      id: { notIn: excludeIds },
      variants: { some: { active: true, stock: { gt: 0 } } },
    },
    include: {
      variants: {
        where: { active: true, stock: { gt: 0 } },
        orderBy: { price: "asc" },
        take: 1,
      },
    },
    orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
    take: 3,
  });
}

function formatARS(n: number) {
  return new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 0 }).format(n);
}

// Precio mayorista por producto (desde product_pricing). Para minorista usamos
// directamente el price de la variante (lo mismo que muestra la tienda).
async function preciosMayoristas(productIds: string[]): Promise<Record<string, number>> {
  if (!productIds.length) return {};
  try {
    const rows: any[] = await (prisma as any).$queryRawUnsafe(
      `SELECT product_id, precio_mayorista FROM product_pricing
       WHERE product_id = ANY($1) AND precio_mayorista IS NOT NULL AND precio_mayorista > 0`,
      productIds
    );
    const map: Record<string, number> = {};
    for (const r of rows) map[r.product_id] = Number(r.precio_mayorista);
    return map;
  } catch { return {}; }
}

// Devuelve el precio "desde" a mostrar según el segmento del contacto.
function precioDesde(
  variantPrice: number, productId: string, seg: Segmento, may: Record<string, number>
): { precio: number; esMayorista: boolean } {
  if (seg === "minorista") return { precio: variantPrice, esMayorista: false };
  const m = may[productId];
  // El precio_mayorista suele venir de importaciones (pack ÷ unidades) con
  // decimales feos ($17.866,67). Se redondea a la decena más cercana para
  // mostrarlo limpio en el bot, sin alterar el valor guardado.
  return m ? { precio: Math.round(m / 10) * 10, esMayorista: true } : { precio: variantPrice, esMayorista: false };
}

// ── Bot responses ─────────────────────────────────────────────────────────────

// Los triggers de contenido NO están anclados: buscan la palabra clave en
// cualquier parte del mensaje ("quisiera ver el catálogo", "me pasás el precio?").
const GREETINGS = /^(hola+|ola+|hi|hey|buenas|buen[ao]s?\s*(días?|tardes?|noches?)|saludos?|hello|q(ue|é)?\s*(onda|tal))/i;
const CATALOG_TRIGGERS = /(cat[aá]l[oa]go|cat[aá]lg?o|\bproductos?\b|ver\s+(el\s+|los\s+)?(cat[aá]log|producto|todo)|quier[oa]\s+ver|que\s+(tienen|tenes|ten[eé]s|venden|hay|manejan)|mostr[aá]|🧉)/i;
const REGALOS_TRIGGERS = /(regalo|empresa|empresarial|personaliz|con\s+(mi\s+|nuestro\s+)?logo|grabar|souvenir|merchandis|🎁)/i;
const PRICE_TRIGGERS = /(\bpreci?os?\b|\bpresi?o\b|consultar|cu[aá]nto\s+(sale|cuesta|vale|es|sal[ií]|est[aá])|cu[aá]nto\b|\bcotiz|\bvalor\b|📦)/i;
const HELP_TRIGGERS = /(ayuda|asesor|humano|hablar\s+con|(una\s+)?persona\b|atender?me|👨)/i;
const ORDER_TRIGGERS = /(comprar|hacer\s+(un\s+)?pedido|quiero\s+comprar|checkout|como\s+compro|realizar\s+(un\s+)?pedido)/i;
const HOURS_TRIGGERS = /(horario|atienden|abren|abierto|est[aá]n\s+abiert|a\s+qu[eé]\s+hora)/i;

// "Ver catálogo": manda directo a la página del catálogo (la web) con un
// mensaje corto y editable. El link va a la tienda pública.
async function catalogMessage(textos: BotTextos, tienda: string, seg: Segmento = "minorista") {
  const intro = render(textos.catalogo_intro, { link: APP_URL, tienda });
  const extra = seg === "empresarial"
    ? `\n\n✨ Todo se puede personalizar con tu logo. Escribí *regalos* para una cotización.`
    : "";
  // Según config: la página de productos, o un link provisorio (Drive) con fotos.
  const cat = await loadBotCatalogo();
  const destino = cat.modo === "drive" && cat.drive_url ? cat.drive_url : `${APP_URL}/productos`;
  return `${intro}\n\n👉 ${destino}${extra}`;
}

// Productos de una categoría elegida.
async function categoriaMessage(cat: { id: string; name: string; slug: string }, seg: Segmento) {
  const productos: any[] = await productosDeCategoria(cat.id);
  if (!productos.length) return `Por ahora no tengo *${cat.name}* con stock. Mirá el catálogo completo en ${APP_URL}`;
  const may = seg === "minorista" ? {} : await preciosMayoristas(productos.map(p => p.id));
  const lines = productos.map(p => {
    const { precio, esMayorista } = precioDesde(Number(p.price), p.id, seg, may);
    return `• *${p.name}* — ${formatARS(precio)}${esMayorista ? " (may.)" : ""}\n  ${APP_URL}/producto/${p.slug}`;
  });
  const nota = seg === "empresarial" ? `\n\n✨ Personalizables con tu logo — pedime una cotización.` : "";
  return `🧉 *${cat.name}:*\n\n${lines.join("\n\n")}\n\nVer todos 👉 ${APP_URL}/productos?category=${cat.slug}${nota}`;
}

// ¿Es la primera vez que este número nos escribe?
async function esNuevoContacto(waId: string): Promise<boolean> {
  try {
    await ensureTable();
    const rows: any[] = await (prisma as any).$queryRawUnsafe(
      `SELECT 1 FROM whatsapp_mensajes WHERE wa_id = $1 LIMIT 1`, waId
    );
    return rows.length === 0;
  } catch {
    return false;
  }
}

async function priceQueryMessage(query?: string, seg: Segmento = "minorista") {
  if (!query || query.trim().length < 2) {
    return `¿Qué producto querés consultar? Escribí el nombre y te digo el precio 👇`;
  }
  const products = await searchProducts(query);
  if (products.length === 0) {
    return `Mmm, no lo encontré con ese nombre exacto 🤔 Capaz lo tenemos con otro nombre.

Escribí *catalogo* para ver todo, o mirá el catálogo completo en:
${APP_URL}`;
  }
  const may = seg === "minorista" ? {} : await preciosMayoristas(products.map(p => p.id));
  const lines = products.map((p) => {
    const v = p.variants[0];
    if (!v) return `• *${p.name}* — sin stock`;
    const { precio, esMayorista } = precioDesde(Number(v.price), p.id, seg, may);
    return `• *${p.name}*\n  Desde ${formatARS(precio)}${esMayorista ? " (mayorista)" : ""}\n  ${APP_URL}/producto/${p.slug}`;
  });
  const nota = seg === "empresarial"
    ? `\n\n✨ Se pueden personalizar con tu logo. Decime cantidad y te cotizo 📄`
    : seg === "mayorista"
      ? `\n\n📦 Precios mayoristas por cantidad.`
      : "";

  // Solo sugerimos alternativas cuando la búsqueda devuelve un único
  // producto y hay categoría definida. Nunca armamos combos ni descuentos.
  const principal = products.length === 1 ? products[0] : null;
  const recomendados: any[] = principal?.categoryId
    ? await getCategoryRecommendations(principal.categoryId, [principal.id])
    : [];
  let bloqueRecomendados = "";
  if (recomendados.length) {
    const mayRecomendados = seg === "minorista"
      ? {}
      : await preciosMayoristas(recomendados.map(p => p.id));
    const sugerencias = recomendados.map(p => {
      const v = p.variants[0];
      const { precio, esMayorista } = precioDesde(Number(v.price), p.id, seg, mayRecomendados);
      return `• *${p.name}* — desde ${formatARS(precio)}${esMayorista ? " (mayorista)" : ""}\n  ${APP_URL}/producto/${p.slug}`;
    });
    bloqueRecomendados = `\n\n🧉 *También podés mirar de esta categoría:*\n\n${sugerencias.join("\n\n")}`;
  }

  return `🔍 Resultado para "${query}":\n\n${lines.join("\n\n")}${bloqueRecomendados}${nota}`;
}

// ── Main message handler ──────────────────────────────────────────────────────

// Calcula la respuesta del bot para un texto (sin registrar ni enviar).
// Reutilizable por el flujo de texto y el de voz.
export async function computarRespuesta(waId: string, texto: string, esPrimerContacto: boolean): Promise<string> {
  const text = texto.trim();
  const esSaludo = GREETINGS.test(text);

  // Textos editables + nombre de la tienda para los placeholders.
  const textos = await loadBotTextos();
  const tienda = await nombreTienda();
  const R = (t: string) => render(t, { link: APP_URL, tienda });
  const menuConfig = await loadBotMenu();
  const menu = renderBotMenu(menuConfig);

  const contacto = await getContacto(waId);

  // (a) Si estábamos esperando que elija 1/2/3 (segmento), interpretamos.
  if (contacto.esperandoSegmento) {
    const elegido = interpretarRespuestaSegmento(text);
    if (elegido) {
      await setSegmento(waId, elegido);
      return elegido === "empresarial" ? R(textos.regalos) : await catalogMessage(textos, tienda, elegido);
    }
    await marcarEsperandoSegmento(waId, false);
  }

  // Selección numérica configurable: el número se resuelve contra el menú guardado.
  const soloNumero = /^([1-9])$/.exec(text.trim())?.[1];
  const opcion = soloNumero ? menuConfig.opciones.find(o => o.activo && o.numero === soloNumero) : undefined;
  if (opcion) {
    switch (opcion.accion) {
      case "catalogo": return await catalogMessage(textos, tienda, contacto.segmento ?? "minorista");
      case "regalos":
        await setSegmento(waId, "empresarial");
        return R(textos.regalos);
      case "consultar": return R(textos.consultar);
      case "asesor": return R(textos.asesor);
      case "horarios": return R(textos.horarios);
      case "mensaje": return R(opcion.mensaje ?? "");
    }
  }

  // Las palabras clave siguen funcionando aunque cambie el orden del menú.
  if (REGALOS_TRIGGERS.test(text)) {
    await setSegmento(waId, "empresarial");
    const pref = esPrimerContacto && !esSaludo ? `${R(textos.bienvenida)}\n\n` : "";
    return `${pref}${R(textos.regalos)}`;
  }

  // Preguntas por envíos/garantía/condiciones → mandamos las aclaraciones.
  if (!esSaludo && CONDICIONES_TRIGGERS.test(text)) {
    const ac = await aclaracionesMessage();
    if (ac) return ac;
  }

  // (b) El propio mensaje puede delatar el segmento ("mayorista", "con logo", …).
  const detectado = detectarSegmento(text);
  if (detectado && detectado !== contacto.segmento) await setSegmento(waId, detectado);
  const seg: Segmento | null = detectado ?? contacto.segmento;
  const segEfectivo: Segmento = seg ?? "minorista";

  // Saludo suelto (mensaje corto) → menú. Si el saludo viene con un pedido
  // ("hola quiero el catálogo"), seguimos para atender el pedido.
  if (esSaludo && text.trim().length <= 16) return menu;

  // Ver catálogo → lista de categorías (no necesita saber el segmento aún).
  if (CATALOG_TRIGGERS.test(text)) {
    const cat = await catalogMessage(textos, tienda, segEfectivo);
    return esPrimerContacto ? `${R(textos.bienvenida)}\n\n${cat}` : cat;
  }
  if (HELP_TRIGGERS.test(text)) return R(textos.asesor);
  if (HOURS_TRIGGERS.test(text)) return R(textos.horarios);
  if (ORDER_TRIGGERS.test(text)) {
    return `¡Perfecto! Podés hacer tu pedido directo desde la tienda 🛒\n\n👉 ${APP_URL}\n\nMúltiples medios de pago y envío a todo el país.`;
  }

  // ¿Hay intención concreta de producto? (comando de precio, categoría o match)
  const cats = await categoriasConProductos();
  const catElegida = matchCategoria(text, cats);
  const productos = text.length > 2 ? await searchProducts(text) : [];
  const hayIntentProducto = PRICE_TRIGGERS.test(text) || !!catElegida || productos.length > 0;

  const conBienvenida = (t: string) => (esPrimerContacto ? `${R(textos.bienvenida)}\n\n${t}` : t);

  // El mensaje delató el segmento pero NO busca un producto puntual
  // (ej: "mayorista", "para mi empresa"): mostramos su oferta, no un fallback.
  if (detectado && !hayIntentProducto) {
    return conBienvenida(detectado === "empresarial"
      ? R(textos.regalos)
      : await catalogMessage(textos, tienda, segEfectivo));
  }

  // Consulta de producto/precio sin saber el segmento → preguntamos una vez.
  if (hayIntentProducto && !seg) {
    await marcarEsperandoSegmento(waId, true);
    return conBienvenida(preguntaSegmento());
  }

  let response: string;
  if (catElegida) {
    response = await categoriaMessage(catElegida, segEfectivo);
  } else if (productos.length > 0) {
    response = await priceQueryMessage(text, segEfectivo);
  } else if (PRICE_TRIGGERS.test(text)) {
    response = R(textos.consultar);
  } else {
    // No es producto ni comando reconocido: primero probamos con la IA (si está
    // activa); si no, menú amable (o acuse si es empresa).
    const ia = !esSaludo ? await respuestaIA(waId, text, segEfectivo, tienda) : null;
    response = ia ?? (segEfectivo === "empresarial" ? R(textos.cotizacion_recibida) : menu);
  }

  if (esPrimerContacto && !esSaludo) response = `${R(textos.bienvenida)}\n\n${response}`;
  return response;
}

// Muestra "escribiendo…" en el chat del cliente (best-effort). Requiere el id
// del mensaje entrante. También lo marca como leído.
async function mostrarEscribiendo(messageId: string): Promise<void> {
  try {
    const { accessToken, phoneNumberId } = await loadWhatsAppConfig();
    if (!accessToken || !phoneNumberId || !messageId) return;
    await fetch(`https://graph.facebook.com/v19.0/${phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: messageId, typing_indicator: { type: "text" } }),
    });
  } catch { /* no crítico */ }
}

export async function handleIncomingMessage(waId: string, messageText: string, messageId?: string) {
  const text = messageText.trim();
  const esPrimerContacto = await esNuevoContacto(waId);
  await logMessage(waId, "entrante", text);
  // Si un humano está atendiendo esta charla, el bot no interrumpe (pero el
  // mensaje queda registrado y el aviso a Telegram se dispara igual).
  if (await botSilenciado(waId)) return;

  const response = await computarRespuesta(waId, text, esPrimerContacto);

  // Demora "humana": muestra "escribiendo…" y espera un rato proporcional al
  // largo de la respuesta (para no contestar como un robot al instante).
  try {
    const ia = await loadBotIA();
    if (ia.demora) {
      if (messageId) await mostrarEscribiendo(messageId);
      const espera = Math.min(6000, 1200 + response.length * 35);
      await new Promise(res => setTimeout(res, espera));
    }
  } catch { /* si falla, responde sin demora */ }

  await logMessage(waId, "saliente", response);
  await sendWhatsAppMessage(waId, response);
}

// Flujo de voz: dada la transcripción, registra el entrante y devuelve la
// respuesta del bot (el envío como audio lo hace el módulo de voz).
export async function responderMensajeVoz(waId: string, textoTranscripto: string): Promise<string> {
  const esPrimerContacto = await esNuevoContacto(waId);
  await logMessage(waId, "entrante", `🎤 ${textoTranscripto}`);
  const response = await computarRespuesta(waId, textoTranscripto, esPrimerContacto);
  await logMessage(waId, "saliente", response);
  return response;
}
