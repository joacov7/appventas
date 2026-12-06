"use client";

import { useEffect, useMemo, useState } from "react";
import { Eye, Monitor, Smartphone, Save, Send, RotateCcw, Palette, Image as ImageIcon, Menu as MenuIcon, ArrowUp, ArrowDown, LayoutGrid, FileText } from "lucide-react";
import { MediaUpload } from "@/components/ui/MediaUpload";
import { StorefrontCatalogTab, type CatalogoValue } from "@/components/admin/StorefrontCatalogTab";
import { StorefrontFichaTab } from "@/components/admin/StorefrontFichaTab";
import { FICHA_DEFAULT_MAYORISTA, sanitizeFicha, type FichaProducto } from "@/lib/storefront-home";

type MenuItem = { id: string; label: string; href: string; enabled: boolean };
type HeroSlide = { id: string; title: string; subtitle: string; imageUrl: string; buttonText: string; buttonUrl: string; enabled: boolean };
type Config = {
  theme: { primary: string; secondary: string; background: string; text: string; accent: string; headerText: string; navText: string; headingText: string; mutedText: string; cardText: string };
  menuItems: MenuItem[];
  heroSlides: HeroSlide[];
  heroIntervalSeconds: number;
  sections: { categories: boolean; featured: boolean };
  categoryImages: Record<string, string>;
  logoUrl: string;
  categoryOrder: string[];
  hiddenCategories: string[];
  featuredCategories: string[];
  featuredProducts: string[];
  ficha: FichaProducto;
};
const DEFAULT: Config = {
  theme: { primary: "#183D32", secondary: "#E8E0D2", background: "#FFFFFF", text: "#202923", accent: "#B87945", headerText: "#FFFFFF", navText: "#FFFFFF", headingText: "#183D32", mutedText: "#667085", cardText: "#202923" },
  menuItems: [
    { id: "home", label: "Inicio", href: "/portal", enabled: true },
    { id: "catalog", label: "Catálogo", href: "/productos", enabled: true },
    { id: "orders", label: "Mis pedidos", href: "/portal/pedidos", enabled: true },
    { id: "contact", label: "Contacto", href: "/contacto", enabled: false },
  ],
  heroIntervalSeconds: 5,
  heroSlides: [{ id: "hero-1", title: "Productos regionales para tu negocio", subtitle: "Encontrá calidad, variedad y precios mayoristas.", imageUrl: "", buttonText: "Ver catálogo", buttonUrl: "/productos", enabled: true }],
  sections: { categories: true, featured: true },
  categoryImages: {},
  logoUrl: "",
  categoryOrder: [],
  hiddenCategories: [],
  featuredCategories: [],
  featuredProducts: [],
  ficha: FICHA_DEFAULT_MAYORISTA,
};

