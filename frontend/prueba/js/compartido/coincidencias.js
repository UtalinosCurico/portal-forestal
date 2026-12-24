// Encontrar un producto conocido a partir de lo que alguien va escribiendo, con
// errores de tecleo y palabras a medias. Funciones puras.
//
// Un producto es { nombre, variantes: ["otra forma", …], veces }. La lista llega
// ordenada: lo primero es lo que mas pide ese equipo.

import { normalizar } from "./texto.js";

/** "Papel-Higiénico" → "papel higienico". Igual que la clave del servidor. */
export const claveDe = (texto) =>
  normalizar(normalizar(texto).replace(/[^a-z0-9\s]/g, " "));

const palabrasDe = (texto) => claveDe(texto).split(" ").filter(Boolean);
const CONECTORES = new Set(["de", "del", "la", "el", "para", "con", "y"]);

/** Cuantas letras hay que cambiar, agregar, quitar o dar vuelta; se rinde al pasar `tope`. */
function errores(a, b, tope) {
  if (Math.abs(a.length - b.length) > tope) {
    return tope + 1;
  }
  let antes = [];
  let fila = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const nueva = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const igual = a[i - 1] === b[j - 1];
      nueva[j] = Math.min(fila[j] + 1, nueva[j - 1] + 1, fila[j - 1] + (igual ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        nueva[j] = Math.min(nueva[j], antes[j - 2] + 1);
      }
    }
    if (Math.min(...nueva) > tope) {
      return tope + 1;
    }
    antes = fila;
    fila = nueva;
  }
  return fila[b.length];
}

/** Que tan bien calza lo escrito con una palabra: 0 perfecto, null no calza. */
function calza(escrita, palabra) {
  if (palabra.startsWith(escrita)) {
    return palabra === escrita ? 0 : 0.1;
  }
  // Un numero es una medida o un modelo: o es ese, o es otro producto.
  if (/\d/.test(escrita) || escrita.length < 4) {
    return null;
  }
  const tope = escrita.length >= 8 ? 2 : 1;
  const parecido = Math.min(
    ...[-1, 0, 1].map((n) => errores(escrita, palabra.slice(0, escrita.length + n), tope))
  );
  return parecido <= tope ? parecido : null;
}

/** Cada palabra escrita tiene que estar en el nombre, en cualquier orden. */
function puntaje(escritas, nombre) {
  const palabras = palabrasDe(nombre);
  let total = 0;
  for (const [i, escrita] of escritas.entries()) {
    let mejor = null;
    for (const [j, palabra] of palabras.entries()) {
      const costo = calza(escrita, palabra);
      if (costo !== null && (mejor === null || costo + (j === i ? 0 : 0.3) < mejor)) {
        mejor = costo + (j === i ? 0 : 0.3);
      }
    }
    if (mejor === null) {
      return null;
    }
    total += mejor;
  }
  return total;
}

/** Los productos que calzan con lo escrito, el mas probable primero. */
export function buscarProductos(productos, texto, maximo = 5) {
  const todas = palabrasDe(texto);
  const escritas = todas.filter((palabra, i) => i === todas.length - 1 || !CONECTORES.has(palabra));
  if (!escritas.length) {
    return [];
  }
  return productos
    .map((producto, orden) => {
      const puntajes = [producto.nombre, ...(producto.variantes || [])]
        .map((nombre) => puntaje(escritas, nombre))
        .filter((valor) => valor !== null);
      return { producto, orden, puntos: puntajes.length ? Math.min(...puntajes) : null };
    })
    .filter(({ puntos }) => puntos !== null)
    .sort((a, b) => Math.round(a.puntos) - Math.round(b.puntos) || a.puntos - b.puntos || a.orden - b.orden)
    .slice(0, maximo)
    .map(({ producto }) => producto);
}

/** Es con certeza ese producto: mismo nombre, u otra forma ya declarada. */
export function productoIgual(productos, texto) {
  const clave = claveDe(texto);
  return (
    (clave &&
      (productos.find(({ nombre }) => claveDe(nombre) === clave) ||
        productos.find(({ variantes = [] }) => variantes.includes(clave)))) ||
    null
  );
}

/** Lo que falta para completar la palabra: "Guan" → "tes de nitrilo". */
export function loQueFalta(productos, texto) {
  if (texto.trim().length < 2) {
    return "";
  }
  const llano = (valor) => valor.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const inicio = llano(texto);
  const siguiente = productos.find(
    ({ nombre }) => nombre.length > texto.length && llano(nombre).startsWith(inicio)
  );
  return siguiente ? siguiente.nombre.normalize("NFC").slice(texto.length) : "";
}

/**
 * Lo que probablemente quiso escribir, para preguntarle. Solo si hay un unico
 * candidato: "aceite" puede ser varios, "guante nitrlo" es uno.
 */
export function quisoDecir(productos, texto) {
  if (claveDe(texto).length < 4 || productoIgual(productos, texto)) {
    return null;
  }
  const candidatos = buscarProductos(productos, texto, 2);
  return candidatos.length === 1 ? candidatos[0] : null;
}
