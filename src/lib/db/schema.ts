import { prisma } from "@/lib/prisma";

/**
 * Fuente única de verdad del esquema "crudo" (tablas en español que conviven
 * con los modelos Prisma). Antes cada endpoint/servicio repetía su propio
 * `CREATE TABLE IF NOT EXISTS ...`; ahora todo el DDL vive acá.
 *
 * Es 100% idempotente: usa `IF NOT EXISTS` en tablas, columnas y constraints,
 * así que ejecutarlo nunca altera ni borra datos existentes en producción.
 * Sirve tanto para bases nuevas (crea todo) como para la actual (no hace nada).
 *
 * Uso: `await ensureSchema("ambito")` o `await ensureSchema()` para todo.
 */

type Ambito =
  | "config"
  | "catalogo"
  | "fabricantes"
  | "personalizados"
  | "ventas_registradas"
  | "cotizador"
  | "pricing"
  | "inteligencia"
  | "captacion"
  | "rutas_comerciales"
  | "marketing"
  | "ventas"
  | "whatsapp"
  | "agentes"
  | "memoria"
  | "deposito"
  | "ordenes"
  | "usuarios"
  | "clientes"
  | "premium"
  | "ia";

// Cada entrada es una sentencia DDL idempotente. Se ejecutan en orden para
// respetar dependencias (una tabla referenciada antes de la que la referencia).
const DDL: Record<Ambito, string[]> = {
  // ─── Configuración clave-valor compartida ────────────────────────────────
  config: [
    `CREATE TABLE IF NOT EXISTS catalog_config (
      tipo TEXT PRIMARY KEY,
      config JSONB NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  ],

  // ─── Catálogo extendido (combos) ─────────────────────────────────────────
  catalogo: [
    `CREATE TABLE IF NOT EXISTS combos (
      id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT,
      image_urls JSONB DEFAULT '[]',
      active BOOLEAN DEFAULT TRUE,
      precio_venta DECIMAL(12,2),
      precio_mayorista DECIMAL(12,2),
      precio_manual BOOLEAN DEFAULT FALSE,
      product_id TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    // Columnas agregadas luego (bases existentes).
    `ALTER TABLE combos ADD COLUMN IF NOT EXISTS precio_mayorista DECIMAL(12,2)`,
    `ALTER TABLE combos ADD COLUMN IF NOT EXISTS product_id TEXT`,
    `CREATE TABLE IF NOT EXISTS combo_items (
      id SERIAL PRIMARY KEY,
      combo_id TEXT NOT NULL REFERENCES combos(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL,
      variant_id TEXT,
      quantity INTEGER NOT NULL DEFAULT 1
    )`,
  ],

  // ─── Fabricantes / proveedores (multi-fabricante configurable) ───────────
  // Permite dar de alta proveedores y sus reglas de precio desde el admin,
  // sin tocar código. Un producto se asocia opcionalmente a un fabricante.
  fabricantes: [
    `CREATE TABLE IF NOT EXISTS fabricantes (
      id SERIAL PRIMARY KEY,
      nombre TEXT NOT NULL,
      contacto_nombre TEXT,
      whatsapp TEXT,
      email TEXT,
      sitio_web TEXT,
      -- Reglas de precio configurables (porcentajes)
      margen_pct NUMERIC(6,2) NOT NULL DEFAULT 0,
      descuento_b2b_pct NUMERIC(6,2) NOT NULL DEFAULT 0,
      recargo_medios_pago_pct NUMERIC(6,2) NOT NULL DEFAULT 0,
      moneda TEXT NOT NULL DEFAULT 'ARS',
      notas TEXT,
      activo BOOLEAN NOT NULL DEFAULT TRUE,
      creado_en TIMESTAMPTZ DEFAULT now(),
      actualizado_en TIMESTAMPTZ DEFAULT now()
    )`,
    // Asocia un producto del catálogo (id de Prisma, TEXT) a un fabricante.
    // Tabla puente para no tocar el modelo Product de Prisma.
    `CREATE TABLE IF NOT EXISTS producto_fabricante (
      product_id TEXT PRIMARY KEY,
      fabricante_id INT NOT NULL REFERENCES fabricantes(id) ON DELETE CASCADE,
      costo_proveedor NUMERIC(12,2),
      codigo_proveedor TEXT,
      creado_en TIMESTAMPTZ DEFAULT now()
    )`,
  ],

  // ─── Modelos base para mockups de personalizados ─────────────────────────
  personalizados: [
    `CREATE TABLE IF NOT EXISTS modelos_personalizados (
      id SERIAL PRIMARY KEY,
      nombre TEXT NOT NULL,
      categoria TEXT NOT NULL DEFAULT 'mate',
      imagen_url TEXT NOT NULL,
      activo BOOLEAN NOT NULL DEFAULT TRUE,
      orden INT NOT NULL DEFAULT 0,
      creado_en TIMESTAMPTZ DEFAULT now()
    )`,
  ],

  // ─── Ventas registradas fuera de la web (manual + presupuestos cerrados) ──
  // La tienda web ya guarda sus ventas en `orders`. Esta tabla suma las ventas
  // por WhatsApp/mostrador/mayorista/presupuesto para que Postventa y Finanzas
  // las vean también.
  ventas_registradas: [
    `CREATE TABLE IF NOT EXISTS ventas (
      id SERIAL PRIMARY KEY,
      cliente_nombre TEXT,
      cliente_email TEXT,
      cliente_telefono TEXT,
      canal TEXT NOT NULL DEFAULT 'manual',
      total NUMERIC(12,2) NOT NULL DEFAULT 0,
      detalle JSONB NOT NULL DEFAULT '[]',
      origen TEXT NOT NULL DEFAULT 'manual',
      presupuesto_id INT UNIQUE,
      fecha DATE NOT NULL DEFAULT CURRENT_DATE,
      creado_en TIMESTAMPTZ DEFAULT now()
    )`,
  ],

  // ─── Presupuestos emitidos por el Cotizador ──────────────────────────────
  cotizador: [
    `CREATE TABLE IF NOT EXISTS presupuestos (
      id SERIAL PRIMARY KEY,
      cliente_nombre TEXT,
      cliente_empresa TEXT,
      canal TEXT NOT NULL DEFAULT 'minorista',
      medio_pago TEXT,
      items JSONB NOT NULL DEFAULT '[]',
      subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
      descuento_pct NUMERIC(6,2) NOT NULL DEFAULT 0,
      total NUMERIC(12,2) NOT NULL DEFAULT 0,
      estado TEXT NOT NULL DEFAULT 'borrador',
      notas TEXT,
      creado_en TIMESTAMPTZ DEFAULT now(),
      actualizado_en TIMESTAMPTZ DEFAULT now()
    )`,
  ],

  // ─── Precios y su historial ──────────────────────────────────────────────
  pricing: [
    `CREATE TABLE IF NOT EXISTS product_pricing (
      product_id TEXT PRIMARY KEY,
      costo DECIMAL(12,2),
      precio_minorista DECIMAL(12,2),
      precio_mayorista DECIMAL(12,2),
      precio_distribuidor DECIMAL(12,2),
      minorista_manual BOOLEAN DEFAULT FALSE,
      mayorista_manual BOOLEAN DEFAULT FALSE,
      distribuidor_manual BOOLEAN DEFAULT FALSE,
      precios_medios_pago JSONB DEFAULT '{}',
      descuento_pct DECIMAL(5,2),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    // Descuento por producto (oferta con cartelito); bases existentes.
    `ALTER TABLE product_pricing ADD COLUMN IF NOT EXISTS descuento_pct DECIMAL(5,2)`,
    `CREATE TABLE IF NOT EXISTS price_history (
      id SERIAL PRIMARY KEY,
      product_id TEXT NOT NULL,
      campo TEXT NOT NULL,
      valor_anterior DECIMAL(12,2),
      valor_nuevo DECIMAL(12,2),
      usuario TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
  ],

  // ─── Inteligencia comercial (competencia) ────────────────────────────────
  // Nota: estas dos tablas ya existían en producción sin DDL en el código.
  // El CREATE IF NOT EXISTS refleja su estructura real reconstruida desde el
  // uso; en la base actual no la altera (ya existe), sólo aplica a bases nuevas.
  inteligencia: [
    `CREATE TABLE IF NOT EXISTS tiendas_competidoras (
      id SERIAL PRIMARY KEY,
      nombre TEXT NOT NULL,
      url TEXT UNIQUE NOT NULL,
      plataforma TEXT DEFAULT 'desconocido',
      activa BOOLEAN DEFAULT TRUE,
      ultimo_scrape TIMESTAMPTZ,
      creado_en TIMESTAMPTZ DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS productos_competidores (
      id SERIAL PRIMARY KEY,
      tienda_id INT NOT NULL REFERENCES tiendas_competidoras(id) ON DELETE CASCADE,
      product_id TEXT,
      nombre TEXT NOT NULL,
      precio NUMERIC(12,2),
      precio_anterior NUMERIC(12,2),
      costo NUMERIC(12,2),
      categoria TEXT,
      imagen TEXT,
      url TEXT NOT NULL,
      disponible BOOLEAN DEFAULT TRUE,
      ultima_vez TIMESTAMPTZ DEFAULT now()
    )`,
    // Constraint único usado por el upsert masivo del scraper.
    `DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'productos_competidores_tienda_url_unique'
      ) THEN
        ALTER TABLE productos_competidores
          ADD CONSTRAINT productos_competidores_tienda_url_unique UNIQUE (tienda_id, url);
      END IF;
    END $$`,
    `CREATE TABLE IF NOT EXISTS producto_competidor_links (
      id            SERIAL PRIMARY KEY,
      product_id    TEXT NOT NULL,
      competidor_id INT NOT NULL REFERENCES productos_competidores(id) ON DELETE CASCADE,
      estado        TEXT NOT NULL DEFAULT 'confirmado',
      creado_en     TIMESTAMPTZ DEFAULT now(),
      UNIQUE (product_id, competidor_id)
    )`,
    `CREATE EXTENSION IF NOT EXISTS pg_trgm`,
  ],

  // ─── Captación / prospección B2B ─────────────────────────────────────────
  captacion: [
    `CREATE TABLE IF NOT EXISTS captacion_perfiles (
      id TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      descripcion TEXT,
      configuracion JSONB NOT NULL DEFAULT '{}',
      activo BOOLEAN NOT NULL DEFAULT TRUE,
      creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE TABLE IF NOT EXISTS prospectos (
      id        SERIAL PRIMARY KEY,
      nombre    TEXT NOT NULL,
      rubro     TEXT,
      direccion TEXT,
      telefono  TEXT,
      website   TEXT,
      provincia TEXT,
      lat       DOUBLE PRECISION,
      lon       DOUBLE PRECISION,
      osm_id    TEXT UNIQUE,
      estado    TEXT DEFAULT 'nuevo',
      notas     TEXT,
      creado_en TIMESTAMPTZ DEFAULT now()
    )`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS instagram TEXT`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS facebook TEXT`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS mensaje_abordaje TEXT`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS contactado_en TIMESTAMPTZ`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS ultimo_seguimiento_en TIMESTAMPTZ`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS email TEXT`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS telefono_norm TEXT`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS puntaje TEXT`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS enriquecido_en TIMESTAMPTZ`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS puntos INT`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS sin_whatsapp BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS tipo_cliente TEXT`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS perfil_id TEXT`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS segmento TEXT`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS origen TEXT`,
    `ALTER TABLE prospectos ADD COLUMN IF NOT EXISTS evidencia JSONB NOT NULL DEFAULT '{}'`,
    `CREATE INDEX IF NOT EXISTS idx_prospectos_perfil ON prospectos(perfil_id)`,
    `CREATE INDEX IF NOT EXISTS idx_prospectos_puntos ON prospectos(puntos DESC NULLS LAST)`,
    // Historial de interacciones por prospecto (quién/cuándo/qué se le dijo).
    `CREATE TABLE IF NOT EXISTS prospecto_interacciones (
      id BIGSERIAL PRIMARY KEY,
      prospecto_id INT NOT NULL,
      tipo TEXT NOT NULL,
      canal TEXT,
      detalle TEXT,
      creado_en TIMESTAMPTZ DEFAULT now()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_interacciones_prospecto ON prospecto_interacciones(prospecto_id, creado_en DESC)`,
    // Índices para filtrar la cartera a escala (estado/rubro/provincia) y priorizar contactables.
    `CREATE INDEX IF NOT EXISTS idx_prospectos_estado ON prospectos(estado)`,
    `CREATE INDEX IF NOT EXISTS idx_prospectos_telnorm ON prospectos(telefono_norm)`,
    `CREATE INDEX IF NOT EXISTS idx_prospectos_rubro ON prospectos(rubro)`,
    `CREATE INDEX IF NOT EXISTS idx_prospectos_provincia ON prospectos(provincia)`,
    `CREATE INDEX IF NOT EXISTS idx_prospectos_creado ON prospectos(creado_en DESC)`,
    `CREATE TABLE IF NOT EXISTS mayorista_solicitudes (
      id SERIAL PRIMARY KEY,
      nombre TEXT NOT NULL,
      empresa TEXT,
      telefono TEXT NOT NULL,
      email TEXT NOT NULL,
      mensaje TEXT,
      estado TEXT NOT NULL DEFAULT 'pendiente',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `ALTER TABLE mayorista_solicitudes ADD COLUMN IF NOT EXISTS segmento TEXT NOT NULL DEFAULT 'comercio_revendedor'`,
    `ALTER TABLE mayorista_solicitudes ADD COLUMN IF NOT EXISTS intereses TEXT`,
    `ALTER TABLE mayorista_solicitudes ADD COLUMN IF NOT EXISTS provincia TEXT`,
    `ALTER TABLE mayorista_solicitudes ADD COLUMN IF NOT EXISTS origen TEXT NOT NULL DEFAULT 'landing_mayoristas'`,
    `ALTER TABLE mayorista_solicitudes ADD COLUMN IF NOT EXISTS consentimiento_contacto BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE mayorista_solicitudes ALTER COLUMN email DROP NOT NULL`,
    `ALTER TABLE mayorista_solicitudes ALTER COLUMN telefono DROP NOT NULL`,
    // Captación social: enums y tablas equivalentes a los modelos Prisma.
    `DO $ BEGIN CREATE TYPE "SocialPlatform" AS ENUM ('FACEBOOK','INSTAGRAM'); EXCEPTION WHEN duplicate_object THEN NULL; END $`,
    `DO $ BEGIN CREATE TYPE "ProspectIntent" AS ENUM ('BUYING_NOW','ASKING_PRICE','ASKING_RECOMMENDATION','LOOKING_FOR_RESELLER','WHOLESALE_INTEREST','COMPLAINT','GENERAL_INTEREST','IRRELEVANT','UNKNOWN'); EXCEPTION WHEN duplicate_object THEN NULL; END $`,
    `DO $ BEGIN CREATE TYPE "ProspectSegment" AS ENUM ('RETAIL_BUYER','RESELLER','RETAIL_STORE','WHOLESALER','MAKER','UNKNOWN'); EXCEPTION WHEN duplicate_object THEN NULL; END $`,
    `DO $ BEGIN CREATE TYPE "SocialProspectStatus" AS ENUM ('NEW','REVIEWED','QUALIFIED','CONTACT_APPROVED','CONTACTED','REPLIED','WON','LOST','DISMISSED','DO_NOT_CONTACT'); EXCEPTION WHEN duplicate_object THEN NULL; END $`,
    `DO $ BEGIN CREATE TYPE "ContactPermission" AS ENUM ('NOT_GRANTED','PUBLIC_REPLY_ONLY','USER_INITIATED_DM','EXPLICIT_OPT_IN'); EXCEPTION WHEN duplicate_object THEN NULL; END $`,
    `DO $ BEGIN CREATE TYPE "CaptureRunStatus" AS ENUM ('QUEUED','RUNNING','SUCCEEDED','PARTIAL','FAILED'); EXCEPTION WHEN duplicate_object THEN NULL; END $`,
    `CREATE TABLE IF NOT EXISTS social_capture_sources (
      id TEXT PRIMARY KEY,
      platform "SocialPlatform" NOT NULL,
      name TEXT NOT NULL,
      "sourceUrl" TEXT NOT NULL UNIQUE,
      "sourceType" TEXT NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      "lastRunAt" TIMESTAMP(3),
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS social_capture_sources_platform_active_idx ON social_capture_sources(platform, active)`,
    `ALTER TABLE social_capture_sources ADD COLUMN IF NOT EXISTS input JSONB NOT NULL DEFAULT '{}'`,
    `CREATE TABLE IF NOT EXISTS social_capture_runs (
      id TEXT PRIMARY KEY,
      "sourceId" TEXT REFERENCES social_capture_sources(id) ON DELETE SET NULL,
      platform "SocialPlatform" NOT NULL,
      "actorId" TEXT NOT NULL,
      "actorRunId" TEXT UNIQUE,
      status "CaptureRunStatus" NOT NULL DEFAULT 'QUEUED',
      "itemsFetched" INTEGER NOT NULL DEFAULT 0,
      "itemsCreated" INTEGER NOT NULL DEFAULT 0,
      "itemsUpdated" INTEGER NOT NULL DEFAULT 0,
      "errorMessage" TEXT,
      "startedAt" TIMESTAMP(3),
      "finishedAt" TIMESTAMP(3),
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS social_capture_runs_status_created_idx ON social_capture_runs(status, "createdAt")`,
    `CREATE TABLE IF NOT EXISTS social_prospects (
      id TEXT PRIMARY KEY,
      platform "SocialPlatform" NOT NULL,
      "externalAuthorId" TEXT,
      "authorHandle" TEXT,
      "authorName" TEXT,
      "profileUrl" TEXT,
      "sourcePostUrl" TEXT NOT NULL,
      "sourcePostId" TEXT,
      "externalCommentId" TEXT NOT NULL,
      "commentText" TEXT NOT NULL,
      "commentCreatedAt" TIMESTAMP(3),
      intent "ProspectIntent" NOT NULL DEFAULT 'UNKNOWN',
      segment "ProspectSegment" NOT NULL DEFAULT 'UNKNOWN',
      score INTEGER NOT NULL DEFAULT 0,
      "scoreReasons" JSONB,
      "detectedProducts" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
      "aiSummary" TEXT,
      "suggestedReply" TEXT,
      status "SocialProspectStatus" NOT NULL DEFAULT 'NEW',
      "contactPermission" "ContactPermission" NOT NULL DEFAULT 'NOT_GRANTED',
      "contactedAt" TIMESTAMP(3),
      "convertedAt" TIMESTAMP(3),
      "sourceActor" TEXT,
      "captureRunId" TEXT REFERENCES social_capture_runs(id) ON DELETE SET NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT social_prospects_platform_externalCommentId_key UNIQUE(platform, "externalCommentId")
    )`,
    `CREATE INDEX IF NOT EXISTS social_prospects_status_score_created_idx ON social_prospects(status, score, "createdAt")`,
    `CREATE INDEX IF NOT EXISTS social_prospects_intent_segment_score_idx ON social_prospects(intent, segment, score)`,
    `CREATE INDEX IF NOT EXISTS social_prospects_platform_commentCreatedAt_idx ON social_prospects(platform, "commentCreatedAt")`,
    `CREATE TABLE IF NOT EXISTS social_prospect_events (
      id TEXT PRIMARY KEY,
      "prospectId" TEXT NOT NULL REFERENCES social_prospects(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      note TEXT,
      metadata JSONB,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS social_prospect_events_prospect_created_idx ON social_prospect_events("prospectId", "createdAt")`,
  ],

  // ─── Rutas comerciales vinculadas a Captación ───────────────────────────
  rutas_comerciales: [
    `CREATE TABLE IF NOT EXISTS rutas_comerciales (
      id BIGSERIAL PRIMARY KEY,
      nombre TEXT NOT NULL,
      fecha_inicio DATE,
      fecha_fin DATE,
      origen TEXT,
      estado TEXT NOT NULL DEFAULT 'borrador',
      prospectos_ids JSONB NOT NULL DEFAULT '[]',
      orden_ids JSONB NOT NULL DEFAULT '[]',
      km_estimados NUMERIC(10,2),
      costo_estimado NUMERIC(12,2) NOT NULL DEFAULT 0,
      notas TEXT,
      creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `ALTER TABLE rutas_comerciales ADD COLUMN IF NOT EXISTS km_reales NUMERIC(10,2)`,
    `ALTER TABLE rutas_comerciales ADD COLUMN IF NOT EXISTS costo_real NUMERIC(12,2) NOT NULL DEFAULT 0`,
    `ALTER TABLE rutas_comerciales ADD COLUMN IF NOT EXISTS gasto_combustible NUMERIC(12,2) NOT NULL DEFAULT 0`,
    `ALTER TABLE rutas_comerciales ADD COLUMN IF NOT EXISTS gasto_alojamiento NUMERIC(12,2) NOT NULL DEFAULT 0`,
    `ALTER TABLE rutas_comerciales ADD COLUMN IF NOT EXISTS gasto_comidas NUMERIC(12,2) NOT NULL DEFAULT 0`,
    `ALTER TABLE rutas_comerciales ADD COLUMN IF NOT EXISTS gasto_peajes NUMERIC(12,2) NOT NULL DEFAULT 0`,
    `ALTER TABLE rutas_comerciales ADD COLUMN IF NOT EXISTS gasto_otros NUMERIC(12,2) NOT NULL DEFAULT 0`,
    `CREATE TABLE IF NOT EXISTS rutas_comerciales_visitas (
      id BIGSERIAL PRIMARY KEY,
      ruta_id BIGINT NOT NULL REFERENCES rutas_comerciales(id) ON DELETE CASCADE,
      prospecto_id INT NOT NULL REFERENCES prospectos(id) ON DELETE CASCADE,
      orden INT NOT NULL DEFAULT 0,
      resultado TEXT NOT NULL DEFAULT 'pendiente',
      venta_total NUMERIC(12,2) NOT NULL DEFAULT 0,
      notas TEXT,
      visitado_en TIMESTAMPTZ,
      actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (ruta_id, prospecto_id)
    )`,
    `ALTER TABLE rutas_comerciales_visitas ADD COLUMN IF NOT EXISTS venta_origen TEXT`,
    `ALTER TABLE rutas_comerciales_visitas ADD COLUMN IF NOT EXISTS venta_referencia TEXT`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_rutas_visita_venta_unica ON rutas_comerciales_visitas(venta_origen, venta_referencia) WHERE venta_origen IS NOT NULL AND venta_referencia IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS idx_rutas_comerciales_visitas_ruta ON rutas_comerciales_visitas(ruta_id, orden)`,
    `CREATE INDEX IF NOT EXISTS idx_rutas_comerciales_fecha ON rutas_comerciales(fecha_inicio DESC)`,
  ],

  // ─── Marketing (newsletter, referidos) ───────────────────────────────────
  marketing: [
    `CREATE TABLE IF NOT EXISTS suscriptores_newsletter (
      id          SERIAL PRIMARY KEY,
      email       TEXT NOT NULL UNIQUE,
      nombre      TEXT,
      estado      TEXT NOT NULL DEFAULT 'activo',
      cupon_code  TEXT,
      creado_en   TIMESTAMPTZ DEFAULT now(),
      baja_en     TIMESTAMPTZ
    )`,
    `CREATE TABLE IF NOT EXISTS referidos (
      id          SERIAL PRIMARY KEY,
      email       TEXT NOT NULL UNIQUE,
      codigo      TEXT NOT NULL UNIQUE,
      usos        INT NOT NULL DEFAULT 0,
      activo      BOOLEAN NOT NULL DEFAULT true,
      creado_en   TIMESTAMPTZ DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS referido_usos (
      id              SERIAL PRIMARY KEY,
      codigo          TEXT NOT NULL,
      email_comprador TEXT,
      order_id        TEXT,
      descuento_pct   NUMERIC(5,2),
      creado_en       TIMESTAMPTZ DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS referido_pedidos (
      order_id        TEXT PRIMARY KEY,
      codigo          TEXT NOT NULL,
      email_comprador TEXT,
      descuento_pct   NUMERIC(5,2) NOT NULL DEFAULT 0,
      creado_en       TIMESTAMPTZ DEFAULT now()
    )`,
  ],

  // ─── Ventas / retención (carritos, suscripciones, virolas láser) ─────────
  ventas: [
    `CREATE TABLE IF NOT EXISTS carritos_abandonados (
      id         SERIAL PRIMARY KEY,
      email      TEXT NOT NULL,
      items_json JSONB NOT NULL,
      total      NUMERIC(12,2) NOT NULL,
      estado     TEXT NOT NULL DEFAULT 'pendiente',
      email_2h_en   TIMESTAMPTZ,
      email_24h_en  TIMESTAMPTZ,
      creado_en  TIMESTAMPTZ DEFAULT now(),
      actualizado_en TIMESTAMPTZ DEFAULT now()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_carritos_email ON carritos_abandonados(email)`,
    `CREATE INDEX IF NOT EXISTS idx_carritos_estado ON carritos_abandonados(estado)`,
    `CREATE TABLE IF NOT EXISTS suscripciones_reposicion (
      id               SERIAL PRIMARY KEY,
      email            TEXT NOT NULL,
      variant_id       TEXT NOT NULL,
      product_name     TEXT NOT NULL,
      variant_name     TEXT NOT NULL,
      product_slug     TEXT NOT NULL,
      quantity         INT NOT NULL DEFAULT 1,
      frecuencia_dias  INT NOT NULL DEFAULT 30,
      proximo_envio    DATE NOT NULL,
      ultimo_envio     DATE,
      estado           TEXT NOT NULL DEFAULT 'activa',
      creado_en        TIMESTAMPTZ DEFAULT now(),
      UNIQUE (email, variant_id)
    )`,
    `CREATE TABLE IF NOT EXISTS perfiles_laser (
      id SERIAL PRIMARY KEY,
      nombre TEXT NOT NULL,
      material TEXT NOT NULL DEFAULT 'todos',
      potencia INTEGER NOT NULL DEFAULT 80,
      velocidad INTEGER NOT NULL DEFAULT 100,
      pasadas INTEGER NOT NULL DEFAULT 1,
      notas TEXT,
      activo BOOLEAN NOT NULL DEFAULT true,
      creado_en TIMESTAMPTZ DEFAULT now()
    )`,
  ],

  // ─── WhatsApp ────────────────────────────────────────────────────────────
  whatsapp: [
    `CREATE TABLE IF NOT EXISTS whatsapp_mensajes (
      id SERIAL PRIMARY KEY,
      wa_id TEXT NOT NULL,
      direccion TEXT NOT NULL DEFAULT 'entrante',
      texto TEXT NOT NULL,
      creado_en TIMESTAMPTZ DEFAULT now()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wa_mensajes_wa_id ON whatsapp_mensajes(wa_id)`,
    // ID del mensaje en WhatsApp y su estado de entrega (para los tildes ✓✓).
    `ALTER TABLE whatsapp_mensajes ADD COLUMN IF NOT EXISTS wam_id TEXT`,
    `ALTER TABLE whatsapp_mensajes ADD COLUMN IF NOT EXISTS estado TEXT`,
    `CREATE INDEX IF NOT EXISTS idx_wa_mensajes_wam ON whatsapp_mensajes(wam_id)`,
    // Perfil del contacto: recordamos su segmento para responder con el precio correcto.
    `CREATE TABLE IF NOT EXISTS whatsapp_contactos (
      wa_id TEXT PRIMARY KEY,
      segmento TEXT,
      nombre TEXT,
      esperando_segmento BOOLEAN DEFAULT FALSE,
      updated_at TIMESTAMPTZ DEFAULT now()
    )`,
    // Silencio del bot cuando un humano toma la conversación + control de recordatorios.
    `ALTER TABLE whatsapp_contactos ADD COLUMN IF NOT EXISTS humano_hasta TIMESTAMPTZ`,
    `ALTER TABLE whatsapp_contactos ADD COLUMN IF NOT EXISTS recordado_en TIMESTAMPTZ`,
    // Etapa del embudo de ventas (pipeline).
    `ALTER TABLE whatsapp_contactos ADD COLUMN IF NOT EXISTS etapa TEXT`,
  ],

  // ─── Agentes (ejecuciones, cola de aprobaciones, briefings) ──────────────
  agentes: [
    `CREATE TABLE IF NOT EXISTS agent_runs (
      id BIGSERIAL PRIMARY KEY,
      tenant_id TEXT DEFAULT 'default',
      agent_id TEXT NOT NULL,
      ok BOOLEAN,
      decision JSONB,
      telemetry JSONB,
      cost_usd REAL,
      ms INT,
      created_at TIMESTAMPTZ DEFAULT now()
    )`,
    // Estado del ciclo de vida de la corrida (auditoría): la fila se inserta
    // 'running' al comenzar y pasa a 'completed' o 'failed' al terminar.
    `ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS estado TEXT`,
    `ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ`,
    `CREATE TABLE IF NOT EXISTS action_queue (
      id BIGSERIAL PRIMARY KEY,
      tenant_id TEXT DEFAULT 'default',
      agent_id TEXT,
      tool TEXT,
      input JSONB,
      estado TEXT DEFAULT 'pendiente',
      created_at TIMESTAMPTZ DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS briefings (
      id        SERIAL PRIMARY KEY,
      fecha     DATE UNIQUE NOT NULL,
      datos     JSONB NOT NULL,
      resumen   TEXT NOT NULL,
      acciones  JSONB NOT NULL,
      creado_en TIMESTAMPTZ DEFAULT now()
    )`,

    // ─── Recomendaciones: entidad central de inteligencia ──────────────────
    // Evoluciona el viejo "agent_runs.decision (JSON efímero)" a una entidad
    // persistente y trazable. Pensada para asociarse LUEGO (sin rehacerla) con
    // una acción (action_queue_id), un resultado, un impacto económico, una
    // decisión del usuario y una entrada de memoria (memory_entry_id).
    //   Recommendation = intención  ·  action_queue = orden ejecutable.
    // Una recomendación apunta a lo sumo a UNA fila de action_queue, para que
    // nunca genere dos ejecuciones.
    `CREATE TABLE IF NOT EXISTS recommendations (
      id                BIGSERIAL PRIMARY KEY,
      tenant_id         TEXT NOT NULL DEFAULT 'default',
      agent_id          TEXT NOT NULL,
      agent_run_id      BIGINT,
      tipo              TEXT NOT NULL,
      titulo            TEXT NOT NULL,
      descripcion       TEXT,
      prioridad         SMALLINT,
      severidad         TEXT NOT NULL DEFAULT 'oportunidad',
      impacto_estimado  NUMERIC(14,2),
      impacto_moneda    TEXT DEFAULT 'ARS',
      valor_esperado    NUMERIC(14,2),
      confianza         SMALLINT,
      esfuerzo_estimado TEXT,
      evidencia         JSONB,
      estado            TEXT NOT NULL DEFAULT 'new',
      dedup_key         TEXT,
      entity_type       TEXT,
      entity_id         TEXT,
      action_tool       TEXT,
      action_input      JSONB,
      action_queue_id   BIGINT,
      result_id         BIGINT,
      impact_id         BIGINT,
      memory_entry_id   BIGINT,
      created_at        TIMESTAMPTZ DEFAULT now(),
      updated_at        TIMESTAMPTZ DEFAULT now(),
      expires_at        TIMESTAMPTZ,
      metadata          JSONB
    )`,
    `CREATE INDEX IF NOT EXISTS idx_reco_estado    ON recommendations (tenant_id, estado)`,
    `CREATE INDEX IF NOT EXISTS idx_reco_dedup     ON recommendations (tenant_id, dedup_key)`,
    `CREATE INDEX IF NOT EXISTS idx_reco_agent     ON recommendations (agent_id)`,
    `CREATE INDEX IF NOT EXISTS idx_reco_run       ON recommendations (agent_run_id)`,
    `CREATE INDEX IF NOT EXISTS idx_reco_entity    ON recommendations (entity_type, entity_id)`,
    `CREATE INDEX IF NOT EXISTS idx_reco_expires   ON recommendations (expires_at)`,
    // Dedup real: una sola recomendación VIVA por (tenant, dedup_key). Las
    // recomendaciones ya cerradas no bloquean que se cree una nueva.
    `CREATE UNIQUE INDEX IF NOT EXISTS ux_reco_dedup_activo ON recommendations (tenant_id, dedup_key)
       WHERE dedup_key IS NOT NULL
         AND estado IN ('new','analyzing','proposed','pending_approval','postponed')`,

    // ─── Fuentes de una recomendación (dedup multi-agente sin perder origen) ─
    // Si 3 agentes detectan el mismo problema, hay 1 recommendation y 3 filas
    // acá: se conserva quién la detectó y qué aportó cada uno.
    `CREATE TABLE IF NOT EXISTS recommendation_sources (
      id                BIGSERIAL PRIMARY KEY,
      recommendation_id BIGINT NOT NULL,
      agent_id          TEXT NOT NULL,
      agent_run_id      BIGINT,
      aporte            JSONB,
      created_at        TIMESTAMPTZ DEFAULT now(),
      UNIQUE (recommendation_id, agent_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_reco_src_reco ON recommendation_sources (recommendation_id)`,

    // ─── Evidencia de mercado: el scraping NO es fuente de verdad ───────────
    // Capa normalizada por encima del scraping de competencia. Distingue precio
    // observado / histórico / estimado / manual, con vencimiento y confianza
    // por tipo de fuente. Sin evidencia vigente → no se recomienda cambiar precio.
    `CREATE TABLE IF NOT EXISTS market_evidence (
      id            BIGSERIAL PRIMARY KEY,
      tenant_id     TEXT NOT NULL DEFAULT 'default',
      product_id    TEXT,
      match_nombre  TEXT,
      precio        NUMERIC(14,2),
      precio_tipo   TEXT NOT NULL DEFAULT 'observado',
      fuente        TEXT,
      fuente_tipo   TEXT NOT NULL DEFAULT 'observacion',
      url           TEXT,
      disponibilidad TEXT,
      confianza     SMALLINT,
      capturado_en  TIMESTAMPTZ DEFAULT now(),
      vence_en      TIMESTAMPTZ,
      metadata      JSONB
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mktev_producto ON market_evidence (product_id, capturado_en DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_mktev_tipo     ON market_evidence (precio_tipo)`,
    `CREATE INDEX IF NOT EXISTS idx_mktev_vence    ON market_evidence (vence_en)`,

    // ─── Registro de acciones de escritura (enforcement + auditoría) ────────
    // Cada intento de una tool de escritura por un agente: ejecutada / propuesta
    // / bloqueada (con motivo). Alimenta los topes diarios de las políticas y
    // deja trazabilidad de por qué una acción se bloqueó o esperó aprobación.
    `CREATE TABLE IF NOT EXISTS agent_tool_actions (
      id            BIGSERIAL PRIMARY KEY,
      tenant_id     TEXT NOT NULL DEFAULT 'default',
      agent_id      TEXT,
      agent_run_id  BIGINT,
      tool          TEXT NOT NULL,
      modo          TEXT NOT NULL,
      motivo        TEXT,
      entity_id     TEXT,
      created_at    TIMESTAMPTZ DEFAULT now()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ata_tool_dia ON agent_tool_actions (tool, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_ata_agent    ON agent_tool_actions (agent_id, created_at)`,

    // ─── Resumen del Jefe de Gabinete (coordina/prioriza/resume, NO ejecuta) ─
    // Auditable: permite reconstruir por qué el Jefe eligió esas 3-5 prioridades.
    // La selección de prioridades es DETERMINÍSTICA; la IA (si hay) solo redacta.
    `CREATE TABLE IF NOT EXISTS jefe_resumen (
      id             BIGSERIAL PRIMARY KEY,
      tenant_id      TEXT NOT NULL DEFAULT 'default',
      fecha          DATE NOT NULL,
      consideradas   JSONB,   -- ids de recomendaciones leídas
      seleccionadas  JSONB,   -- top 3-5 elegidas (id, titulo, prioridad, severidad)
      conteos        JSONB,   -- {criticas, importantes, oportunidades}
      prioridades    JSONB,   -- lista ordenada con su racional
      conflictos     JSONB,   -- señales contradictorias detectadas + fuentes
      agentes        JSONB,   -- agentes involucrados
      uso_ia         BOOLEAN DEFAULT false,
      costo_ia       REAL DEFAULT 0,
      generado_por   TEXT,    -- 'reglas' | 'ia'
      resultado      TEXT,    -- 'ok' | 'sin_datos' | 'error'
      resumen        TEXT,
      generado_en    TIMESTAMPTZ DEFAULT now(),
      UNIQUE (tenant_id, fecha)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_jefe_fecha ON jefe_resumen (tenant_id, fecha DESC)`,

    // ─── Resultados de acciones (Fase 3: Recommendation → Action → Result) ──
    // Registra lo que REALMENTE pasó tras ejecutar una acción, de forma trazable.
    // 'ejecutada' se registra solo (determinístico). Los resultados que dependen
    // de una señal externa (respondió/compró/no respondió/rechazó) se cargan a
    // mano o por evento (Fase 7). valor_real = resultado económico REAL conocido
    // (NULL = desconocido); nunca se mezcla con el valor_esperado (estimación).
    `CREATE TABLE IF NOT EXISTS action_results (
      id                BIGSERIAL PRIMARY KEY,
      tenant_id         TEXT NOT NULL DEFAULT 'default',
      recommendation_id BIGINT,
      action_queue_id   BIGINT,
      tipo              TEXT NOT NULL,
      valor_real        NUMERIC(14,2),
      detalle           JSONB,
      fuente            TEXT,   -- 'sistema' | 'usuario' | 'evento'
      venta_id          TEXT,   -- vínculo explícito con una venta, si corresponde
      created_at        TIMESTAMPTZ DEFAULT now()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ares_reco ON action_results (recommendation_id)`,
    `CREATE INDEX IF NOT EXISTS idx_ares_tipo ON action_results (tipo, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_ares_aq   ON action_results (action_queue_id)`,

    // ─── Índices de performance para los análisis de agentes (Fase 5) ───────
    // Aceleran la rentabilidad (ventas 30d por producto), la venta cruzada
    // (self-join por orden) y los cruces de CRM. Idempotentes; sobre tablas de
    // Prisma (Postgres no distingue el "dueño" de la tabla).
    `CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items ("productId")`,
    `CREATE INDEX IF NOT EXISTS idx_order_items_order   ON order_items ("orderId")`,
    `CREATE INDEX IF NOT EXISTS idx_orders_created_status ON orders ("createdAt", status)`,
    `CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants ("productId", active)`,
  ],

  // ─── Memoria compartida de la Empresa IA ─────────────────────────────────
  memoria: [
    `CREATE TABLE IF NOT EXISTS memory_entries (
      id          BIGSERIAL PRIMARY KEY,
      tenant_id   TEXT NOT NULL DEFAULT 'default',
      namespace   TEXT NOT NULL,
      kind        TEXT,
      mkey        TEXT NOT NULL,
      value       JSONB NOT NULL,
      tags        TEXT[] DEFAULT '{}',
      source      TEXT,
      confidence  REAL DEFAULT 0.5,
      hits        INT DEFAULT 0,
      created_at  TIMESTAMPTZ DEFAULT now(),
      updated_at  TIMESTAMPTZ DEFAULT now(),
      UNIQUE (tenant_id, namespace, mkey)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_memory_ns ON memory_entries (tenant_id, namespace)`,
  ],

  // ─── Depósito: preparación/armado de pedidos ─────────────────────────────
  deposito: [
    `CREATE TABLE IF NOT EXISTS pedido_preparacion (
      order_id    TEXT PRIMARY KEY,
      estado      TEXT DEFAULT 'armando',
      armador     TEXT,
      iniciado_en TIMESTAMPTZ DEFAULT now(),
      cerrado_en  TIMESTAMPTZ,
      updated_at  TIMESTAMPTZ DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS pedido_preparacion_item (
      order_item_id TEXT PRIMARY KEY,
      order_id      TEXT NOT NULL,
      controlado    INT DEFAULT 0,
      faltante      INT DEFAULT 0,
      updated_at    TIMESTAMPTZ DEFAULT now()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_prep_item_order ON pedido_preparacion_item(order_id)`,
    `ALTER TABLE pedido_preparacion ADD COLUMN IF NOT EXISTS despachado_en TIMESTAMPTZ`,
  ],

  // ─── Órdenes (tablas de Prisma; se crean acá por si falta `prisma db push`) ──
  ordenes: [
    `DO $$ BEGIN
       CREATE TYPE "OrderStatus" AS ENUM ('PENDING','PROCESSING','SHIPPED','DELIVERED','CANCELLED','REFUNDED');
     EXCEPTION WHEN duplicate_object THEN null; END $$`,
    `CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      "userId" TEXT,
      "guestEmail" TEXT,
      status "OrderStatus" NOT NULL DEFAULT 'PENDING',
      subtotal DECIMAL(10,2) NOT NULL DEFAULT 0,
      "shippingCost" DECIMAL(10,2) NOT NULL DEFAULT 0,
      total DECIMAL(10,2) NOT NULL DEFAULT 0,
      "shippingAddress" JSONB,
      notes TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      "orderId" TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      "productId" TEXT NOT NULL,
      "variantId" TEXT NOT NULL,
      quantity INT NOT NULL,
      "unitPrice" DECIMAL(10,2) NOT NULL,
      subtotal DECIMAL(10,2) NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items("orderId")`,
    `CREATE TABLE IF NOT EXISTS coupon_reservations (
      order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
      coupon_id TEXT NOT NULL REFERENCES coupons(id),
      status TEXT NOT NULL DEFAULT 'RESERVED' CHECK (status IN ('RESERVED', 'CONSUMED', 'RELEASED')),
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_coupon_reservations_expiry ON coupon_reservations(status, expires_at)`,
  ],

  // ─── Usuarios del panel (multiusuario + roles) ───────────────────────────
  usuarios: [
    `CREATE TABLE IF NOT EXISTS usuarios_panel (
      id SERIAL PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      nombre TEXT,
      password_hash TEXT NOT NULL,
      rol TEXT NOT NULL DEFAULT 'deposito',
      activo BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  ],

  // ─── Registro de gasto de IA ─────────────────────────────────────────────
  ia: [
    `CREATE TABLE IF NOT EXISTS ai_gasto (
      id SERIAL PRIMARY KEY,
      feature TEXT,
      model TEXT,
      costo_usd NUMERIC(12,6) NOT NULL DEFAULT 0,
      input_tokens INT,
      output_tokens INT,
      creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ai_gasto_creado ON ai_gasto(creado_en)`,
  ],

  // ─── Características por producto (catálogo premium) ──────────────────────
  premium: [
    `CREATE TABLE IF NOT EXISTS producto_caracteristicas (
      product_id TEXT PRIMARY KEY,
      items JSONB NOT NULL DEFAULT '[]',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  ],

  // ─── Clientes mayoristas (portal de autogestión) ─────────────────────────
  clientes: [
    `CREATE TABLE IF NOT EXISTS clientes_mayoristas (
      id SERIAL PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      nombre TEXT,
      empresa TEXT,
      telefono TEXT,
      aprobado BOOLEAN NOT NULL DEFAULT FALSE,
      activo BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  ],
};

// Evita re-ejecutar el mismo ámbito varias veces en el mismo proceso (caliente).
const listo = new Set<string>();

/**
 * Garantiza que exista el esquema de uno o varios ámbitos. Sin argumentos crea
 * todo. Idempotente y seguro para producción.
 */
export async function ensureSchema(...ambitos: Ambito[]): Promise<void> {
  const objetivos = ambitos.length ? ambitos : (Object.keys(DDL) as Ambito[]);
  for (const ambito of objetivos) {
    if (listo.has(ambito)) continue;
    for (const stmt of DDL[ambito]) {
      try {
        await (prisma as any).$executeRawUnsafe(stmt);
      } catch {
        // Idempotente: si ya existe o corre en paralelo, se ignora.
      }
    }
    listo.add(ambito);
  }
}
