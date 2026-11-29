const ZONA_ARGENTINA = "America/Argentina/Buenos_Aires";

export function esLunesEnArgentina(fecha: Date): boolean {
  const dia = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    timeZone: ZONA_ARGENTINA,
  }).format(fecha);
  return dia === "Mon";
}

export function fechaHoraArgentina(fecha: Date): string {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: ZONA_ARGENTINA,
    dateStyle: "short",
    timeStyle: "medium",
  }).format(fecha);
}
