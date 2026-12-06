"use client";

import { useEffect, useState } from "react";

const HEX6 = /^#[0-9a-fA-F]{6}$/;

// Normaliza lo que escribe el usuario a un hex válido #rrggbb (admite 3 dígitos
// tipo #abc y sin el #). Devuelve null si no es un color válido todavía.
function normalizar(raw: string): string | null {
  let v = raw.trim();
  if (!v) return null;
  if (!v.startsWith("#")) v = "#" + v;
  if (/^#[0-9a-fA-F]{3}$/.test(v)) {
    v = "#" + v.slice(1).split("").map((ch) => ch + ch).join("");
  }
  return HEX6.test(v) ? v.toLowerCase() : null;
}

// Campo de color con selector + código hex editable. El hex se puede escribir a
// mano; al perder el foco se descarta si quedó inválido y vuelve al último válido.
export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => { setText(value); }, [value]);

  const commit = (raw: string) => {
    const n = normalizar(raw);
    if (n) { onChange(n); setText(n); } else { setText(value); }
  };

  return (
    <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 p-3">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <span className="flex items-center gap-2">
        <input
          type="text"
          value={text}
          spellCheck={false}
          maxLength={7}
          placeholder="#000000"
          aria-label={`Código hex de ${label}`}
          onChange={(e) => { const v = e.target.value; setText(v); const n = normalizar(v); if (n) onChange(n); }}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") commit((e.target as HTMLInputElement).value); }}
          className="w-24 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-mono uppercase text-slate-600 outline-none focus:ring-2 focus:ring-indigo-300"
        />
        <input
          type="color"
          value={HEX6.test(value) ? value : "#000000"}
          aria-label={`Selector de color de ${label}`}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-14 cursor-pointer rounded-lg border-0 bg-transparent"
        />
      </span>
    </label>
  );
}