// ── Saneadores ───────────────────────────────────────────────────────────────
// La API valida de forma estricta (colores #RRGGBB, enlaces seguros, imágenes
// https). Si la config guardada trae algo inválido (p. ej. un color de 3 dígitos
// o un enlace sin "/"), el publish se rechaza y nada se guarda. Por eso saneamos
// SIEMPRE al cargar, garantizando que lo que el editor envía pase la validación.
const HEX6 = /^#[0-9a-fA-F]{6}$/;
function sanColor(value: unknown, fallback: string): string {
  if (typeof value === "string") {
    if (HEX6.test(value)) return value;
    const short = /^#([0-9a-fA-F]{3})$/.exec(value); // #abc → #aabbcc
    if (short) return "#" + short[1].split("").map(c => c + c).join("");
  }
  return fallback;
}
function isSafeHref(value: unknown): value is string {
  return typeof value === "string" && ((value.startsWith("/") && !value.startsWith("//")) || /^https:\/\//i.test(value));
}
function sanHref(value: unknown): string | null {
  if (isSafeHref(value)) return value;
  if (typeof value === "string" && value.trim() && !value.startsWith("//") && !/^https?:\/\//i.test(value)) {
    return "/" + value.trim().replace(/^\/+/, ""); // ruta relativa sin barra → se la agrega
  }
  return null; // http:// u otra cosa insegura → se descarta
}
function sanTheme(raw: any): Config["theme"] {
  const t = raw ?? {};
  const out = {} as Config["theme"];
  (Object.keys(DEFAULT.theme) as (keyof Config["theme"])[]).forEach(k => { out[k] = sanColor(t[k], DEFAULT.theme[k]); });
  return out;
}
function sanMenu(raw: any): MenuItem[] {
  const list = Array.isArray(raw) ? raw : DEFAULT.menuItems;
  const seen = new Set<string>();
  const out: MenuItem[] = [];
  for (let i = 0; i < list.length && out.length < 12; i++) {
    const it = list[i] ?? {};
    const href = sanHref(it.href);
    if (!href || seen.has(href)) continue;
    seen.add(href);
    out.push({
      id: typeof it.id === "string" && it.id ? it.id : `item-${i}`,
      label: ((typeof it.label === "string" ? it.label : "").slice(0, 60)) || "Enlace",
      href,
      enabled: it.enabled !== false,
    });
  }
  return out.length ? out : DEFAULT.menuItems;
}
function sanSlides(raw: any): HeroSlide[] {
  const list = Array.isArray(raw) && raw.length ? raw : DEFAULT.heroSlides;
  const out: HeroSlide[] = [];
  for (let i = 0; i < list.length && out.length < 5; i++) {
    const s = list[i] ?? {};
    out.push({
      id: typeof s.id === "string" && s.id ? s.id : `hero-${i + 1}`,
      title: typeof s.title === "string" ? s.title : "",
      subtitle: typeof s.subtitle === "string" ? s.subtitle : "",
      imageUrl: typeof s.imageUrl === "string" && /^https:\/\//i.test(s.imageUrl) ? s.imageUrl : "",
      buttonText: typeof s.buttonText === "string" ? s.buttonText : "",
      buttonUrl: isSafeHref(s.buttonUrl) ? s.buttonUrl : "",
      enabled: s.enabled !== false,
    });
  }
  return out.length ? out : DEFAULT.heroSlides;
}
function normalize(raw: any): Config {
  const n = Number(raw?.heroIntervalSeconds);
  return {
    theme: sanTheme(raw?.theme),
    menuItems: sanMenu(raw?.menuItems),
    heroSlides: sanSlides(raw?.heroSlides),
    heroIntervalSeconds: Number.isInteger(n) && n >= 2 && n <= 30 ? n : DEFAULT.heroIntervalSeconds,
    sections: { categories: raw?.sections?.categories !== false, featured: raw?.sections?.featured !== false },
    categoryImages: raw?.categoryImages && typeof raw.categoryImages === "object" ? raw.categoryImages : {},
    logoUrl: typeof raw?.logoUrl === "string" && /^https:\/\//i.test(raw.logoUrl) ? raw.logoUrl : "",
    categoryOrder: sanStrList(raw?.categoryOrder),
    hiddenCategories: sanStrList(raw?.hiddenCategories),
    featuredCategories: sanStrList(raw?.featuredCategories),
    featuredProducts: sanStrList(raw?.featuredProducts),
    ficha: sanitizeFicha(raw?.ficha, FICHA_DEFAULT_MAYORISTA),
  };
}
function sanStrList(raw: any): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is string => typeof x === "string" && !!x))].slice(0, 200);
}

