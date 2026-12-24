// El mensaje breve que aparece abajo: que se hizo, o que no se pudo. Puede
// llevar un boton, por ejemplo "Deshacer".

import { icono } from "../compartido/iconos.js";

const DURACION_MS = 3200;
const DURACION_CON_BOTON_MS = 8000;

let caja = null;
let reloj = 0;

function crearCaja() {
  caja = document.createElement("div");
  caja.className = "mensaje hidden";
  document.body.appendChild(caja);
}

export function ocultarMensaje() {
  window.clearTimeout(reloj);
  caja?.classList.add("hidden");
}

/** boton: { texto, accion } */
export function mostrarMensaje(texto, { error = false, boton = null, fijo = false } = {}) {
  if (!caja) {
    crearCaja();
  }
  window.clearTimeout(reloj);
  caja.className = `mensaje${error ? " es-error" : ""}`;
  caja.setAttribute("role", error ? "alert" : "status");
  caja.innerHTML = `${icono(error ? "alerta" : "visto", 18)}<span></span>`;
  caja.querySelector("span").textContent = texto;
  if (boton) {
    const elemento = document.createElement("button");
    elemento.type = "button";
    elemento.textContent = boton.texto;
    elemento.addEventListener("click", () => {
      ocultarMensaje();
      boton.accion();
    });
    caja.appendChild(elemento);
  }
  if (!fijo) {
    reloj = window.setTimeout(ocultarMensaje, boton ? DURACION_CON_BOTON_MS : DURACION_MS);
  }
}

export function mostrarError(error) {
  if (!error?.cancelado) {
    mostrarMensaje(error?.message || String(error), { error: true });
  }
}

/** Ejecuta algo que puede fallar y, si falla, lo dice. Devuelve si resulto. */
export async function intentar(accion) {
  try {
    await accion();
    return true;
  } catch (error) {
    mostrarError(error);
    return false;
  }
}

/** Igual, con el boton detenido mientras dura: un doble toque no repite nada. */
export async function intentarCon(boton, accion) {
  if (boton.disabled) {
    return false;
  }
  boton.disabled = true;
  boton.setAttribute("aria-busy", "true");
  try {
    return await intentar(accion);
  } finally {
    boton.disabled = false;
    boton.removeAttribute("aria-busy");
  }
}
