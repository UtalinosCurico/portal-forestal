// Unidades de medida junto a su cantidad.

import { numero } from "./texto.js";

// Las unidades se escriben a mano. Se pasan a plural solo las conocidas; "talla
// 42" o "bidón 5 L" se dejan como estan, salvo la primera palabra si corresponde.
const PLURAL = {
  unidad: "unidades",
  par: "pares",
  rollo: "rollos",
  caja: "cajas",
  bolsa: "bolsas",
  litro: "litros",
  metro: "metros",
  kilo: "kilos",
  bidón: "bidones",
  tambor: "tambores",
  galón: "galones",
  paquete: "paquetes",
  saco: "sacos",
  balde: "baldes",
  tarro: "tarros",
  tubo: "tubos",
  juego: "juegos",
  kit: "kits",
  resma: "resmas",
  tira: "tiras",
  cartucho: "cartuchos",
  docena: "docenas",
};

// Al reves, para "1 cajas".
const SINGULAR = Object.fromEntries(
  Object.entries(PLURAL).map(([uno, varios]) => [varios, uno])
);

// Lo que se escribe abreviado o sin tilde, y como lo juntan los reportes.
const COMPLETA = {
  un: "unidad",
  und: "unidad",
  uni: "unidad",
  unid: "unidad",
  pza: "unidad",
  pzas: "unidad",
  mt: "metro",
  mts: "metro",
  lt: "litro",
  lts: "litro",
  cj: "caja",
  cjs: "caja",
  paq: "paquete",
  bidon: "bidón",
  galon: "galón",
};

/** Para sugerir cuando el producto todavia no tiene unidades conocidas. */
export const UNIDADES_COMUNES = ["unidad", "par", "caja", "rollo", "paquete", "litro", "metro", "bidón"];

export function unidadPara(cantidad, unidad) {
  const [primera, ...resto] = String(unidad || "").trim().split(" ");
  const palabra = COMPLETA[primera.toLowerCase()] || primera;
  const otra = (Number(cantidad) === 1 ? SINGULAR : PLURAL)[palabra.toLowerCase()];
  return [otra || palabra, ...resto].join(" ").replace(/(\d) l$/, "$1 L");
}

/** "21 rollos", "2 talla 42" → "2 × talla 42", "4" si no hay unidad. */
export function cantidadConUnidad(cantidad, unidad) {
  const nombre = unidadPara(cantidad, unidad);
  if (!nombre) {
    return numero(cantidad);
  }
  return /^talla\b/i.test(nombre) ? `${numero(cantidad)} × ${nombre}` : `${numero(cantidad)} ${nombre}`;
}
