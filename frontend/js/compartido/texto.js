// Texto: escapar, contar y comparar.

/**
 * Deja un valor listo para ponerlo dentro de HTML. Todo lo que escribe una
 * persona (nombres, comentarios, mensajes) pasa por aca antes de mostrarse.
 */
export function escapar(valor) {
  return String(valor ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** "1 producto", "3 productos". */
export function contar(cantidad, uno, varios = `${uno}s`) {
  const n = Number(cantidad) || 0;
  return `${numero(n)} ${n === 1 ? uno : varios}`;
}

const FORMATO_NUMERO = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });

export function numero(valor) {
  return FORMATO_NUMERO.format(Number(valor) || 0);
}

/** Para comparar textos sin fijarse en tildes, mayusculas ni espacios de mas. */
export function normalizar(valor) {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** "Rodrigo Salas" → "RS". */
export function iniciales(nombre) {
  const partes = String(nombre ?? "").trim().split(/\s+/).filter(Boolean);
  if (!partes.length) {
    return "?";
  }
  const ultima = partes.length > 1 ? partes.at(-1)[0] : "";
  return (partes[0][0] + ultima).toUpperCase();
}

/** Arma "?a=1&b=2" saltandose lo que viene vacio. */
export function consulta(valores) {
  const partes = new URLSearchParams();
  Object.entries(valores || {}).forEach(([clave, valor]) => {
    if (valor !== undefined && valor !== null && valor !== "") {
      partes.set(clave, String(valor));
    }
  });
  const texto = partes.toString();
  return texto ? `?${texto}` : "";
}
