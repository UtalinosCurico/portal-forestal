// El latido del portal: cada cierto rato, y al volver a mirarlo, pregunta si
// hay algo nuevo. Es un solo reloj para todo. Antes habia tres y ademas una
// conexion permanente que en Vercel nunca llegaba a sostenerse.

import { apiRequest } from "./api.js";
import { estado } from "./estado.js";
import { emitir } from "./eventos.js";

const CADA_MS = 45_000;

const tareas = new Set();
let reloj = 0;
let resumen = null;

/** Suma algo que revisar en cada latido. */
export function enCadaLatido(tarea) {
  tareas.add(tarea);
}

export async function latir() {
  if (!estado.token || document.hidden) {
    return;
  }
  await Promise.allSettled([...tareas].map((tarea) => tarea()));
}

export function iniciarPulso() {
  detenerPulso();
  reloj = window.setInterval(latir, CADA_MS);
  latir();
}

export function detenerPulso() {
  window.clearInterval(reloj);
  resumen = null;
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    latir();
  }
});

// ── Cuantas solicitudes hay en cada bandeja ─────────────────────────────────
// `marca` cambia cuando algo se mueve: con eso la lista sabe si tiene que
// volver a cargarse sin pedirla entera cada vez.

export const resumenActual = () => resumen;

export async function pedirResumen() {
  const empresa = estado.empresa;
  const { data } = await apiRequest("/api/solicitudes/resumen");
  if (empresa !== estado.empresa) {
    return resumen;
  }
  resumen = data;
  emitir("resumen", data);
  return data;
}

enCadaLatido(pedirResumen);
