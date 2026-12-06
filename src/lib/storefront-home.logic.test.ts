import { describe, it, expect } from "vitest";
import { ordenarCategorias, idsDestacados, ordenarPorIds, sanitizeFicha, FICHA_DEFAULT, FICHA_DEFAULT_MAYORISTA } from "./storefront-home";

const cats = [
  { slug: "mates", name: "Mates" },
  { slug: "bombillas", name: "Bombillas" },
  { slug: "termos", name: "Termos" },
  { slug: "yerba", name: "Yerba" },
];

describe("ordenarCategorias", () => {
  it("sin config: alfabético", () => {
    expect(ordenarCategorias(cats, null).map(c => c.slug)).toEqual(["bombillas", "mates", "termos", "yerba"]);
  });
  it("oculta las hidden", () => {
    const r = ordenarCategorias(cats, { hiddenCategories: ["termos", "yerba"] });
    expect(r.map(c => c.slug)).toEqual(["bombillas", "mates"]);
  });
  it("respeta el orden configurado", () => {
    const r = ordenarCategorias(cats, { categoryOrder: ["yerba", "mates"] });
    expect(r.map(c => c.slug)).toEqual(["yerba", "mates", "bombillas", "termos"]);
  });
  it("destacadas van primero", () => {
    const r = ordenarCategorias(cats, { featuredCategories: ["termos"], categoryOrder: ["yerba"] });
    expect(r[0].slug).toBe("termos");
  });
  it("no muta el input", () => {
    const copia = [...cats];
    ordenarCategorias(cats, { categoryOrder: ["yerba"] });
    expect(cats).toEqual(copia);
  });
});

describe("idsDestacados", () => {
  it("devuelve los ids válidos", () => {
    expect(idsDestacados({ featuredProducts: ["a", "b"] })).toEqual(["a", "b"]);
  });
  it("vacío si no hay", () => {
    expect(idsDestacados(null)).toEqual([]);
    expect(idsDestacados({})).toEqual([]);
  });
});

describe("ordenarPorIds", () => {
  it("respeta el orden de ids", () => {
    const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(ordenarPorIds(items, ["c", "a"]).map(i => i.id)).toEqual(["c", "a", "b"]);
  });
  it("sin ids: intacto", () => {
    const items = [{ id: "a" }, { id: "b" }];
    expect(ordenarPorIds(items, []).map(i => i.id)).toEqual(["a", "b"]);
  });
});

describe("sanitizeFicha", () => {
  it("usa el default cuando no hay nada guardado", () => {
    expect(sanitizeFicha(null, FICHA_DEFAULT)).toEqual(FICHA_DEFAULT);
  });
  it("default mayorista oculta viewers/badges/reposición", () => {
    const f = sanitizeFicha(undefined, FICHA_DEFAULT_MAYORISTA);
    expect(f.showViewers).toBe(false);
    expect(f.showBadges).toBe(false);
    expect(f.showReposicion).toBe(false);
  });
  it("respeta overrides guardados", () => {
    const f = sanitizeFicha({ showViewers: false, stockText: "Entrega inmediata" }, FICHA_DEFAULT);
    expect(f.showViewers).toBe(false);
    expect(f.stockText).toBe("Entrega inmediata");
    expect(f.showStock).toBe(true); // lo no tocado queda en default
  });
  it("siempre devuelve 3 badges con labels editables", () => {
    const f = sanitizeFicha({ badges: [{ label: "12 cuotas", sub: "fijas", enabled: false }] }, FICHA_DEFAULT);
    expect(f.badges).toHaveLength(3);
    expect(f.badges[0]).toEqual({ label: "12 cuotas", sub: "fijas", enabled: false });
    expect(f.badges[1].label).toBe("Envío a todo"); // los faltantes caen al default
  });
  it("ignora tipos inválidos", () => {
    const f = sanitizeFicha({ showViewers: "sí", stockText: 123 }, FICHA_DEFAULT);
    expect(f.showViewers).toBe(true);
    expect(f.stockText).toBe(FICHA_DEFAULT.stockText);
  });
});
