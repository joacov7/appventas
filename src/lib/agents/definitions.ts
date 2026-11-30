import type { AgentDef } from "./types";
import { calcularSugerencia } from "@/lib/services/pricing.service";
import { clasificarRentabilidad } from "./rentabilidad.logic";
import { ameritaReactivacion } from "./crm.logic";

export const AGENTS: AgentDef[] = [
  // ── CEO: resumen y prioridades del día (usa IA para redactar) ──
  {
    id: "ceo",
    nombre: "CEO",
    rol: "Dirección",
    objetivo: "Cada día resume el estado del negocio y prioriza las acciones de mayor impacto.",
    categoria: "Dirección",
    tools: ["resumen_negocio", "consultar_prospectos_resumen"],
    defaultAutonomy: "manual",
    async handler(ctx) {
      // 1. Memoria: decisiones recientes del usuario
      const decisiones = await ctx.recall({ namespace: "decisiones", limit: 5 });
      // 3. Datos del sistema (tools de lectura)
      const datos = await ctx.tool<any>("resumen_negocio");
      // 4. IA como último recurso: redactar el briefing
      const texto = await ctx.ai({
        system: `Sos el CEO virtual de una tienda de mates y regionales. Con los datos, escribí un resumen corto (2-3 oraciones) y hasta 4 acciones priorizadas por impacto. Español argentino. JSON: {"resumen":"...","acciones":[{"titulo":"...","detalle":"..."}]}`,
        messages: [{ role: "user", content: `Datos:\n${JSON.stringify(datos)}\n\nDecisiones recientes del dueño:\n${JSON.stringify(decisiones.map(d => d.value))}` }],
        maxTokens: 800, json: true,
      });
      const parsed = (() => { try { return JSON.parse(texto.match(/\{[\s\S]*\}/)?.[0] ?? "{}"); } catch { return {}; } })();
      // 5. Guardar experiencia
      await ctx.remember({
        namespace: "aprendizajes", kind: "briefing", key: `ceo:${new Date().toISOString().slice(0, 10)}`,
        value: { resumen: parsed.resumen }, source: "agente-ceo", confidence: 0.6,
      });
      return {
        resumen: String(parsed.resumen ?? "Sin novedades relevantes."),
        recomendaciones: Array.isArray(parsed.acciones) ? parsed.acciones.slice(0, 4) : [],
        data: datos,
      };
    },
  },

  // ── Comercial: revisa precios vs mercado SIN IA (pura matemática) ──
  {
    id: "comercial",
    nombre: "Comercial",
    rol: "Ventas y precios",
    objetivo: "Detecta productos mal posicionados frente a la competencia. Resuelve con reglas, sin gastar tokens.",
    categoria: "Comercial",
    tools: ["buscar_productos", "consultar_competencia", "aplicar_precio", "buscar_prospectos"],
    defaultAutonomy: "manual",
    async handler(ctx) {
      // Captación B2B: prioriza cartera existente por segmento, estado y datos de contacto.
      // Solo genera recomendaciones; nunca contacta ni importa prospectos automáticamente.
      const cartera = await ctx.tool<any[]>("buscar_prospectos", { limit: 100 });
      const activas = cartera.filter(x => x.estado !== "descartado");
      const rankEstado = (estado: string) => estado === "interesado" ? 4 : estado === "contactado" ? 3 : estado === "nuevo" ? 2 : 1;
      const prioridad = (x: any) =>
        rankEstado(x.estado) * 20 +
        (x.telefono ? 15 : 0) +
        (x.email ? 5 : 0) +
        (Number(x.puntos) || 0) / 10;
      const segmentos = [
        { tipo: "revendedor", etiqueta: "Revendedor" },
        { tipo: "corporativo", etiqueta: "Corporativo" },
      ];
      let leadsPriorizados = 0;
      const sinSegmento = activas.filter(x => !["revendedor", "corporativo"].includes(x.tipo_cliente)).length;
      for (const segmento of segmentos) {
        const leads = activas
          .filter(x => x.tipo_cliente === segmento.tipo)
          .sort((a, b) => prioridad(b) - prioridad(a))
          .slice(0, 5);
        for (const lead of leads) {
          leadsPriorizados++;
          const canal = lead.telefono ? "WhatsApp o llamada" : lead.email ? "email" : "búsqueda manual de contacto";
          const detalle = [
            `Segmento: ${segmento.etiqueta}.`,
            lead.rubro ? `Rubro: ${lead.rubro}.` : "",
            lead.provincia ? `Zona: ${lead.provincia}.` : "",
            `Estado: ${lead.estado}.`,
            `Siguiente paso sugerido: ${canal} y calificar volumen/interés antes de enviar una propuesta.`,
          ].filter(Boolean).join(" ");
          await ctx.recommend({
            tipo: `captacion:${segmento.tipo}`,
            titulo: `${segmento.etiqueta}: priorizar contacto con ${lead.nombre}`,
            descripcion: detalle,
            severidad: lead.estado === "interesado" ? "importante" : "oportunidad",
            entityType: "prospecto",
            entityId: String(lead.id),
            origenConfianza: "deterministico",
            dedupKey: `captacion:${segmento.tipo}:${lead.id}`,
            evidencia: { observado: { estado: lead.estado, rubro: lead.rubro, provincia: lead.provincia, tiene_telefono: Boolean(lead.telefono), tiene_email: Boolean(lead.email), puntos: lead.puntos ?? null } },
            metadata: { origen: "comercial:cartera", tipo_cliente: segmento.tipo },
          });
        }
      }

      const productos = await ctx.tool<any[]>("buscar_productos", { limit: 50 });
      const recomendaciones: { titulo: string; detalle: string }[] = [];
      let revisados = 0, propuestas = 0;

      for (const p of productos) {
        if (!p.precio) continue;
        const comp = await ctx.tool<any>("consultar_competencia", { productId: p.id });
        if (!comp?.mercado_prom || comp.competidores === 0) continue;
        revisados++;

        // Sugerencia determinística (misma lógica que "Mi posición"), sin IA
        const sug = calcularSugerencia(p.precio, p.costo ?? null, comp.mercado_min, comp.mercado_prom);
        if (!sug) continue;

        recomendaciones.push({
          titulo: `${p.nombre}: ${sug.motivo}`,
          detalle: `Precio sugerido $${sug.precio}${sug.margen_resultante != null ? ` (margen ${sug.margen_resultante.toFixed(0)}%)` : ""}. Tu precio actual: $${p.precio}.`,
        });
        // Propone el cambio: en manual/asistido va a Aprobaciones; en autónomo se aplica
        await ctx.tool("aplicar_precio", { productId: p.id, precio: sug.precio });
        propuestas++;
      }

      ctx.log(`Cartera: ${activas.length} prospectos activos · ${leadsPriorizados} priorizados (revendedores/corporativos) · ${sinSegmento} sin segmento definido · Revisados ${revisados} productos con competencia · ${propuestas} ajustes propuestos · 0 tokens de IA`);
      return {
        resumen: `${activas.length} prospectos activos; ${leadsPriorizados} prioridades de captación sugeridas; ${sinSegmento} sin clasificar. ${propuestas ? `${propuestas} ajuste(s) de precio propuesto(s) en Aprobaciones.` : `Precios revisados: ${revisados} productos con competencia.`}`,
        recomendaciones,
      };
    },
  },

  // ── Compras: qué reponer, según stock bajo y rotación (sin IA) ──
  {
    id: "compras",
    nombre: "Compras",
    rol: "Abastecimiento",
    objetivo: "Avisa qué productos reponer por stock bajo y cuáles frenar por baja rotación. Sin gastar tokens.",
    categoria: "Compras",
    tools: ["resumen_negocio"],
    defaultAutonomy: "manual",
    async handler(ctx) {
      const datos = await ctx.tool<any>("resumen_negocio");
      const recomendaciones: { titulo: string; detalle: string }[] = [];

      for (const s of datos?.stock_bajo ?? []) {
        recomendaciones.push({
          titulo: `Reponer: ${s.producto} — ${s.variante}`,
          detalle: `Quedan ${s.stock} unidades. Conviene comprar antes de quedarte sin stock.`,
        });
      }
      for (const p of (datos?.sin_rotacion_30d ?? []).slice(0, 5)) {
        recomendaciones.push({
          titulo: `Baja rotación: ${p.producto}`,
          detalle: `Sin ventas en 30 días. Evaluá no reponerlo o armar un combo/oferta.`,
        });
      }

      ctx.log(`stock bajo: ${(datos?.stock_bajo ?? []).length} · sin rotación: ${(datos?.sin_rotacion_30d ?? []).length} · 0 tokens de IA`);
      return {
        resumen: recomendaciones.length
          ? `${recomendaciones.length} alerta(s) de abastecimiento.`
          : `Abastecimiento en orden: sin stock crítico ni productos frenados.`,
        recomendaciones,
      };
    },
  },

  // ── Finanzas: salud del negocio (sin IA) ──
  {
    id: "finanzas",
    nombre: "Finanzas",
    rol: "Cobros, salud financiera y rentabilidad",
    objetivo: "Reporta ingresos, ticket promedio y cobros pendientes, y analiza la rentabilidad por producto (margen, rotación e inmovilizado). Sin gastar tokens.",
    categoria: "Finanzas",
    tools: ["resumen_financiero", "analisis_rentabilidad"],
    defaultAutonomy: "manual",
    async handler(ctx) {
      // Robusto: si el resumen financiero falla, NO se aborta la rentabilidad.
      let f: any = {};
      try { f = (await ctx.tool<any>("resumen_financiero")) ?? {}; }
      catch (e: any) { ctx.log(`✗ resumen_financiero: ${e?.message ?? "error"}`); }
      const ars = (n: number) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 0 }).format(n);
      const recomendaciones: { titulo: string; detalle: string }[] = [];

      if (Number(f.pendiente_de_cobro) > 0) {
        recomendaciones.push({
          titulo: `${ars(f.pendiente_de_cobro)} pendientes de cobro`,
          detalle: `Hay ${f.ordenes_pendientes} orden(es) sin pagar. Seguí esos cobros.`,
        });
        // También al Centro de Decisiones (impacto real = monto pendiente).
        await ctx.recommend({
          tipo: "cobros_pendientes", titulo: `${ars(f.pendiente_de_cobro)} pendientes de cobro`,
          descripcion: `Hay ${f.ordenes_pendientes} orden(es) sin pagar. Seguí esos cobros.`,
          severidad: "importante", impactoEstimado: Number(f.pendiente_de_cobro) || null,
          origenConfianza: "deterministico", dedupKey: "cobros_pendientes",
          metadata: { origen: "finanzas:cobros" },
        });
      }
      if (f.ticket_promedio != null) {
        recomendaciones.push({
          titulo: `Ticket promedio: ${ars(f.ticket_promedio)}`,
          detalle: `Un combo o venta cruzada puede subirlo. Revisá el módulo Combos.`,
        });
      }

      // ── Rentabilidad (Fase 5A): emite recomendaciones ESTRUCTURADAS al Centro.
      //    Para EVITAR RUIDO, no vuelca todo el catálogo: prioriza y emite solo
      //    las TOP alertas por corrida (más severas / mayor impacto real).
      const MAX_ALERTAS_RENT = 15;
      const rankSev = (s: string) => (s === "critica" ? 3 : s === "importante" ? 2 : 1);
      let alertasRent = 0;
      try {
        const items = await ctx.tool<any[]>("analisis_rentabilidad");
        const candidatas = items
          .map(p => ({ p, a: clasificarRentabilidad(p) }))
          .filter((x): x is { p: any; a: NonNullable<ReturnType<typeof clasificarRentabilidad>> } => x.a != null)
          .sort((x, y) =>
            rankSev(y.a.severidad) - rankSev(x.a.severidad) ||
            (y.a.impactoEstimado ?? 0) - (x.a.impactoEstimado ?? 0))
          .slice(0, MAX_ALERTAS_RENT);
        for (const { p, a } of candidatas) {
          alertasRent++;
          await ctx.recommend({
            tipo: `rentabilidad:${a.tipo}`, titulo: a.titulo, descripcion: a.descripcion,
            severidad: a.severidad, entityType: "producto", entityId: p.id,
            impactoEstimado: a.impactoEstimado ?? null, origenConfianza: "calculo",
            evidencia: {
              observado: { precio: p.precio, costo: p.costo, ventas_30d: p.ventas_30d, stock: p.stock },
              calculo: { margen_pct: p.margen_pct, valor_inmovilizado: p.valor_inmovilizado },
            },
            metadata: { origen: "finanzas:rentabilidad", subtipo: a.tipo },
          });
        }
      } catch (e: any) {
        ctx.log(`✗ rentabilidad: ${e?.message ?? "error"}`);
      }

      const ingresosTot = Number(f.ingresos_aprobados_total) || 0, ingresos30 = Number(f.ingresos_30d) || 0, pagadas = Number(f.ordenes_pagadas) || 0;
      ctx.log(`ingresos 30d ${ars(ingresos30)} · ${pagadas} pagadas · ${alertasRent} alerta(s) de rentabilidad · 0 tokens de IA`);
      return {
        resumen: `Ingresos aprobados: ${ars(ingresosTot)} (${ars(ingresos30)} últimos 30 días). ${pagadas} órdenes pagadas.${alertasRent ? ` ${alertasRent} alerta(s) de rentabilidad.` : ""}`,
        recomendaciones,
        data: f,
      };
    },
  },

  // ── Marketing: qué producto conviene promocionar (sin IA para decidir) ──
  {
    id: "marketing",
    nombre: "Marketing",
    rol: "Publicidad y contenido",
    objetivo: "Detecta el producto con mejor margen y rotación para publicitar. Sin gastar tokens para decidir.",
    categoria: "Marketing",
    tools: ["productos_para_promocionar"],
    defaultAutonomy: "manual",
    async handler(ctx) {
      const candidatos = await ctx.tool<any[]>("productos_para_promocionar", { limit: 5 });
      const recomendaciones = candidatos.slice(0, 3).map((c, i) => ({
        titulo: `${i + 1}. ${c.nombre}`,
        detalle: `$${c.precio}${c.margen_pct != null ? ` · margen ${c.margen_pct.toFixed(0)}%` : ""} · ${c.ventas_30d} ventas/30d. Generá la campaña desde Meta Ads.`,
      }));
      ctx.log(`${candidatos.length} candidatos evaluados · 0 tokens de IA`);
      return {
        resumen: candidatos.length
          ? `El mejor candidato para publicitar es "${candidatos[0]?.nombre}". Top 3 abajo.`
          : `Sin productos con precio activo para promocionar.`,
        recomendaciones,
      };
    },
  },

  // ── Calendario: avisa fechas comerciales con anticipación y prepara campaña ──
  {
    id: "calendario",
    nombre: "Calendario",
    rol: "Fechas y campañas de temporada",
    objetivo: "Avisa con anticipación las fechas comerciales importantes (Día de la Madre, Navidad, etc.) y prepara el gancho de la campaña.",
    categoria: "Marketing",
    tools: ["fechas_comerciales", "productos_para_promocionar", "generar_campana"],
    defaultAutonomy: "manual",
    async handler(ctx) {
      const fechas = await ctx.tool<any[]>("fechas_comerciales", { ventanaDias: 45 });
      if (!fechas.length) {
        ctx.log("sin fechas comerciales en los próximos 45 días · 0 tokens de IA");
        return { resumen: "No hay fechas comerciales importantes en los próximos 45 días.", recomendaciones: [] };
      }

      const recomendaciones = fechas.map(f => ({
        titulo: `${f.nombre} — en ${f.dias_restantes} día${f.dias_restantes !== 1 ? "s" : ""} (${f.fecha})`,
        detalle: `${f.relevancia === "alta" ? "🔥 " : ""}${f.angulo}`,
      }));

      // Fecha fuerte más cercana: si está a ≤21 días, generar la campaña
      // completa ambientada en esa fecha (propuesta → Aprobaciones).
      const destacada = fechas.find(f => f.relevancia === "alta") ?? fechas[0];
      let campanaGenerada = false;
      if (destacada.dias_restantes <= 21) {
        const candidatos = await ctx.tool<any[]>("productos_para_promocionar", { limit: 1 });
        const producto = candidatos[0];
        if (producto) {
          await ctx.tool("generar_campana", { productId: producto.id, ocasion: destacada.nombre });
          campanaGenerada = true;
          recomendaciones.unshift({
            titulo: `📣 Campaña de ${destacada.nombre} preparada con "${producto.nombre}"`,
            detalle: `El borrador de campaña ambientado en ${destacada.nombre} espera tu aprobación. Revisalo en Aprobaciones (o en Meta Ads si estás en modo autónomo).`,
          });
        }
      }

      ctx.log(`${fechas.length} fechas próximas · destacada: ${destacada.nombre} en ${destacada.dias_restantes} días${campanaGenerada ? " · campaña propuesta" : ""}`);
      return {
        resumen: `La próxima fecha fuerte es ${destacada.nombre}, en ${destacada.dias_restantes} días.${campanaGenerada ? " Preparé el borrador de campaña — está en Aprobaciones." : " Todavía hay tiempo; cuando esté a ~3 semanas, preparo la campaña sola."}`,
        recomendaciones,
      };
    },
  },

  // ── WhatsApp: atiende lo que el bot de reglas no pudo resolver ──
  // Rules primero (el bot ya respondió lo fácil); la IA solo redacta lo difícil.
  {
    id: "whatsapp",
    nombre: "WhatsApp",
    rol: "Atención al cliente",
    objetivo: "Clasifica las conversaciones pendientes, estima la intención de compra (0-100) y prioriza a quién responder. Redacta la respuesta con IA solo para los de alta intención.",
    categoria: "Atención al cliente",
    tools: ["conversaciones_priorizadas", "buscar_productos", "enviar_whatsapp"],
    defaultAutonomy: "manual",
    async handler(ctx) {
      const convs = await ctx.tool<any[]>("conversaciones_priorizadas", { limit: 15 });
      if (!convs.length) {
        ctx.log("sin conversaciones pendientes · 0 tokens de IA");
        return { resumen: "No hay conversaciones de WhatsApp esperando atención. El bot resolvió todo.", recomendaciones: [] };
      }

      // 1) Emite una recomendación por conversación, priorizada por intención.
      const INTENCION_ALTA = 50;
      for (const c of convs) {
        const alta = c.intencion >= INTENCION_ALTA;
        await ctx.recommend({
          tipo: `whatsapp:${c.tipo}`,
          severidad: alta ? "importante" : c.tipo === "reclamo" ? "importante" : "oportunidad",
          titulo: `Responder ${c.wa_id} — ${c.tipo} (intención ${c.intencion})`,
          descripcion: `Cliente: "${String(c.ultimo_cliente).slice(0, 140)}"`,
          entityType: "contacto", entityId: c.wa_id,
          confianza: c.intencion, origenConfianza: "inferencia_media",
          evidencia: { observado: { tipo: c.tipo, intencion: c.intencion, texto: String(c.ultimo_cliente).slice(0, 200) } },
          metadata: { origen: "whatsapp:intencion", tipo: c.tipo },
        });
      }

      // 2) IA (solo hot leads): redacta la respuesta para los de MAYOR intención.
      const calientes = convs.filter(c => c.intencion >= INTENCION_ALTA).slice(0, 3);
      let redactadas = 0;
      for (const c of calientes) {
        try {
          const productos = await ctx.tool<any[]>("buscar_productos", { q: String(c.ultimo_cliente).slice(0, 40), limit: 3 });
          const respuesta = await ctx.ai({
            system: "Sos atención al cliente de una tienda argentina de mates. Respondé breve, cordial y útil, en español argentino. Usá solo los productos que te paso. Si no alcanza, ofrecé ayuda humana. Devolvé SOLO el texto del mensaje.",
            messages: [{ role: "user", content: `Cliente escribió: "${c.ultimo_cliente}"\n\nProductos relacionados: ${JSON.stringify(productos)}` }],
            maxTokens: 250,
          });
          await ctx.tool("enviar_whatsapp", { to: c.wa_id, texto: respuesta.trim() });
          redactadas++;
        } catch (e: any) { ctx.log(`✗ redacción ${c.wa_id}: ${e?.message ?? "error"}`); }
      }

      const altas = convs.filter(c => c.intencion >= INTENCION_ALTA).length;
      ctx.log(`${convs.length} conversaciones priorizadas · ${altas} de alta intención · ${redactadas} respuesta(s) redactada(s)`);
      return {
        resumen: `${convs.length} conversación(es) pendientes; ${altas} con alta intención de compra. ${redactadas ? `Redacté ${redactadas} respuesta(s) para los más calientes.` : "Priorizadas en el Centro de Decisiones."}`,
        recomendaciones: [],
      };
    },
  },

  // ── Inteligencia Comercial: alertas de precio de todo el catálogo (sin IA) ──
  {
    id: "inteligencia",
    nombre: "Inteligencia Comercial",
    rol: "Posición vs. competencia",
    objetivo: "Escanea todo el catálogo vinculado a competidores y alerta dónde estás caro, barato o un rival bajó. Determinístico, 0 tokens.",
    categoria: "Comercial",
    tools: ["alertas_precio"],
    defaultAutonomy: "manual",
    async handler(ctx) {
      const res = await ctx.tool<any>("alertas_precio", {});
      const accionables = (res?.alertas ?? []).filter((a: any) => a.tipo !== "ok");

      const recomendaciones = accionables.slice(0, 15).map((a: any) => ({
        titulo: `${a.producto}: ${etiquetaAlerta(a.tipo)}`,
        detalle: `${a.mensaje} Tu precio: ${a.mi_precio != null ? "$" + a.mi_precio : "s/d"} · Mercado prom.: ${a.mercado_prom != null ? "$" + Math.round(a.mercado_prom) : "s/d"} (${a.competidores} comp.).`,
      }));

      // Guarda el pulso de mercado para que otros agentes lo aprovechen.
      if (res?.productos_monitoreados) {
        await ctx.remember({
          namespace: "mercado", kind: "pulso_precios", key: `pulso:${new Date().toISOString().slice(0, 10)}`,
          value: { caros: res.caros, baratos: res.baratos, competencia_bajo: res.competencia_bajo, monitoreados: res.productos_monitoreados },
          source: "agente-inteligencia", tags: ["precios", "competencia"], confidence: 0.9,
        }).catch(() => {});
      }

      ctx.log(`Monitoreados ${res?.productos_monitoreados ?? 0} · caros ${res?.caros ?? 0} · baratos ${res?.baratos ?? 0} · comp. bajó ${res?.competencia_bajo ?? 0} · 0 tokens`);
      return {
        resumen: accionables.length
          ? `${accionables.length} alerta(s) de precio: ${res.caros} caro(s), ${res.baratos} barato(s), ${res.competencia_bajo} con competencia bajando.`
          : `Sin alertas: revisé ${res?.productos_monitoreados ?? 0} productos con competencia y están bien posicionados.`,
        recomendaciones,
      };
    },
  },

  // ── Seguimiento: re-contacta prospectos y presupuestos que quedaron tibios ──
  {
    id: "seguimiento",
    nombre: "Seguimiento",
    rol: "Re-contacto comercial",
    objetivo: "Persigue lo que quedó sin cerrar: prospectos contactados sin respuesta y presupuestos enviados. Detecta con reglas; propone el recordatorio.",
    categoria: "Comercial",
    tools: ["seguimientos_pendientes", "enviar_whatsapp"],
    defaultAutonomy: "manual",
    async handler(ctx) {
      const pendientes = await ctx.tool<any[]>("seguimientos_pendientes", {});
      if (!pendientes.length) {
        ctx.log("nada para seguir · 0 tokens de IA");
        return { resumen: "Todo al día: no hay prospectos ni presupuestos esperando seguimiento.", recomendaciones: [] };
      }

      const recomendaciones: { titulo: string; detalle: string }[] = [];
      let propuestas = 0;
      for (const s of pendientes) {
        if (s.tipo === "prospecto") {
          const titulo = `${s.nombre} — contactado hace ${s.dias} día${s.dias !== 1 ? "s" : ""} sin respuesta`;
          const detalle = s.telefono
            ? "Hay un prospecto sin respuesta. Preparé un mensaje para revisión humana en Aprobaciones."
            : `No tiene teléfono cargado. Seguir por email u otro canal. Mensaje orientativo: "${s.mensaje_sugerido}"`;
          // Si existe teléfono, la tool crea una acción pendiente; la política
          // del engine bloquea siempre el envío hasta aprobación humana.
          if (s.telefono) {
            await ctx.tool("enviar_whatsapp", { to: s.telefono, texto: s.mensaje_sugerido, prospectoId: s.id });
            propuestas++;
          }
          await ctx.recommend({
            tipo: "seguimiento:prospecto",
            titulo,
            descripcion: `${detalle} Días desde el último contacto: ${s.dias}.`,
            severidad: s.dias >= 14 ? "importante" : "oportunidad",
            entityType: "prospecto",
            entityId: String(s.id),
            origenConfianza: "deterministico",
            dedupKey: `seguimiento:prospecto:${s.id}`,
            evidencia: {
              observado: { dias_sin_respuesta: s.dias, rubro: s.rubro, tiene_telefono: Boolean(s.telefono) },
              recomendacion: s.telefono ? "Revisar y aprobar el borrador de WhatsApp." : "Contactar por un canal alternativo y registrar la interacción.",
            },
            metadata: { origen: "seguimiento:prospectos" },
          });
          recomendaciones.push({ titulo, detalle });
        } else {
          const titulo = `Presupuesto de ${s.cliente} — enviado hace ${s.dias} día${s.dias !== 1 ? "s" : ""}`;
          const detalle = `Está pendiente de respuesta. Mensaje sugerido: "${s.mensaje_sugerido}"`;
          await ctx.recommend({
            tipo: "seguimiento:presupuesto",
            titulo,
            descripcion: `${detalle} Días desde el envío: ${s.dias}. Importe: ${Math.round(s.total).toLocaleString("es-AR")}.`,
            severidad: s.dias >= 10 ? "importante" : "oportunidad",
            entityType: "presupuesto",
            entityId: String(s.id),
            origenConfianza: "deterministico",
            dedupKey: `seguimiento:presupuesto:${s.id}`,
            evidencia: {
              observado: { dias_desde_envio: s.dias, total: s.total },
              recomendacion: "Contactar al cliente, confirmar recepción y detectar objeciones antes de modificar el presupuesto.",
            },
            metadata: { origen: "seguimiento:presupuestos" },
          });
          recomendaciones.push({ titulo, detalle });
        }
      }

      ctx.log(`${pendientes.length} seguimiento(s) · ${propuestas} recordatorio(s) propuesto(s) · 0 tokens de IA`);
      return {
        resumen: `${pendientes.length} cosa(s) para seguir.${propuestas ? ` Propuse ${propuestas} recordatorio(s) por WhatsApp — revisalos en Aprobaciones.` : ""}`,
        recomendaciones,
      };
    },
  },
  // ── Postventa / Fidelización: reseñas y recompra (sin IA para detectar) ──
  {
    id: "postventa",
    nombre: "Postventa / Fidelización",
    rol: "Reseñas y recompra",
    objetivo: "Aprovecha a los que ya compraron: pide reseña tras la entrega, calcula el Customer Score y reactiva a los clientes valiosos en riesgo de abandono.",
    categoria: "Comercial",
    tools: ["oportunidades_postventa", "customer_score"],
    defaultAutonomy: "manual",
    async handler(ctx) {
      const ops = await ctx.tool<any[]>("oportunidades_postventa", {});
      const resenas = ops.filter(o => o.tipo === "resena").length;
      const recompras = ops.filter(o => o.tipo === "recompra").length;
      const recomendaciones = ops.slice(0, 15).map(o => ({
        titulo: `${o.tipo === "resena" ? "⭐ Pedir reseña" : "🔄 Reactivar"} — ${o.nombre}`,
        detalle: `${o.tipo === "resena" ? `Compró hace ${o.dias} días.` : `Sin comprar hace ${o.dias} días (${o.compras} compra/s, ${"$" + Math.round(o.total_gastado).toLocaleString("es-AR")}).`} Mensaje: "${o.mensaje_sugerido}"`,
      }));

      // ── CRM Customer Score (Fase 5B): reactivar clientes VALIOSOS en riesgo ──
      // Emite recomendaciones estructuradas (entidad cliente) para los buenos
      // clientes con riesgo de abandono alto. Top 15 para no hacer ruido.
      let reactivar = 0;
      try {
        const clientes = await ctx.tool<any[]>("customer_score");
        const maxValor = clientes.reduce((mx, c) => Math.max(mx, c.total_gastado), 0);
        const enRiesgo = clientes
          .filter(c => ameritaReactivacion(c, c, { maxValor }))
          .slice(0, 15);
        for (const c of enRiesgo) {
          reactivar++;
          await ctx.recommend({
            tipo: "crm:reactivar", severidad: "importante",
            titulo: `Reactivar cliente valioso: ${c.nombre}`,
            descripcion: `Score ${c.score}/100 · riesgo ${c.riesgo_abandono}. ${c.motivos.join(". ")}. Próxima acción: ${c.proxima_accion}.`,
            entityType: "cliente", entityId: c.key,
            impactoEstimado: c.ticket_promedio || null, // ≈ valor de la próxima compra (real)
            confianza: c.confianza,
            evidencia: {
              observado: { total_gastado: c.total_gastado, compras: c.compras, dias_desde_ultima: c.dias_desde_ultima, ticket_promedio: c.ticket_promedio },
              calculo: { score: c.score, frecuencia_dias: c.frecuencia_dias, riesgo: c.riesgo_abandono },
            },
            metadata: { origen: "postventa:crm", email: c.email, telefono: c.telefono },
          });
        }
      } catch (e: any) {
        ctx.log(`✗ customer_score: ${e?.message ?? "error"}`);
      }

      ctx.log(`${ops.length} oportunidad(es): ${resenas} reseña(s), ${recompras} recompra(s) · ${reactivar} reactivación(es) CRM · 0 tokens de IA`);
      return {
        resumen: `${ops.length} oportunidad(es) de postventa (${resenas} reseñas, ${recompras} recompras)${reactivar ? ` · ${reactivar} cliente(s) valioso(s) en riesgo para reactivar` : ""}.`,
        recomendaciones,
      };
    },
  },

  // ── Oportunidades: venta cruzada (canasta) — sin IA para detectar ──
  {
    id: "oportunidades",
    nombre: "Oportunidades",
    rol: "Venta cruzada",
    objetivo: "Cruza lo que cada cliente compró con los productos que suelen ir juntos y sugiere el complementario que le falta. Con evidencia (canasta), sin inventar.",
    categoria: "Comercial",
    tools: ["oportunidades_venta_cruzada"],
    defaultAutonomy: "manual",
    async handler(ctx) {
      let ops: any[] = [];
      try { ops = await ctx.tool<any[]>("oportunidades_venta_cruzada", { maxPorCliente: 3 }); }
      catch (e: any) { ctx.log(`✗ venta_cruzada: ${e?.message ?? "error"}`); }

      if (!ops.length) {
        ctx.log("sin oportunidades de venta cruzada (poca historia de canasta) · 0 tokens");
        return { resumen: "No hay oportunidades de venta cruzada por ahora (falta historia de compras conjuntas).", recomendaciones: [] };
      }

      // Emite las TOP 15 (mayor co-ocurrencia) para no hacer ruido.
      let emitidas = 0;
      for (const o of ops.slice(0, 15)) {
        emitidas++;
        await ctx.recommend({
          tipo: "venta_cruzada", severidad: "oportunidad",
          titulo: `Venta cruzada: ofrecer "${o.sugerido_nombre ?? o.sugerido}" a ${o.nombre}`,
          descripcion: `Compró un producto que suele ir junto con "${o.sugerido_nombre ?? o.sugerido}" (${o.co} veces juntas). Todavía no lo compró.`,
          entityType: "cliente", entityId: o.email,
          confianza: o.confianza, origenConfianza: "inferencia_media",
          evidencia: { observado: { tiene: o.tiene, co_ocurrencias: o.co }, inferencia: "correlación de canasta, no causalidad" },
          metadata: { origen: "oportunidades:venta_cruzada", sugerido: o.sugerido, email: o.email },
        });
      }

      ctx.log(`${ops.length} oportunidad(es) de venta cruzada · ${emitidas} emitida(s) · 0 tokens de IA`);
      return {
        resumen: `${ops.length} oportunidad(es) de venta cruzada detectada(s)${emitidas ? ` · ${emitidas} en el Centro de Decisiones` : ""}.`,
        recomendaciones: [],
      };
    },
  },
];

function etiquetaAlerta(tipo: string): string {
  return tipo === "caro" ? "estás caro"
    : tipo === "barato" ? "podés subir"
    : tipo === "competencia_bajo" ? "un competidor bajó"
    : "en línea";
}

export function getAgent(id: string): AgentDef | undefined {
  return AGENTS.find(a => a.id === id);
}
