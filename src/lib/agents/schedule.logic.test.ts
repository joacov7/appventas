import { describe, expect, it } from "vitest";
import { esLunesEnArgentina, fechaHoraArgentina } from "./schedule.logic";

describe("schedule.logic — zona horaria argentina", () => {
  it("no considera lunes un instante que todavía es domingo en Argentina", () => {
    expect(esLunesEnArgentina(new Date("2026-11-30T02:00:00.000Z"))).toBe(false);
  });

  it("considera lunes cuando ya es lunes en Argentina", () => {
    expect(esLunesEnArgentina(new Date("2026-11-30T12:00:00.000Z"))).toBe(true);
  });

  it("expone la fecha local para auditoría", () => {
    expect(fechaHoraArgentina(new Date("2026-11-30T12:00:00.000Z"))).toContain("30/11/26");
  });
});
