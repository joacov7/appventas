import { describe, expect, it } from "vitest";
import { evaluarAfinidad, PERFIL_MATES, type PerfilCaptacion } from "@/lib/services/perfiles-captacion.service";

describe("evaluarAfinidad", () => {
  it("prioriza evidencia directa del rubro configurado", () => {
    const r = evaluarAfinidad({nombre:"Casa del Mate",rubro:"Regalería",website:"https://casadelmate.com"},PERFIL_MATES);
    expect(r.letra).toBe("A");
    expect(r.evidencia.coincidencias).toContain("mate");
  });

  it("no convierte un negocio genérico en oportunidad A por tener web o redes", () => {
    const r = evaluarAfinidad({nombre:"Estudio Contable Centro",rubro:"Oficina",website:"https://estudiocentro.com",instagram:"https://instagram.com/estudio"},PERFIL_MATES);
    expect(r.letra).toBe("C");
  });

  it("penaliza rubros excluidos aunque tengan coincidencias", () => {
    const r = evaluarAfinidad({nombre:"Municipalidad Casa del Mate",rubro:"Organismo público"},PERFIL_MATES);
    expect(r.letra).toBe("C");
    expect(r.evidencia.excluyentes.length).toBeGreaterThan(0);
  });

  it("permite evaluar otro proyecto sin cambiar la lógica", () => {
    const alarmas: PerfilCaptacion = {
      id:"alarmas-camaras",nombre:"Alarmas y cámaras",descripcion:"Instaladores y comercios del rubro",activo:true,
      configuracion:{objetivo:"Encontrar instaladores y comercios de seguridad",target_terms:["alarma","camaras","videovigilancia"],adjacent_terms:["electricista","seguridad electronica"],excluded_terms:["farmacia"],criterios:[]}
    };
    const r=evaluarAfinidad({nombre:"Seguridad Integral",rubro:"Alarmas y cámaras"},alarmas);
    expect(r.letra).toBe("A");
    expect(evaluarAfinidad({nombre:"Seguridad Integral",rubro:"Alarmas y cámaras"},PERFIL_MATES).letra).toBe("C");
  });

  it("usa el texto público del sitio como evidencia, no solo el nombre", () => {
    const r=evaluarAfinidad({nombre:"Comercial Norte",rubro:"Comercio",evidencia:{textos:["Vendemos mates de acero, bombillas y termos"]}},PERFIL_MATES);
    expect(r.letra).toBe("A");
    expect(r.evidencia.coincidencias).toContain("bombilla");
  });
});
