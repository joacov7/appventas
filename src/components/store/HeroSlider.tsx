"use client";

import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ArrowRight } from "lucide-react";

interface Slide {
  id: string;
  imageUrl: string;
  title: string | null;
  subtitle: string | null;
  buttonText: string | null;
  buttonUrl: string | null;
}

interface HeroSliderProps {
  slides: Slide[];
  intervalSeconds?: number;
}

export function HeroSlider({ slides, intervalSeconds = 5 }: HeroSliderProps) {
  const [current, setCurrent] = useState(0);
  const touchX = useRef<number | null>(null);

  const goTo = (i: number) => setCurrent(((i % slides.length) + slides.length) % slides.length);
  const next = () => goTo(current + 1);
  const prev = () => goTo(current - 1);

  // Auto-avance que se REINICIA cada vez que cambia el slide (incluida la
  // navegación manual): usamos setTimeout con `current` en las dependencias.
  useEffect(() => {
    if (slides.length <= 1) return;
    const id = setTimeout(() => setCurrent((c) => (c + 1) % slides.length), Math.max(2, intervalSeconds) * 1000);
    return () => clearTimeout(id);
  }, [current, slides.length, intervalSeconds]);

  if (slides.length === 0) return null;

  const slide = slides[current];

  function onTouchStart(e: React.TouchEvent) { touchX.current = e.touches[0].clientX; }
  function onTouchEnd(e: React.TouchEvent) {
    if (touchX.current == null) return;
    const dx = e.changedTouches[0].clientX - touchX.current;
    if (Math.abs(dx) > 40) { dx < 0 ? next() : prev(); }
    touchX.current = null;
  }

  return (
    <section
      className="relative w-full overflow-hidden bg-gray-900"
      style={{ height: "clamp(280px, 50vw, 560px)" }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      aria-roledescription="carrusel"
    >
      {/* Imagen */}
      <Image
        key={slide.id}
        src={slide.imageUrl}
        alt={slide.title ?? ""}
        fill
        className="object-cover transition-opacity duration-700"
        priority
        sizes="100vw"
      />

      {/* Overlay */}
      <div className="absolute inset-0 bg-gradient-to-r from-black/60 via-black/20 to-transparent" />

      {/* Contenido */}
      {(slide.title || slide.subtitle || slide.buttonText) && (
        <div className="absolute inset-0 flex items-center">
          <div className="px-8 sm:px-16 max-w-2xl space-y-4">
            {slide.title && (
              <h1 className="text-3xl sm:text-5xl font-bold text-white leading-tight drop-shadow">
                {slide.title}
              </h1>
            )}
            {slide.subtitle && (
              <p className="text-base sm:text-xl text-white/90 drop-shadow">
                {slide.subtitle}
              </p>
            )}
            {slide.buttonText && slide.buttonUrl && (
              <Link
                href={slide.buttonUrl}
                className="inline-flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 text-white px-6 py-3 rounded-xl font-semibold transition-colors shadow-lg"
              >
                {slide.buttonText} <ArrowRight size={18} />
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Flechas */}
      {slides.length > 1 && (
        <>
          <button onClick={prev} aria-label="Banner anterior"
            className="absolute left-3 top-1/2 -translate-y-1/2 bg-white/20 hover:bg-white/40 backdrop-blur-sm text-white rounded-full p-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
            <ChevronLeft size={22} />
          </button>
          <button onClick={next} aria-label="Banner siguiente"
            className="absolute right-3 top-1/2 -translate-y-1/2 bg-white/20 hover:bg-white/40 backdrop-blur-sm text-white rounded-full p-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
            <ChevronRight size={22} />
          </button>

          {/* Puntos */}
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-2">
            {slides.map((_, i) => (
              <button key={i} onClick={() => goTo(i)}
                aria-label={`Ir al banner ${i + 1}`}
                aria-current={i === current ? "true" : undefined}
                className={`h-2 rounded-full transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${i === current ? "bg-white w-6" : "bg-white/50 w-2 hover:bg-white/80"}`} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
