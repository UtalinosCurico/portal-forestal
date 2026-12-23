// El servidor guarda el historial y los avisos como texto con partes separadas
// por "|". Los registros antiguos traen codigos ("POR_GESTIONAR -> ENVIADO"),
// "Item:" y campos que no cambiaron. Se arreglan al mostrarlos, para que
// tambien lo viejo se lea bien.

import { ESTADO_PRODUCTO, ESTADO_SOLICITUD } from "./estados.js";

const nombres = (estados) =>
  Object.fromEntries(Object.entries(estados).map(([codigo, { nombre }]) => [codigo, nombre]));

const DE_PRODUCTO = nombres(ESTADO_PRODUCTO);
const DE_SOLICITUD = nombres(ESTADO_SOLICITUD);

const SIN_DATO = /^(sin registrar|sin encargado|sin comentario|sin detalle|-)$/i;

/** Devuelve la parte legible, o null si no aporta nada. */
export function humanizarParte(parte, { esProducto = false } = {}) {
  const texto = String(parte || "")
    .trim()
    .replace(/^Item agregado:/, "Producto agregado:")
    .replace(/^Item eliminado:/, "Producto eliminado:")
    .replace(/^Item:/, "Producto:")
    .replace(/\s*->\s*/g, " → ");
  const separador = texto.indexOf(":");
  if (separador < 0) {
    return texto || null;
  }
  const etiqueta = texto.slice(0, separador).trim();
  const original = texto.slice(separador + 1).trim();
  if (SIN_DATO.test(original)) {
    return null;
  }
  let valor = original;
  if (/estado|transici/i.test(etiqueta)) {
    // ENTREGADO es "Entregado" en un producto y "Entregada" en la solicitud.
    const mapa = esProducto
      ? { ...DE_SOLICITUD, ...DE_PRODUCTO }
      : { ...DE_PRODUCTO, ...DE_SOLICITUD };
    valor = valor.replace(/\b[A-Z][A-Z_]+\b/g, (codigo) => mapa[codigo] || codigo);
  }
  const lados = valor.split(" → ");
  if (lados.length === 2 && lados[0].trim() === lados[1].trim()) {
    return null;
  }
  // Si no hubo que traducir se devuelve tal cual: un "10:30" escrito a mano no
  // debe quedar "10: 30".
  return valor === original ? texto : `${etiqueta}: ${valor}`;
}

export function humanizarPartes(detalle, opciones) {
  return String(detalle || "")
    .split("|")
    .map((parte) => humanizarParte(parte, opciones))
    .filter(Boolean);
}

/** Un aviso en una linea: "Cadena 3/8 · lleva 9 días sin movimiento · Por gestionar". */
export function detalleDeAviso({ mensaje, tipo }) {
  return (
    humanizarPartes(mensaje, { esProducto: /ITEM/.test(tipo) })
      .filter((parte) => !/^Equipo:/.test(parte))
      // El numero de un producto se confunde con el de la solicitud.
      .map((parte) => parte.replace(/^(?:(?:Repuesto|Producto|Estado|Acción|Atraso): )+(?:#\d+ )?/, ""))
      .join(" · ")
  );
}

const ACCIONES = {
  SOLICITUD_CREADA: "Solicitud creada",
  CREADA: "Solicitud creada",
  ESTADO_ACTUALIZADO: "Cambio de estado",
  SOLICITUD_REUTILIZADA: "Productos agregados",
  SOLICITUD_ACTUALIZADA: "Solicitud actualizada",
  SOLICITUD_ELIMINADA: "Solicitud eliminada",
  SOLICITUD_ARCHIVADA: "Solicitud archivada",
  SOLICITUD_RESTAURADA: "Solicitud restaurada",
  ESTADO_AUTO_POR_PRODUCTOS: "Estado según sus productos",
  COMENTARIO_PROCESO: "Nota de seguimiento",
  ITEM_CREADO: "Producto agregado",
  ITEM_ACTUALIZADO: "Producto actualizado",
  ITEMS_ACTUALIZADOS: "Productos actualizados",
  ITEM_ELIMINADO: "Producto eliminado",
  ESTADO_ITEM_REVERTIDO: "Producto revertido",
  MENSAJE_ENVIADO: "Mensaje enviado",
  MENSAJE: "Mensaje enviado",
};

export function nombreAccion(accion) {
  const codigo = String(accion || "").trim();
  if (ACCIONES[codigo]) {
    return ACCIONES[codigo];
  }
  const texto = codigo.toLowerCase().replaceAll("_", " ");
  return texto ? texto[0].toUpperCase() + texto.slice(1) : "Movimiento";
}

export const esAccionDeProducto = (accion) => /^(ITEM|ESTADO_ITEM)/.test(String(accion || ""));
