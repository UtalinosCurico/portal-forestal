// Como se nombra lo que hay en una solicitud. Funciones puras.

import { ROL } from "../../compartido/estados.js";
import { numero } from "../../compartido/texto.js";

/** "Lima redonda 7/32 y 5 productos más" → ["Lima redonda 7/32", "y 5 más"]. */
export function partirResumen(solicitud) {
  const resumen = solicitud.resumen_items || solicitud.repuesto || "Sin productos";
  const partes = /^(.*) y (\d+)(?: productos?)? más$/.exec(resumen);
  return partes ? [partes[1], `y ${partes[2]} más`] : [resumen, ""];
}

const PARTES_AVANCE = [
  ["por_gestionar", "pendiente", "por gestionar", "por gestionar"],
  ["gestionados", "gestion", "gestionado", "gestionados"],
  ["enviados", "despacho", "enviado", "enviados"],
  ["entregados", "listo", "entregado", "entregados"],
];

/** Lo que falta y lo que va, en el orden del proceso. */
export function partesDeAvance(resumen = {}) {
  return PARTES_AVANCE.map(([clave, tono, uno, varios]) => {
    const cantidad = Number(resumen[clave] || 0);
    return { tono, cantidad, texto: `${numero(cantidad)} ${cantidad === 1 ? uno : varios}` };
  }).filter(({ cantidad }) => cantidad);
}

/** Lo mismo que manda la lista (item_status_summary), contado desde los productos. */
export function resumirProductos(productos = []) {
  const contar = (estado) => productos.filter((producto) => producto.estado_item === estado).length;
  return {
    por_gestionar: contar("POR_GESTIONAR"),
    gestionados: contar("GESTIONADO"),
    enviados: contar("ENVIADO"),
    entregados: contar("ENTREGADO"),
  };
}

/** "Rodrigo Salas · Jefe de faena · Maule Norte 2" */
export const etiquetaDeContacto = ({ nombre, rol, equipo_nombre: equipo }) =>
  [nombre, ROL[rol] || rol, equipo].filter(Boolean).join(" · ");

// "3 cajas de guantes": la segunda palabra es la unidad, no el producto.
const CON_UNIDAD =
  /^(unidad(?:es)?|un|und|uds?|par(?:es)?|rollos?|cajas?|bolsas?|litros?|lts?|metros?|mts?|kilos?|kgs?|bid[oó]n(?:es)?|tambor(?:es)?|gal[oó]n(?:es)?|paquetes?|sacos?|baldes?|tarros?|tubos?|resmas?)\.?\s+(?:de\s+)?(\S.*)$/i;

function leerLinea(linea) {
  // La cantidad primero: "2 guantes", "3x aceite".
  const antes = /^(\d{1,4})\s*(?:x|×|-)?\s+(\S.*)$/i.exec(linea);
  if (antes) {
    const conUnidad = CON_UNIDAD.exec(antes[2]);
    return {
      cantidad: Number(antes[1]) || 1,
      nombre_item: conUnidad ? conUnidad[2] : antes[2],
      unidad_medida: conUnidad ? conUnidad[1].toLowerCase() : "",
    };
  }
  // O al final: "guantes x2", "guantes: 2", "guantes (2)". "Perno 3 x 40" es una
  // medida, no cuarenta pernos.
  const despues = /^(.*\S)(?:\s+x(?=\d)|(?<!\d)\s+x\s+|\s*:\s*|\s*\()(\d{1,4})\)?$/i.exec(linea);
  if (despues) {
    return { cantidad: Number(despues[2]) || 1, nombre_item: despues[1], unidad_medida: "" };
  }
  return { cantidad: 1, nombre_item: linea, unidad_medida: "" };
}

/** Lee una lista pegada desde un mensaje: un producto por linea. */
export function leerLista(texto) {
  return String(texto || "")
    .split(/\r?\n/)
    .map((linea) => linea.replace(/^\s*(?:[-–•*·]+|\d+[.)])\s+/, "").trim())
    .filter(Boolean)
    .map(leerLinea);
}