export default function PersonalizarTiendaPage() {
  const [config, setConfig] = useState<Config>(DEFAULT);
  const [published, setPublished] = useState<Config | null>(null);
  const [previous, setPrevious] = useState<Config | null>(null);
  const [categories, setCategories] = useState<{id:string;name:string;slug:string;imageUrl:string|null}[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [tab, setTab] = useState<"theme" | "images" | "menu" | "catalog" | "ficha">("theme");

  useEffect(() => {
    fetch("/api/categorias").then(r=>r.json()).then(data=>setCategories(Array.isArray(data)?data:[])).catch(()=>{});
    fetch("/api/storefront-editor-mayorista").then(async r => {
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "No se pudo cargar");
      setConfig(normalize(data.draft ?? data.published));
      setPublished(data.published ? normalize(data.published) : null);
      setPrevious(data.previous ? normalize(data.previous) : null);
    }).catch(e => setMessage(e.message)).finally(() => setLoading(false));
  }, []);

  const updateTheme = (key: keyof Config["theme"], value: string) =>
    setConfig(c => ({ ...c, theme: { ...c.theme, [key]: value } }));
  const updateSlide = (id: string, patch: Partial<HeroSlide>) =>
    setConfig(c => ({ ...c, heroSlides: c.heroSlides.map(s => s.id === id ? { ...s, ...patch } : s) }));
  const updateMenu = (id: string, patch: Partial<MenuItem>) =>
    setConfig(c => ({ ...c, menuItems: c.menuItems.map(m => m.id === id ? { ...m, ...patch } : m) }));
  const moveMenu = (index: number, direction: -1 | 1) => setConfig(c => {
    const next = [...c.menuItems]; const target = index + direction;
    if (target < 0 || target >= next.length) return c;
    [next[index], next[target]] = [next[target], next[index]];
    return { ...c, menuItems: next };
  });

  async function persist(action: "saveDraft" | "publish") {
    setSaving(true); setMessage("");
    try {
      const res = await fetch("/api/storefront-editor-mayorista", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, config }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo guardar");
      if (action === "publish") setPublished(normalize(config));
      setMessage(action === "publish" ? "Cambios publicados en el portal mayorista." : "Borrador guardado. La tienda sigue mostrando la versión publicada.");
    } catch (e: any) { setMessage(e.message || "Ocurrió un error"); }
    finally { setSaving(false); }
  }

  const activeMenu = useMemo(() => config.menuItems.filter(m => m.enabled), [config.menuItems]);
  const activeSlides = useMemo(() => config.heroSlides.filter(s => s.enabled), [config.heroSlides]);
  const [previewSlideIndex, setPreviewSlideIndex] = useState(0);
  useEffect(() => {
    setPreviewSlideIndex(0);
    if (activeSlides.length <= 1) return;
    const timer = window.setInterval(() => setPreviewSlideIndex(i => (i + 1) % activeSlides.length), config.heroIntervalSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [activeSlides.length, config.heroIntervalSeconds]);
  if (loading) return <div className="p-8 text-sm text-slate-500">Cargando editor visual...</div>;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div><p className="text-xs font-bold uppercase tracking-[.18em] text-slate-400">Portal mayorista</p><h1 className="mt-1 text-2xl font-bold text-slate-950">Personalizar tienda mayorista</h1><p className="mt-1 text-sm text-slate-500">Editá la identidad visual, las imágenes y la navegación sin tocar el código.</p></div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => { setConfig(published ?? DEFAULT); setMessage("Se restauró la última versión publicada en el editor."); }} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700"><RotateCcw size={16}/> Descartar</button>{previous && <button onClick={() => { setConfig(previous); setMessage("Se cargó la versión publicada anterior. Publicala para aplicarla."); }} className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-800">Restaurar versión anterior</button>}
          <button onClick={() => persist("saveDraft")} disabled={saving} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 disabled:opacity-50"><Save size={16}/> Guardar borrador</button>
          <button onClick={() => persist("publish")} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Send size={16}/> Publicar cambios</button>
        </div>
      </header>
      {message && <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700" role="status">{message}</div>}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)]">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex border-b border-slate-100">
            {([{id:"theme",label:"Colores",icon:Palette},{id:"images",label:"Imágenes",icon:ImageIcon},{id:"menu",label:"Menú",icon:MenuIcon},{id:"catalog",label:"Catálogo",icon:LayoutGrid},{id:"ficha",label:"Ficha",icon:FileText}] as const).map(t => <button key={t.id} onClick={() => setTab(t.id)} className={`flex flex-1 items-center justify-center gap-2 px-3 py-4 text-sm font-semibold ${tab===t.id?"border-b-2 border-slate-900 text-slate-950":"text-slate-500 hover:text-slate-800"}`}><t.icon size={16}/>{t.label}</button>)}
          </div>
          <div className="space-y-6 p-5 sm:p-6">
            {tab === "theme" && <div className="space-y-5">
              <div><h2 className="font-semibold text-slate-900">Paleta de colores</h2><p className="mt-1 text-xs text-slate-500">Los colores se aplican al encabezado, botones, fondos y textos principales.</p></div>
              {([{key:"primary",label:"Fondo del encabezado y navegación"},{key:"navText",label:"Letras del menú (Inicio, Catálogo…)"},{key:"headerText",label:"Letras del logo y botón de salir"},{key:"secondary",label:"Fondo de tarjetas"},{key:"cardText",label:"Letras de títulos de tarjetas"},{key:"background",label:"Fondo general"},{key:"text",label:"Texto general"},{key:"headingText",label:"Títulos de sección"},{key:"mutedText",label:"Textos secundarios"},{key:"accent",label:"Color de acento e íconos"}] as const).map(c => <label key={c.key} className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 p-3"><span className="text-sm font-medium text-slate-700">{c.label}</span><span className="flex items-center gap-3"><span className="font-mono text-xs text-slate-400">{config.theme[c.key]}</span><input type="color" value={config.theme[c.key]} onChange={e=>updateTheme(c.key,e.target.value)} className="h-10 w-14 cursor-pointer rounded-lg border-0 bg-transparent"/></span></label>)}
            </div>}
            {tab === "images" && <div className="space-y-6">
              <div className="space-y-3 rounded-xl border border-slate-200 p-4"><div><h2 className="font-semibold text-slate-900">Logo de la tienda mayorista</h2><p className="mt-1 text-xs text-slate-500">Se muestra en el encabezado del portal mayorista. Si no cargás uno, se usa el ícono por defecto.</p></div><MediaUpload urls={config.logoUrl?[config.logoUrl]:[]} onChange={urls=>setConfig(c=>({...c,logoUrl:urls[0]??""}))}/></div>
              <div><h2 className="font-semibold text-slate-900">Portada y banners</h2><p className="mt-1 text-xs text-slate-500">Subí varias imágenes para crear un slideshow. Podés activar, editar y ordenar cada banner.</p></div>
              <label className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4"><span><span className="block text-sm font-semibold text-slate-800">Tiempo entre banners</span><span className="text-xs text-slate-500">Cada cuánto avanza automáticamente el slideshow</span></span><span className="flex items-center gap-2"><input type="number" min={2} max={30} step={1} value={config.heroIntervalSeconds} onChange={e=>setConfig(c=>({...c,heroIntervalSeconds:Math.min(30,Math.max(2,Number(e.target.value)||2))}))} className="w-20 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"/><span className="text-sm text-slate-500">segundos</span></span></label>
              {config.heroSlides.map((slide,index)=><div key={slide.id} className="space-y-3 rounded-xl border border-slate-200 p-4">
                <div className="flex items-center justify-between"><p className="text-sm font-semibold text-slate-800">Banner {index+1}</p><label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={slide.enabled} onChange={e=>updateSlide(slide.id,{enabled:e.target.checked})}/> Mostrar</label></div>
                <MediaUpload urls={slide.imageUrl?[slide.imageUrl]:[]} onChange={urls=>updateSlide(slide.id,{imageUrl:urls[0]??""})}/>
                <input value={slide.title} onChange={e=>updateSlide(slide.id,{title:e.target.value})} placeholder="Título del banner" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"/>
                <textarea value={slide.subtitle} onChange={e=>updateSlide(slide.id,{subtitle:e.target.value})} placeholder="Texto secundario" rows={2} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"/>
                <div className="grid grid-cols-2 gap-2"><input value={slide.buttonText} onChange={e=>updateSlide(slide.id,{buttonText:e.target.value})} placeholder="Texto del botón" className="min-w-0 rounded-lg border border-slate-200 px-3 py-2 text-sm"/><input value={slide.buttonUrl} onChange={e=>updateSlide(slide.id,{buttonUrl:e.target.value})} placeholder="/productos" className="min-w-0 rounded-lg border border-slate-200 px-3 py-2 text-sm"/></div>
                {config.heroSlides.length>1 && <button onClick={()=>setConfig(c=>({...c,heroSlides:c.heroSlides.filter(s=>s.id!==slide.id)}))} className="text-xs font-semibold text-red-600">Eliminar banner</button>}
              </div>)}
              <button disabled={config.heroSlides.length>=5} onClick={()=>setConfig(c=>({...c,heroSlides:[...c.heroSlides,{id:`hero-${Date.now()}`,title:"Nuevo banner",subtitle:"",imageUrl:"",buttonText:"Ver catálogo",buttonUrl:"/productos",enabled:true}]}))} className="w-full rounded-xl border border-dashed border-slate-300 px-4 py-3 text-sm font-semibold text-slate-600 disabled:opacity-40">+ Agregar banner</button>
              <div className="space-y-4 border-t border-slate-100 pt-5"><div><h3 className="text-sm font-semibold text-slate-800">Imágenes de categorías</h3><p className="mt-1 text-xs text-slate-500">Si cargás una imagen acá, reemplaza la imagen de la categoría solo en la tienda pública.</p></div>{categories.map(cat=><div key={cat.id} className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[140px_1fr]"><div className="flex items-center text-sm font-medium text-slate-700">{cat.name}</div><MediaUpload urls={config.categoryImages[cat.slug]?[config.categoryImages[cat.slug]]:[]} onChange={urls=>setConfig(c=>({...c,categoryImages:{...c.categoryImages,[cat.slug]:urls[0]??""}}))}/></div>)}</div>
              <div className="space-y-3 border-t border-slate-100 pt-5"><h3 className="text-sm font-semibold text-slate-800">Secciones de inicio</h3>{([{key:"categories",label:"Mostrar categorías"},{key:"featured",label:"Mostrar productos destacados"}] as const).map(s=><label key={s.key} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-700"><span>{s.label}</span><input type="checkbox" checked={config.sections[s.key]} onChange={e=>setConfig(c=>({...c,sections:{...c.sections,[s.key]:e.target.checked}}))}/></label>)}</div>
            </div>}
            {tab === "menu" && <div className="space-y-4">
              <div><h2 className="font-semibold text-slate-900">Navegación de la tienda</h2><p className="mt-1 text-xs text-slate-500">Elegí qué enlaces aparecen en el menú. Los destinos de las funciones existentes se mantienen protegidos.</p></div>
              {config.menuItems.map((item,index)=><div key={item.id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3"><span className="w-5 text-xs text-slate-400">{index+1}</span><div className="flex flex-col"><button type="button" disabled={index===0} onClick={()=>moveMenu(index,-1)} className="p-0.5 text-slate-400 disabled:opacity-20" aria-label="Mover arriba"><ArrowUp size={13}/></button><button type="button" disabled={index===config.menuItems.length-1} onClick={()=>moveMenu(index,1)} className="p-0.5 text-slate-400 disabled:opacity-20" aria-label="Mover abajo"><ArrowDown size={13}/></button></div><div className="min-w-0 flex-1 space-y-1"><input value={item.label} onChange={e=>updateMenu(item.id,{label:e.target.value})} className="w-full border-0 p-0 text-sm font-semibold text-slate-800 focus:ring-0"/><p className="text-xs text-slate-400">{item.href}</p></div><label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={item.enabled} onChange={e=>updateMenu(item.id,{enabled:e.target.checked})}/> Mostrar</label></div>)}
              <div className="space-y-2 border-t border-slate-100 pt-4"><h3 className="text-sm font-semibold text-slate-800">Inicio</h3>{([{key:"categories",label:"Categorías"},{key:"featured",label:"Productos destacados"}] as const).map(s=><label key={s.key} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-700"><span>{s.label}</span><input type="checkbox" checked={config.sections[s.key]} onChange={e=>setConfig(c=>({...c,sections:{...c.sections,[s.key]:e.target.checked}}))}/></label>)}</div>
            </div>}
            {tab === "catalog" && <StorefrontCatalogTab categories={categories} value={{ categoryOrder: config.categoryOrder, hiddenCategories: config.hiddenCategories, featuredCategories: config.featuredCategories, featuredProducts: config.featuredProducts }} onChange={(v: CatalogoValue) => setConfig(c => ({ ...c, ...v }))} />}
            {tab === "ficha" && <StorefrontFichaTab value={config.ficha} onChange={(f: FichaProducto) => setConfig(c => ({ ...c, ficha: f }))} />}
          </div>
        </section>
        <section className="space-y-3">
          <div className="flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">Vista previa</h2><p className="text-xs text-slate-500">Previsualización aproximada antes de publicar.</p></div><div className="flex rounded-lg border border-slate-200 bg-white p-1"><button onClick={()=>setDevice("desktop")} className={`rounded-md p-2 ${device==="desktop"?"bg-slate-100 text-slate-900":"text-slate-400"}`} aria-label="Vista escritorio"><Monitor size={16}/></button><button onClick={()=>setDevice("mobile")} className={`rounded-md p-2 ${device==="mobile"?"bg-slate-100 text-slate-900":"text-slate-400"}`} aria-label="Vista celular"><Smartphone size={16}/></button></div></div>
          <div className="flex justify-center rounded-2xl bg-slate-100 p-3 sm:p-5"><div className={`overflow-hidden rounded-xl border border-slate-200 shadow-lg transition-all ${device==="mobile"?"w-[320px]":"w-full"}`} style={{background:config.theme.background,color:config.theme.text}}>
            <div className="flex min-h-14 items-center justify-between gap-2 px-4" style={{background:config.theme.primary,color:config.theme.headerText}}><strong className="truncate text-sm">Portal mayorista</strong><div className="flex gap-3 text-[10px]">{activeMenu.slice(0,device==="mobile"?2:4).map(m=><span key={m.id}>{m.label}</span>)}</div></div>
            {activeSlides.slice(previewSlideIndex, previewSlideIndex + 1).map(s=><div key={s.id} className="relative flex min-h-48 flex-col justify-center gap-3 overflow-hidden p-5" style={{background:s.imageUrl? `linear-gradient(90deg, ${config.theme.primary}dd, ${config.theme.primary}55),url(${s.imageUrl}) center/cover`:config.theme.secondary,color:s.imageUrl?"#fff":config.theme.text}}><h3 className="max-w-sm text-xl font-bold">{s.title}</h3><p className="max-w-sm text-xs opacity-80">{s.subtitle}</p><span className="w-fit rounded-lg px-3 py-2 text-xs font-semibold text-white" style={{background:config.theme.accent}}>{s.buttonText}</span>{activeSlides.length>1 && <span className="absolute bottom-3 right-4 rounded-full bg-black/30 px-2 py-1 text-[10px] text-white">{previewSlideIndex+1} / {activeSlides.length} · cambia cada {config.heroIntervalSeconds}s</span>}</div>)}
            {config.sections.categories && <div className="p-4"><h3 className="mb-3 text-sm font-bold">Nuestras categorías</h3><div className="grid grid-cols-3 gap-2">{["Mates","Bombillas","Accesorios"].map(x=><div key={x} className="rounded-lg p-3 text-center text-[10px]" style={{background:config.theme.secondary}}>{x}</div>)}</div></div>}
            {config.sections.featured && <div className="p-4"><h3 className="mb-3 text-sm font-bold">Productos destacados</h3><div className="grid grid-cols-2 gap-2">{[1,2].map(x=><div key={x} className="rounded-lg border p-3 text-xs" style={{borderColor:config.theme.secondary}}>Producto {x}<div className="mt-2 h-12 rounded" style={{background:config.theme.secondary}}/></div>)}</div></div>}
          </div></div>
          <p className="flex items-center gap-2 text-xs text-slate-400"><Eye size={14}/> La vista previa es orientativa; la tienda real conserva sus productos, precios y funciones.</p>
        </section>
      </div>
    </div>
  );
}
