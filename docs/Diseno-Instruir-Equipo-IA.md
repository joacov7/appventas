# Diseño — Instruir al Equipo IA en lenguaje natural

> Estado: **diseño** (sin código todavía). v1 conceptual.
> Alcance acordado: canal de instrucciones en lenguaje natural. **No** incluye auto-aprendizaje de umbrales (etapa siguiente).
> Comportamiento de órdenes con efecto acordado: **mostrar → confirmar → Aprobaciones** (mismo circuito seguro actual).
> Versión visual navegable (artifact): https://claude.ai/code/artifact/da574ad3-0477-4446-84ce-a9bfd68e0977

---

## 0. La regla de oro (innegociable)

El lenguaje natural es un **intérprete de intención**, nunca un canal privilegiado.
Una orden hablada termina pasando por **exactamente la misma tubería** que una
recomendación de un agente: políticas → `enforceWrite` → Aprobaciones (o Autónomo,
si el usuario lo activó). No hay "modo dios" por escribir en una caja de texto.

El Orquestador que se agrega **entiende y arma la orden**; no gana ningún permiso
que los agentes no tengan.

---

## 1. Dónde encaja

Una sola pieza nueva: el **Orquestador conversacional**. Todo lo demás ya existe.

```
Vos escribís  ("bajá 10% los mates que no rotan")
  │
  ▼
Orquestador conversacional        ← ÚNICA pieza nueva
  ├─ Clasifica intención (consulta · regla · orden · ambiguo)
  ├─ Resuelve entidades (qué productos / clientes, con datos reales)
  ├─ Traduce a  tool + parámetros  (solo tools que ya existen)
  └─ Redacta la confirmación y la respuesta
  │
  ▼
Infraestructura existente
  ├─ registry de tools           (buscar_productos, aplicar_precio, …)
  ├─ enforceWrite / políticas     (protegidos, límites, autonomía)
  ├─ recommendations + action_queue  (la orden se encola como acción)
  ├─ memoria estructurada         (las reglas habladas se guardan acá)
  └─ bitácora                     (queda registrado quién pidió qué)
```

El Orquestador usa el mismo `AI Gateway` (presupuesto + atribución, feature
`orquestador`) que los agentes. No toca la base directo: usa tools y servicios
existentes.

---

## 2. Clasificar la intención

Todo mensaje cae en uno de cuatro tipos:

| Tipo | Ejemplo | Destino | ¿Confirma? |
|---|---|---|---|
| **consulta** (lectura) | "¿cuánto vendimos esta semana?" | Lee con tool de lectura y responde. | No (no cambia nada) |
| **regla** (permanente) | "no bajes precios de premium este mes" | Guarda decisión/regla en memoria. Condiciona corridas futuras. | Sí (confirma la regla) |
| **orden** (acción) | "bajá 10% los mates que no rotan" | Traduce a tool de escritura → propuesta en Aprobaciones. | Sí (muestra y confirma) |
| **ambiguo** | "arreglá los precios" | No adivina. Repregunta para acotar. | — |

Cómo decide: una llamada corta de IA clasifica y extrae parámetros, devuelve un
objeto **estructurado** (no texto libre) que el Orquestador valida. Confianza baja
o falta un dato clave → cae a **ambiguo** y repregunta.

---

## 3. Flujo de una orden (caso sensible)

1. **Interpreta.** "bajá 10% los mates que no rotan" → tool `aplicar_precio`,
   categoría Mates, filtro rotación baja, ajuste −10%.
2. **Resuelve entidades con datos reales.** Busca esos productos (`buscar_productos`
   / rentabilidad). Si son muchos o dudosos, muestra la lista.
3. **Muestra qué entendió — ANTES de tocar nada.** Paso clave: nunca ejecuta a
   ciegas su interpretación.
4. **Con el OK**, cada cambio entra por `enforceWrite` (protegidos, decisiones
   previas, tope de precio, presupuesto) → se encola en **Aprobaciones**,
   vinculado a su recomendación.
5. **Confirma en criollo** y deja todo en la **bitácora** con el texto original.

Ejemplo de interacción:

```
Vos:          Bajá 10% los mates que no rotan
Orquestador:  Entendí: bajar 10% a estos 5 mates con baja rotación:
              • Mate Imperial Alpaca — $24.360 → $21.920
              • Mate Criollo — $10.200 → $9.180
              • … (3 más)
              ¿Confirmás? Van a quedar en Aprobaciones para el OK final.
Vos:          Dale, confirmá
Orquestador:  ✅ 5 cambios encolados en Aprobaciones. 1 bloqueado:
              Mate Premium está en protegidos. Lo dejé afuera.
```

El protegido que queda afuera sale gratis: es el mismo `enforceWrite` actuando
sobre la orden hablada.

---

## 4. Traducir intención → tool

El clasificador devuelve una intención estructurada validada contra el catálogo
de tools reales. Nunca inventa acciones.

```ts
interface IntencionParseada {
  tipo: "consulta" | "regla" | "orden" | "ambiguo";
  confianza: number;              // 0-100; bajo → "ambiguo"
  tool?: string;                  // debe existir en el registry
  filtro?: {                      // cómo resolver las entidades
    categoria?: string; rotacion?: "baja" | "alta"; deudaMin?: number;
  };
  parametros?: Record<string, any>;  // ej. { ajustePct: -10 }
  alcanceEstimado?: number;       // "toca N entidades" (aviso si es masivo)
  textoOriginal: string;          // se guarda siempre, para auditar
}
```

