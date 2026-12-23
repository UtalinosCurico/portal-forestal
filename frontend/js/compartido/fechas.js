// Fechas en hora de Chile, escritas como las diria una persona.

const ZONA = "America/Santiago";
const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

/** Acepta lo que mandan las dos bases: ISO, "2026-12-22 14:00:00" o solo el dia. */
export function leerFecha(valor) {
  if (!valor) {
    return null;
  }
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? null : valor;
  }
  const texto = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) {
    return new Date(`${texto}T12:00:00.000Z`);
  }
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(texto)) {
    return new Date(`${texto.replace(" ", "T")}Z`);
  }
  const fecha = new Date(texto);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

const PARTES = new Intl.DateTimeFormat("es-CL", {
  timeZone: ZONA,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function partes(fecha) {
  const valores = {};
  for (const { type, value } of PARTES.formatToParts(fecha)) {
    valores[type] = value;
  }
  return valores;
}

/** "22-12-2026 14:05" */
export function fechaExacta(valor) {
  const fecha = leerFecha(valor);
  if (!fecha) {
    return valor ? String(valor) : "-";
  }
  const { day, month, year, hour, minute } = partes(fecha);
  return `${day}-${month}-${year} ${hour}:${minute}`;
}

const CORTA = new Intl.DateTimeFormat("es-CL", { timeZone: ZONA, day: "numeric", month: "short" });

/** "18 dic", y con el año si no es de este: "18 dic 2025". */
export function fechaCorta(valor) {
  const fecha = leerFecha(valor);
  if (!fecha) {
    return "";
  }
  const { year } = partes(fecha);
  const texto = CORTA.format(fecha).replace("-", " ").replace(".", "");
  return year === partes(new Date()).year ? texto : `${texto} ${year}`;
}

const LARGA = new Intl.DateTimeFormat("es-CL", {
  timeZone: ZONA,
  weekday: "long",
  day: "numeric",
  month: "long",
});

/** "Miércoles 23 de diciembre". */
export function fechaLarga(valor = new Date()) {
  const texto = LARGA.format(leerFecha(valor)).replace(",", "");
  return texto[0].toUpperCase() + texto.slice(1);
}

/** "2026-12-23": el dia en Chile, como lo pide el servidor y <input type="date">. */
export function claveDeDia(valor = new Date()) {
  const { year, month, day } = partes(leerFecha(valor));
  return `${year}-${month}-${day}`;
}

/** Cuantos dias de calendario hay entre dos fechas: de anteayer a hoy, dos. */
export function diasEntre(desde, hasta = new Date()) {
  return Math.round((Date.parse(claveDeDia(hasta)) - Date.parse(claveDeDia(desde))) / DIA);
}

/** "hace 5 min", "ayer 18:20", "hace 3 días"; despues de una semana, la fecha. */
export function haceCuanto(valor, ahora = Date.now()) {
  const fecha = leerFecha(valor);
  if (!fecha) {
    return valor ? String(valor) : "-";
  }
  const pasado = ahora - fecha.getTime();
  if (pasado < 0) {
    return fechaExacta(fecha);
  }
  if (pasado < MINUTO) {
    return "recién";
  }
  if (pasado < HORA) {
    return `hace ${Math.floor(pasado / MINUTO)} min`;
  }
  if (pasado < DIA) {
    return `hace ${Math.floor(pasado / HORA)} h`;
  }
  // Por calendario: lo de anteayer a las 20:00 no es "ayer" aunque hayan pasado
  // menos de 48 horas.
  const dias = diasEntre(fecha, ahora instanceof Date ? ahora : new Date(ahora));
  if (dias === 1) {
    const { hour, minute } = partes(fecha);
    return `ayer ${hour}:${minute}`;
  }
  return dias < 7 ? `hace ${dias} días` : fechaCorta(fecha);
}

/** <time> con lo relativo a la vista y la fecha exacta al pasar el mouse. */
export function etiquetaTiempo(valor) {
  const fecha = leerFecha(valor);
  if (!fecha) {
    return "-";
  }
  return `<time datetime="${fecha.toISOString()}" title="${fechaExacta(fecha)}">${haceCuanto(fecha)}</time>`;
}

/** Dias corridos que alguien lleva esperando: "hoy", "1 día", "5 días". */
export function dias(cantidad) {
  const n = Math.max(0, Math.floor(Number(cantidad) || 0));
  if (n === 0) {
    return "hoy";
  }
  return n === 1 ? "1 día" : `${n} días`;
}
