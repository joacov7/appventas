import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, executeMock } = vi.hoisted(() => {
  const executeMock = vi.fn();
  const prismaMock = {
    $queryRawUnsafe: vi.fn(),
    $executeRawUnsafe: vi.fn(),
    $transaction: vi.fn(),
  };
  return { prismaMock, executeMock };
});

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/db/schema", () => ({ ensureSchema: vi.fn() }));
vi.mock("@/lib/telefono", () => ({
  normalizarTelefonoAR: (value: string) => value.replace(/\\D/g, ""),
}));

import { deduplicarProspectos } from "./dedup.service";

type Prospecto = {
  id: number;
  nombre: string;
  rubro?: string | null;
  direccion?: string | null;
  telefono?: string | null;
  telefono_norm?: string | null;
  website?: string | null;
  instagram?: string | null;
  facebook?: string | null;
  email?: string | null;
  provincia?: string | null;
  lat?: number | null;
  lon?: number | null;
  estado?: string;
  mensaje_abordaje?: string | null;
};

function prospecto(id: number, overrides: Partial<Prospecto> = {}): Prospecto {
  return {
    id,
    nombre: "Taller Norte",
    telefono: "03444 15-123456",
    telefono_norm: "0344415123456",
    provincia: "Entre Ríos",
    direccion: "San Martín 123",
    lat: -33.14,
    lon: -59.31,
    estado: "nuevo",
    ...overrides,
  };
}

describe("deduplicarProspectos", () => {
  let filas: Prospecto[];

  beforeEach(() => {
    vi.clearAllMocks();
    filas = [];
    executeMock.mockReset();

    prismaMock.$queryRawUnsafe.mockImplementation(async (sql: string) => {
      if (sql.includes("SELECT id, telefono FROM prospectos")) return [];
      if (sql.includes("SELECT id, nombre, rubro")) return filas;
      return [];
    });
    prismaMock.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({ $executeRawUnsafe: executeMock }),
    );
  });

  it("fusiona el mismo negocio con teléfono, nombre y ubicación coincidentes", async () => {
    filas = [
      prospecto(1),
      prospecto(2, { direccion: "SAN MARTIN 123", lat: -33.1403 }),
    ];

    const resultado = await deduplicarProspectos();

    expect(resultado.total_fusionados).toBe(1);
    expect(resultado.fusionados_por_telefono).toBe(1);
    expect(executeMock.mock.calls.some(([sql]) => String(sql).includes("DELETE FROM prospectos"))).toBe(true);
  });

  it("mantiene separadas dos sucursales a más de 200 metros aunque compartan teléfono y nombre", async () => {
    filas = [
      prospecto(1),
      prospecto(2, { direccion: "Belgrano 900", lon: -59.305 }),
    ];

    const resultado = await deduplicarProspectos();

    expect(resultado.total_fusionados).toBe(0);
    expect(executeMock).not.toHaveBeenCalled();
  });

  it("no fusiona negocios con nombres diferentes aunque compartan teléfono y ubicación", async () => {
    filas = [
      prospecto(1),
      prospecto(2, { nombre: "Comercial del Centro" }),
    ];

    const resultado = await deduplicarProspectos();

    expect(resultado.total_fusionados).toBe(0);
    expect(executeMock).not.toHaveBeenCalled();
  });

  it("fusiona registros sin coordenadas cuando coinciden nombre, teléfono y dirección normalizada", async () => {
    filas = [
      prospecto(1, { lat: null, lon: null, direccion: "Av. San Martín 123" }),
      prospecto(2, { lat: null, lon: null, direccion: "AV SAN MARTIN 123" }),
    ];

    const resultado = await deduplicarProspectos();

    expect(resultado.fusionados_por_telefono).toBe(1);
    expect(resultado.total_fusionados).toBe(1);
  });

  it("no fusiona registros sin coordenadas cuando sus direcciones son distintas", async () => {
    filas = [
      prospecto(1, { lat: null, lon: null, direccion: "San Martín 123" }),
      prospecto(2, { lat: null, lon: null, direccion: "Belgrano 900" }),
    ];

    const resultado = await deduplicarProspectos();

    expect(resultado.total_fusionados).toBe(0);
    expect(executeMock).not.toHaveBeenCalled();
  });

  it("reasigna las interacciones al ganador antes de borrar el duplicado, dentro de una transacción", async () => {
    filas = [prospecto(10), prospecto(20)];

    await deduplicarProspectos();

    const llamadas = executeMock.mock.calls.map(([sql, ...params]) => ({
      sql: String(sql),
      params,
    }));
    const moverHistorial = llamadas.findIndex(({ sql }) =>
      sql.includes("UPDATE prospecto_interacciones"),
    );
    const borrarDuplicado = llamadas.findIndex(({ sql }) =>
      sql.includes("DELETE FROM prospectos"),
    );

    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(moverHistorial).toBeGreaterThanOrEqual(0);
    expect(borrarDuplicado).toBeGreaterThan(moverHistorial);
    expect(llamadas[moverHistorial].params).toEqual([20, 10]);
  });
});
