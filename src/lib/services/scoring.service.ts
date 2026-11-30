import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";
import { PERFIL_MATES, listarPerfiles, evaluarAfinidad, type PerfilCaptacion } from "@/lib/services/perfiles-captacion.service";

export interface Puntuado { puntos: number; letra: "A" | "B" | "C"; evidencia?: any }

// Compatibilidad con consumidores anteriores: sin perfil explícito se usa el perfil base de mates.
export function puntuarProspecto(p: {
  tipo_cliente?: string|null; rubro?: string|null; nombre?: string|null;
  telefono?: string|null; email?: string|null; website?: string|null;
  instagram?: string|null; facebook?: string|null; estado?: string|null;
}, perfil: PerfilCaptacion = PERFIL_MATES): Puntuado {
  if (p.estado === "descartado") return {puntos:0,letra:"C",evidencia:{razones:["Prospecto descartado"]}};
  const r=evaluarAfinidad(p,perfil);
  // Contactabilidad se mide aparte y no puede convertir un prospecto irrelevante en A.
  const contacto=(p.telefono?5:0)+(p.email?5:0);
  return {puntos:Math.min(100,r.puntos+contacto),letra:r.letra,evidencia:r.evidencia};
}

export async function puntuarTodos(): Promise<{ total: number; A: number; B: number; C: number }> {
  await ensureSchema("captacion");
  const perfiles=await listarPerfiles();
  const porId=new Map<string,PerfilCaptacion>(perfiles.map(p=>[p.id,p]));
  porId.set(PERFIL_MATES.id,porId.get(PERFIL_MATES.id) ?? PERFIL_MATES);
  // Los registros históricos se asignan al perfil base, sin perder datos.
  await (prisma as any).$executeRawUnsafe(
    `UPDATE prospectos SET perfil_id=$1 WHERE perfil_id IS NULL OR perfil_id=''`,
    PERFIL_MATES.id
  );
  const filas:any[]=await (prisma as any).$queryRawUnsafe(
    `SELECT id, perfil_id, tipo_cliente, nombre, rubro, telefono, email, website, instagram, facebook, estado, notas, evidencia FROM prospectos`
  );
  const conteo={A:0,B:0,C:0};
  const pares=filas.map(f=>{
    const perfil=porId.get(f.perfil_id) ?? PERFIL_MATES;
    const r=puntuarProspecto(f,perfil);
    conteo[r.letra]++;
    return {id:Number(f.id),puntos:r.puntos,letra:r.letra,evidencia:JSON.stringify(r.evidencia ?? {})};
  });
  const CHUNK=200;
  for(let i=0;i<pares.length;i+=CHUNK){
    const lote=pares.slice(i,i+CHUNK),values:string[]=[],params:any[]=[];let j=1;
    for(const p of lote){values.push(`($${j++}::int,$${j++}::int,$${j++}::text,$${j++}::jsonb)`);params.push(p.id,p.puntos,p.letra,p.evidencia);}
    await (prisma as any).$executeRawUnsafe(
      `UPDATE prospectos AS p SET puntos=v.puntos,puntaje=v.letra,evidencia=v.evidencia
       FROM (VALUES ${values.join(",")}) AS v(id,puntos,letra,evidencia) WHERE p.id=v.id`,...params
    );
  }
  return {total:pares.length,...conteo};
}
