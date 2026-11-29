export const dynamic = "force-dynamic";
export const maxDuration = 60;

import { NextRequest, NextResponse } from "next/server";
import { AGENTS, loadAgentConfigs, runAgent } from "@/lib/agents";
import { esLunesEnArgentina, fechaHoraArgentina } from "@/lib/agents/schedule.logic";

// Cron diario: ejecuta los agentes según su frecuencia configurada.
// "diario" corre todos los días; "semanal" corre los lunes de Argentina.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  // Fail-closed también en preview/desarrollo: nunca dejar el endpoint abierto
  // por olvidar configurar el secreto en un entorno.
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET no configurado" }, { status: 503 });
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ahora = new Date();
  let configs;
  try {
    configs = await loadAgentConfigs();
  } catch (error: any) {
    return NextResponse.json({
      error: "No se pudieron cargar las configuraciones de agentes",
      detalle: error?.message ?? "Error desconocido",
      fecha: ahora.toISOString(),
    }, { status: 500 });
  }

  const esLunes = esLunesEnArgentina(ahora);
  const ejecutados: { agente: string; ok: boolean; ms: number; error?: string }[] = [];

  for (const def of AGENTS) {
    const cfg = configs[def.id];
    if (!cfg?.enabled) continue;
    const toca = cfg.schedule === "diario" || (cfg.schedule === "semanal" && esLunes);
    if (!toca) continue;
    try {
      const r = await runAgent(def, cfg.autonomy);
      ejecutados.push({
        agente: def.id,
        ok: r.ok,
        ms: r.ms,
        ...(r.error ? { error: r.error } : {}),
      });
    } catch (error: any) {
      ejecutados.push({
        agente: def.id,
        ok: false,
        ms: 0,
        error: error?.message ?? "Error desconocido",
      });
    }
  }

  const ok = ejecutados.every(r => r.ok);
  return NextResponse.json({
    ok,
    fecha: ahora.toISOString(),
    fechaArgentina: fechaHoraArgentina(ahora),
    zonaHoraria: "America/Argentina/Buenos_Aires",
    ejecutados,
    fallidos: ejecutados.filter(r => !r.ok).length,
  }, { status: ok ? 200 : 207 });
}
