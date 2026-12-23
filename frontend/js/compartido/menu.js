// Menu que se abre desde un boton: al lado en el computador, como hoja inferior
// en el celular, donde un menu chico es dificil de acertar.

import { esAngosto } from "./dispositivo.js";
import { icono } from "./iconos.js";
import { escapar } from "./texto.js";
import { cerrarVentana, crearVentana } from "./ventanas.js";

let cerrarActual = null;

function opcionHtml(opcion, indice) {
  if (opcion.separador) {
    return '<hr role="separator" />';
  }
  const marca = opcion.marcado === undefined ? "" : ` aria-checked="${opcion.marcado}"`;
  const rol = opcion.marcado === undefined ? "menuitem" : "menuitemradio";
  return `
    <button type="button" role="${rol}"${marca} data-opcion="${indice}" class="${opcion.peligro ? "es-peligro" : ""}">
      ${opcion.tono ? `<i class="punto" data-tono="${opcion.tono}"></i>` : ""}
      ${opcion.icono ? icono(opcion.icono, 18) : ""}
      <span>${escapar(opcion.texto)}${opcion.detalle ? `<small>${escapar(opcion.detalle)}</small>` : ""}</span>
      ${opcion.contador ? `<b class="contador">${escapar(opcion.contador)}</b>` : ""}
      ${opcion.marcado ? icono("visto", 16) : ""}
    </button>`;
}

/**
 * opciones: [{ texto, detalle, icono, tono, contador, marcado, peligro, accion }]
 * o { separador: true }. Con `bajada` el menu lleva cabecera tambien en el
 * computador.
 */
export function abrirMenu(boton, opciones, { titulo = "Opciones", bajada = "" } = {}) {
  cerrarActual?.();
  const visibles = opciones.filter(Boolean);
  const lista = visibles.map(opcionHtml).join("");

  if (esAngosto()) {
    const hoja = crearVentana({
      titulo,
      bajada,
      clase: "ventana-hoja",
      cuerpo: `<div class="menu-lista" role="menu">${lista}</div>`,
    });
    hoja.querySelector(".menu-lista").addEventListener("click", (evento) => {
      const elegido = evento.target.closest("[data-opcion]");
      if (elegido) {
        cerrarVentana(hoja);
        visibles[Number(elegido.dataset.opcion)].accion?.();
      }
    });
    return;
  }

  const menu = document.createElement("div");
  menu.className = "menu menu-lista";
  menu.setAttribute("role", "menu");
  menu.innerHTML = bajada
    ? `<div class="menu-cabeza"><strong>${escapar(titulo)}</strong><small>${escapar(bajada)}</small></div>${lista}`
    : lista;
  document.body.appendChild(menu);
  ubicar(menu, boton);
  boton.setAttribute("aria-expanded", "true");

  const control = new AbortController();
  const { signal } = control;
  const cerrar = (devolverFoco = false) => {
    control.abort();
    menu.remove();
    boton.setAttribute("aria-expanded", "false");
    cerrarActual = null;
    if (devolverFoco && boton.isConnected) {
      boton.focus({ preventScroll: true });
    }
  };
  cerrarActual = cerrar;

  const botones = [...menu.querySelectorAll("[data-opcion]")];
  (menu.querySelector('[aria-checked="true"]') || botones[0])?.focus({ preventScroll: true });

  menu.addEventListener("click", (evento) => {
    const elegido = evento.target.closest("[data-opcion]");
    if (elegido) {
      cerrar(true);
      visibles[Number(elegido.dataset.opcion)].accion?.();
    }
  });
  document.addEventListener(
    "pointerdown",
    (evento) => {
      if (!menu.contains(evento.target) && !boton.contains(evento.target)) {
        cerrar();
      }
    },
    { signal }
  );
  document.addEventListener(
    "keydown",
    (evento) => {
      const actual = botones.indexOf(document.activeElement);
      const mover = { ArrowDown: actual + 1, ArrowUp: actual - 1, Home: 0, End: botones.length - 1 };
      if (evento.key === "Escape") {
        evento.preventDefault();
        evento.stopImmediatePropagation();
        cerrar(true);
      } else if (evento.key === "Tab") {
        cerrar();
      } else if (evento.key in mover) {
        evento.preventDefault();
        botones[(mover[evento.key] + botones.length) % botones.length].focus();
      }
    },
    { signal, capture: true }
  );
  // El menu queda fijo en la pantalla: si lo de atras se mueve, ya no apunta a
  // su boton.
  window.addEventListener("resize", () => cerrar(), { signal });
  window.addEventListener(
    "scroll",
    (evento) => {
      if (!menu.contains(evento.target)) {
        cerrar();
      }
    },
    { signal, capture: true }
  );
}

export const menuAbierto = () => Boolean(cerrarActual);

export function ubicar(flotante, ancla) {
  const caja = ancla.getBoundingClientRect();
  const { offsetWidth: ancho, offsetHeight: alto } = flotante;
  const margen = 8;
  const izquierda = Math.min(
    Math.max(margen, caja.right - ancho),
    window.innerWidth - ancho - margen
  );
  const cabeAbajo = caja.bottom + alto + margen <= window.innerHeight;
  const arriba = cabeAbajo ? caja.bottom + 4 : Math.max(margen, caja.top - alto - 4);
  flotante.style.left = `${Math.round(izquierda)}px`;
  flotante.style.top = `${Math.round(arriba)}px`;
}
