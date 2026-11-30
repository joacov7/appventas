import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { listarPerfiles, guardarPerfil, type PerfilCaptacion } from "@/lib/services/perfiles-captacion.service";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({error:"Sin autorización"},{status:401});
  try { return NextResponse.json(await listarPerfiles()); }
  catch (e:any) { return NextResponse.json({error:e?.message ?? "No se pudieron cargar los perfiles"},{status:500}); }
}

export async function POST(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({error:"Sin autorización"},{status:401});
  try {
    const perfil = await req.json() as PerfilCaptacion;
    await guardarPerfil(perfil);
    return NextResponse.json({ok:true, perfiles:await listarPerfiles()});
  } catch (e:any) {
    return NextResponse.json({error:e?.message ?? "No se pudo guardar el perfil"},{status:400});
  }
}