- **Resolución de entidades explícita:** "los mates que no rotan" se traduce a un
  *filtro*; la lista sale de la base. La IA entiende; los datos mandan.
- **Aviso de alcance:** si una orden toca muchas entidades, lo dice antes de
  confirmar y pide un segundo OK.
- **Sin tool = sin acción:** si no mapea a una tool existente, responde que no
  puede; no improvisa ni sale del sistema.

---

## 5. Reglas permanentes (el otro gran uso)

"no bajes precios de premium este mes" no es una acción: es una **regla vigente**.
Se guarda en la memoria estructurada que ya existe:

| Decís… | Se guarda como… | Efecto |
|---|---|---|
| "no toques precios premium este mes" | decisión / `protected_entities` con vigencia 30 días | Comercial no propone bajar esos precios hasta que venza. |
| "para regalos empresariales sugerí el imperial" | regla de empresa (preferencia) | Los agentes la consideran al recomendar. |
| "priorizá cobrarle a los que deben +30 días" | preferencia de priorización | Cobros ordena distinto sus recomendaciones. |

La memoria estructurada, las decisiones con vigencia y los protegidos **ya están
construidos**. Lo nuevo es poder crearlos hablando, en vez de por formulario.

---

## 6. Qué reusa (casi todo)

- **registry de tools** → solo invoca tools existentes, con las mismas
  restricciones por agente.
- **enforceWrite + políticas** → toda escritura obedece protegidos, límites, tope
  de precio, presupuesto y modo de autonomía.
- **recommendations + action_queue** → la orden se materializa como acción
  encolada, idéntica a las de los agentes. Aparece en Aprobaciones.
- **memoria estructurada** → las reglas habladas se guardan como decisiones /
  reglas de empresa.
- **AI Gateway** → clasificador con presupuesto y atribución.
- **bitácora** → cada instrucción queda con su texto original y lo que derivó.

La pieza realmente nueva: **clasificador + resolutor de entidades + redactor de
confirmaciones**. El resto es cableado.

---

## 7. Seguridad (barreras explícitas)

- **Confirmá-antes-de-escribir** en toda orden con efecto.
- **Nunca saltea Aprobaciones** (decisión tomada), salvo que el agente destino
  esté en Autónomo (elección previa e independiente del usuario).
- **Respeta lo protegido y lo ya decidido** → conflicto con una regla previa se
  bloquea y avisa.
- **Aviso de alcance masivo** con segundo OK.
- **Alcance cerrado:** solo tools existentes; no sale del sistema.
- **Todo auditable:** texto original + interpretación + resultado en la bitácora.

---

## 8. Datos y auditoría

Tabla nueva liviana; el resto se apoya en lo existente.

```
instructions (
  id, texto_original, intencion_tipo, tool, filtro jsonb,
  parametros jsonb, confianza, estado,     -- interpretada | confirmada | ejecutada | descartada
  entidades_afectadas jsonb,               -- qué tocó, para trazar
  reco_ids int[],                          -- acciones/recomendaciones que generó
  actor, creado_en
)
```

Cada instrucción con efecto genera filas en `recommendations` / `action_queue`
(aparece en Aprobaciones y Resultados) y, opcionalmente, una decisión en memoria.
`instructions` es el registro conversacional que une todo con lo que se escribió.

---

## 9. Pantalla

- Panel **"Instruir al Equipo"** — pestaña dentro de *Centro de Decisiones* o
  página propia. Caja de chat + historial.
- Cada orden confirmada linkea a su acción en Aprobaciones; cada regla, a su
  entrada en memoria.
- Historial navegable: "qué le pedí al equipo y qué pasó", con estado por
  instrucción.
- Atajos: sugerencias de instrucciones frecuentes.

---

## 10. Qué NO hace (esta versión)

- No es un chat abierto de conocimiento general (acotado a operar el negocio con
  tools existentes).
- No aprende de resultados por sí solo (auto-aprendizaje = etapa siguiente).
- No ejecuta acciones que no existan como tool; no sale del sistema.
- No crea agentes ni tools nuevas hablando.
- No decide solo lo ambiguo: repregunta.

---

## 11. Roadmap de implementación

| # | Fase | Entrega |
|---|---|---|
| 1 | Clasificador de intención + resolutor de entidades | De una frase a `IntencionParseada` validada. Sin escribir nada. |
| 2 | Consultas (solo lectura) | Preguntar y responder con datos. Riesgo cero. **Buen primer release.** |
| 3 | Reglas permanentes | Crear decisiones / protegidos / preferencias hablando. |
| 4 | Órdenes → Aprobaciones | El caso con efecto: mostrar → confirmar → encolar. Pasa por enforceWrite. |
| 5 | Pantalla + historial + auditoría | Panel "Instruir", tabla `instructions`, links a Aprobaciones y memoria. |
| 6 | Refinamiento | Aviso de alcance masivo, conflictos con reglas, atajos. |

**Primer paso concreto:** Fase 1 + 2 (clasificador + consultas de solo lectura).
Mitad del valor con cero riesgo; valida que la interpretación funciona antes de
dejarlo tocar precios.

---

## Pendiente relacionado (fuera de alcance de este diseño)

- **Auto-aprendizaje de umbrales:** que los agentes ajusten solos sus umbrales
  (score de cliente, % de margen que dispara alertas, etc.) según resultados
  reales. Diseño a producir en una etapa siguiente.
