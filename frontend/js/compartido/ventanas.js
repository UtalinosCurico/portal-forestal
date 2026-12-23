// Ventanas (modales, paneles y hojas inferiores): una sola forma de abrirlas y
// cerrarlas. Se encarga de lo que cada vista resolvia por su cuenta: dejar el
// fondo quieto, el foco dentro, Escape, el toque fuera y, en el celular, que el
// boton "atras" cierre la ventana en vez de salir del portal.

import { esAngosto } from "./dispositivo.js";
import { icono } from "./iconos.js";
import { escapar } from "./texto.js";

const ENFOCABLES =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const pila = [];
let scrollGuardado = 0;
// Retrocesos del historial que pedimos nosotros al cerrar con un boton. El
// navegador los hace un instante despues; quien quiera cambiar de direccion
// tiene que esperar a que terminen.
let retrocesosPropios = 0;
let alAquietarse = [];

export const hayVentanas = () => pila.length > 0;

export function historialQuieto() {
  if (!retrocesosPropios) {
    return Promise.resolve();
  }
  return new Promise((listo) => {
    alAquietarse.push(listo);
    // Por si el navegador no avisa: no quedarse esperando para siempre.
    window.setTimeout(() => {
      retrocesosPropios = 0;
      listo();
    }, 400);
  });
}

function fijarFondo() {
  scrollGuardado = window.scrollY;
  document.body.style.top = `-${scrollGuardado}px`;
  document.documentElement.classList.add("con-ventana");
}

function soltarFondo() {
  document.documentElement.classList.remove("con-ventana");
  document.body.style.top = "";
  window.scrollTo(0, scrollGuardado);
}

function enfocables(ventana) {
  return [...ventana.querySelectorAll(ENFOCABLES)].filter((el) => el.offsetParent !== null);
}

/**
 * `antesDeCerrar` puede detener un cierre pedido por la persona (la X, el toque
 * fuera, Escape o "atras"): recibe la palabra final, true o false.
 */
export function abrirVentana(ventana, { alCerrar = null, antesDeCerrar = null, foco = null } = {}) {
  if (!ventana || pila.some((capa) => capa.ventana === ventana)) {
    return;
  }
  if (!pila.length) {
    fijarFondo();
  }
  const enHistorial = esAngosto();
  pila.push({ ventana, alCerrar, antesDeCerrar, enHistorial, focoAnterior: document.activeElement });
  ventana.classList.remove("hidden");
  if (enHistorial) {
    history.pushState({ ventana: true }, "");
  }
  // En el celular no se enfoca un campo solo: levantaria el teclado encima.
  const destino =
    (typeof foco === "string" ? ventana.querySelector(foco) : foco) ||
    ventana.querySelector("[data-foco]");
  if (destino && !(enHistorial && destino.matches("input, textarea, select"))) {
    destino.focus({ preventScroll: true });
  } else {
    const caja = ventana.querySelector(".ventana-caja") || ventana;
    caja.tabIndex = -1;
    caja.focus({ preventScroll: true });
  }
}

function sacar(capa, { tocarHistorial }) {
  pila.splice(pila.indexOf(capa), 1);
  capa.ventana.classList.add("hidden");
  if (capa.enHistorial && tocarHistorial) {
    retrocesosPropios += 1;
    history.back();
  }
  if (!pila.length) {
    soltarFondo();
  }
  if (capa.focoAnterior?.isConnected) {
    capa.focoAnterior.focus?.({ preventScroll: true });
  }
  capa.alCerrar?.();
}

export function cerrarVentana(ventana = pila.at(-1)?.ventana) {
  const capa = pila.find((candidata) => candidata.ventana === ventana);
  if (capa) {
    sacar(capa, { tocarHistorial: true });
  }
}

async function pedirCierre(capa) {
  if (!capa || capa.preguntando) {
    return;
  }
  if (capa.antesDeCerrar) {
    capa.preguntando = true;
    const puede = await capa.antesDeCerrar();
    capa.preguntando = false;
    if (!puede) {
      return;
    }
  }
  cerrarVentana(capa.ventana);
}

