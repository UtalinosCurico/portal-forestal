// Los codigos que guarda la base y como se leen en pantalla. Es el unico lugar
// donde estan escritos: antes habia una copia en cada vista.

import { icono } from "./iconos.js";

export const ESTADO_SOLICITUD = {
  PENDIENTE: { nombre: "Pendiente", tono: "pendiente", icono: "reloj" },
  EN_REVISION: { nombre: "En gestión", tono: "gestion", icono: "herramientas" },
  APROBADO: { nombre: "Aprobada", tono: "gestion", icono: "visto" },
  EN_DESPACHO: { nombre: "En despacho", tono: "despacho", icono: "camion" },
  ENTREGADO: { nombre: "Entregada", tono: "listo", icono: "visto" },
  RECHAZADO: { nombre: "Rechazada", tono: "mal", icono: "cerrar" },
};

export const ESTADO_PRODUCTO = {
  POR_GESTIONAR: { nombre: "Por gestionar", tono: "pendiente" },
  GESTIONADO: { nombre: "Gestionado", tono: "gestion" },
  ENVIADO: { nombre: "Enviado", tono: "despacho" },
  ENTREGADO: { nombre: "Entregado", tono: "listo" },
  RESUELTO_FAENA: { nombre: "Resuelto en faena", tono: "neutro" },
  NO_APLICA: { nombre: "No aplica", tono: "neutro" },
};

/** Los que avanzan por el proceso. Resuelto en faena y No aplica quedan fuera. */
export const CADENA_PRODUCTO = ["POR_GESTIONAR", "GESTIONADO", "ENVIADO", "ENTREGADO"];

export const ROL = {
  ADMIN: "Administrador",
  SUPERVISOR: "Supervisor",
  SECRETARIA: "Secretaría",
  JEFE_FAENA: "Jefe de faena",
  MECANICO: "Mecánico",
  OPERADOR: "Operador",
};

export function nombreEstado(estado) {
  return ESTADO_SOLICITUD[estado]?.nombre || estado || "-";
}

export function nombreEstadoProducto(estado) {
  return ESTADO_PRODUCTO[estado]?.nombre || estado || "-";
}

function pildora(definicion, estado) {
  return `<span class="estado" data-tono="${definicion?.tono || "neutro"}">${definicion?.nombre || estado || "-"}</span>`;
}

/** El dibujo del estado, para reconocer cada solicitud antes de leerla. */
export function fichaSolicitud({ estado, archivado }) {
  const { tono, icono: dibujo } = ESTADO_SOLICITUD[estado] || {};
  return archivado
    ? `<span class="ficha-icono">${icono("archivo", 21)}</span>`
    : `<span class="ficha-icono" data-tono="${tono || "neutro"}">${icono(dibujo || "solicitudes", 21)}</span>`;
}

export function pildoraSolicitud(estado) {
  return pildora(ESTADO_SOLICITUD[estado], estado);
}

export function pildoraProducto(estado) {
  return pildora(ESTADO_PRODUCTO[estado], estado);
}
