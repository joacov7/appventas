import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

export type PerfilCaptacion = {
  id: string;
  nombre: string;
  descripcion: string;
  configuracion: {
    objetivo: string;
    target_terms: string[];
    adjacent_terms: string[];
    excluded_terms: string[];
    criterios: string[];
  };
  activo: boolean;
};

export const PERFIL_MATES: PerfilCaptacion = {
  id: "mates-regionales",
  nombre: "Mates y regionales",
  descripcion: "Revendedores y comercios con afinidad demostrable por mates, bombillas, termos, cuchillería, materas y regalos regionales.",
  activo: true,
  configuracion: {
    objetivo: "Encontrar comercios que puedan revender mates, bombillas, termos, materas, cuchillería y productos regionales.",
    target_terms: ["mate", "mates", "bombilla", "termo", "matera", "yerba", "regional", "cuchiller", "talabarter", "marroquin", "souvenir", "regalo regional"],
    adjacent_terms: ["regaler", "bazar", "artesan", "camping", "pesca", "parrilla", "asador", "decoracion", "tienda de regalos"],
    excluded_terms: ["farmacia", "consultorio", "estudio juridico", "organismo publico", "municipalidad", "escuela", "inmobiliaria"],
    criterios: ["vende productos iguales o complementarios", "tiene catálogo o publicaciones comerciales", "opera como comercio minorista o mayorista"]
  }
};

export async function listarPerfiles(): Promise<PerfilCaptacion[]> {
  await ensureSchema("captacion");
  await (prisma as any).$executeRawUnsafe(
    `INSERT INTO captacion_perfiles (id,nombre,descripcion,configuracion,activo)
     VALUES ($1,$2,$3,$4::jsonb,TRUE)
     ON CONFLICT (id) DO NOTHING`,
    PERFIL_MATES.id, PERFIL_MATES.nombre, PERFIL_MATES.descripcion, JSON.stringify(PERFIL_MATES.configuracion)
  );
  const rows: any[] = await (prisma as any).$queryRawUnsafe(
    `SELECT id,nombre,descripcion,configuracion,activo FROM captacion_perfiles ORDER BY nombre`
  );
  return rows.map(r => ({...r, configuracion: typeof r.configuracion === "string" ? JSON.parse(r.configuracion) : r.configuracion}));
}

export async function guardarPerfil(input: PerfilCaptacion): Promise<void> {
  await ensureSchema("captacion");
  const config = {
    objetivo: String(input.configuracion?.objetivo ?? "").slice(0, 1000),
    target_terms: Array.isArray(input.configuracion?.target_terms) ? input.configuracion.target_terms.map(x => String(x).trim().toLowerCase()).filter(Boolean).slice(0,100) : [],
    adjacent_terms: Array.isArray(input.configuracion?.adjacent_terms) ? input.configuracion.adjacent_terms.map(x => String(x).trim().toLowerCase()).filter(Boolean).slice(0,100) : [],
    excluded_terms: Array.isArray(input.configuracion?.excluded_terms) ? input.configuracion.excluded_terms.map(x => String(x).trim().toLowerCase()).filter(Boolean).slice(0,100) : [],
    criterios: Array.isArray(input.configuracion?.criterios) ? input.configuracion.criterios.map(x => String(x).trim()).filter(Boolean).slice(0,30) : []
  };
  if (!input.id?.trim() || !input.nombre?.trim() || !config.target_terms.length) throw new Error("El perfil necesita identificador, nombre y al menos un término objetivo.");
  await (prisma as any).$executeRawUnsafe(
    `INSERT INTO captacion_perfiles (id,nombre,descripcion,configuracion,activo)
     VALUES ($1,$2,$3,$4::jsonb,$5)
     ON CONFLICT (id) DO UPDATE SET nombre=EXCLUDED.nombre, descripcion=EXCLUDED.descripcion,
       configuracion=EXCLUDED.configuracion, activo=EXCLUDED.activo, actualizado_en=NOW()`,
    input.id.trim().toLowerCase().replace(/[^a-z0-9-]/g,"-").slice(0,60),
    input.nombre.trim().slice(0,120), input.descripcion?.slice(0,500) ?? null, JSON.stringify(config), input.activo !== false
  );
}

export function evaluarAfinidad(
  prospecto: { nombre?: string|null; rubro?: string|null; website?: string|null; instagram?: string|null; facebook?: string|null; notas?: string|null; evidencia?: any },
  perfil: PerfilCaptacion
): { puntos: number; letra: "A"|"B"|"C"; evidencia: { coincidencias: string[]; excluyentes: string[]; razones: string[] } } {
  const texto = [prospecto.nombre, prospecto.rubro, prospecto.website, prospecto.instagram, prospecto.facebook, prospecto.notas,
    ...(Array.isArray(prospecto.evidencia?.textos) ? prospecto.evidencia.textos : [])]
    .filter(Boolean).join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const coincidencias = perfil.configuracion.target_terms.filter(t => texto.includes(normalizar(t)));
  const adyacentes = perfil.configuracion.adjacent_terms.filter(t => texto.includes(normalizar(t)));
  const excluyentes = perfil.configuracion.excluded_terms.filter(t => texto.includes(normalizar(t)));
  const razones: string[] = [];
  let puntos = 0;
  if (coincidencias.length) { puntos += 60 + Math.min(20, (coincidencias.length-1)*5); razones.push("Coincide con el rubro objetivo"); }
  else if (adyacentes.length) { puntos += 30 + Math.min(10, (adyacentes.length-1)*3); razones.push("Rubro complementario: requiere validar catálogo"); }
  else { razones.push("No hay evidencia suficiente de afinidad con el rubro"); }
  if (prospecto.website) puntos += 5;
  if (prospecto.instagram || prospecto.facebook) puntos += 5;
  if (excluyentes.length) { puntos = Math.max(0, puntos-50); razones.push("Contiene términos de exclusión"); }
  const letra: "A"|"B"|"C" = puntos >= 65 && coincidencias.length > 0 && excluyentes.length === 0 ? "A" : puntos >= 30 && excluyentes.length === 0 ? "B" : "C";
  return {puntos, letra, evidencia:{coincidencias:[...coincidencias,...adyacentes],excluyentes,razones}};
}