/**
 * Cierra todo porque se va a otra pantalla. Devuelve true si la entrada actual
 * del historial era de una ventana: la nueva pantalla la reemplaza, asi "atras"
 * no pasa por un lugar que ya no existe.
 */
export function cerrarParaNavegar() {
  const habiaEntrada = pila.some((capa) => capa.enHistorial);
  while (pila.length) {
    sacar(pila.at(-1), { tocarHistorial: false });
  }
  return habiaEntrada;
}

/**
 * Lo llama el navegador del portal ante cada "atras". Devuelve true si el
 * retroceso era de una ventana y no hay que cambiar de pantalla.
 */
export function atenderRetroceso() {
  if (retrocesosPropios > 0) {
    retrocesosPropios -= 1;
    if (!retrocesosPropios) {
      alAquietarse.forEach((listo) => listo());
      alAquietarse = [];
    }
    return true;
  }
  const capa = pila.at(-1);
  if (capa?.enHistorial && capa.antesDeCerrar) {
    // "Atras" ya salio de la ventana: se repone su lugar mientras se pregunta.
    history.pushState({ ventana: true }, "");
    pedirCierre(capa);
    return true;
  }
  if (capa?.enHistorial) {
    sacar(capa, { tocarHistorial: false });
    return true;
  }
  return false;
}

/**
 * Crea una ventana, la abre y la borra de la pagina al cerrarla.
 * `cuerpo` y `pie` son HTML ya escapado.
 */
export function crearVentana({
  titulo,
  bajada = "",
  cuerpo = "",
  pie = "",
  clase = "",
  foco = null,
  alCerrar = null,
  antesDeCerrar = null,
}) {
  const ventana = document.createElement("div");
  ventana.className = `ventana hidden ${clase}`.trim();
  ventana.innerHTML = `
    <div class="ventana-fondo" data-cerrar></div>
    <section class="ventana-caja" role="dialog" aria-modal="true" aria-label="${escapar(titulo)}">
      <header class="ventana-cabeza">
        <div>
          <h2>${escapar(titulo)}</h2>
          ${bajada ? `<p>${escapar(bajada)}</p>` : ""}
        </div>
        <button class="boton-icono" type="button" data-cerrar aria-label="Cerrar">${icono("cerrar", 20)}</button>
      </header>
      <div class="ventana-cuerpo">${cuerpo}</div>
      ${pie ? `<footer class="ventana-pie">${pie}</footer>` : ""}
    </section>`;
  document.body.appendChild(ventana);
  abrirVentana(ventana, {
    foco,
    antesDeCerrar,
    alCerrar: () => {
      ventana.remove();
      alCerrar?.();
    },
  });
  return ventana;
}

document.addEventListener("click", (evento) => {
  const boton = evento.target.closest?.("[data-cerrar]");
  const ventana = boton?.closest(".ventana");
  if (ventana) {
    pedirCierre(pila.find((capa) => capa.ventana === ventana));
  }
});

document.addEventListener("keydown", (evento) => {
  const capa = pila.at(-1);
  if (!capa) {
    return;
  }
  if (evento.key === "Escape") {
    evento.preventDefault();
    pedirCierre(capa);
    return;
  }
  if (evento.key !== "Tab") {
    return;
  }
  const lista = enfocables(capa.ventana);
  if (!lista.length) {
    evento.preventDefault();
    return;
  }
  const primero = lista[0];
  const ultimo = lista.at(-1);
  const fuera = !capa.ventana.contains(document.activeElement);
  if (evento.shiftKey && (fuera || document.activeElement === primero)) {
    evento.preventDefault();
    ultimo.focus();
  } else if (!evento.shiftKey && (fuera || document.activeElement === ultimo)) {
    evento.preventDefault();
    primero.focus();
  }
});
