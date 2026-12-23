// El portal como aplicacion: el service worker y el boton "Instalar".

import { esAppInstalada, esIOS } from "../compartido/dispositivo.js";
import { icono } from "../compartido/iconos.js";
import { estado, VERSION } from "./estado.js";
import { emitir, escuchar } from "./eventos.js";
import { mostrarMensaje } from "./mensajes.js";
import { irA } from "./navegacion.js";

const CLAVE_OCULTAR = "fmn_install_dismissed";
// El mismo nombre esta en sw.js.
const DATOS_GUARDADOS = "portal-datos";

let invitacion = null;
let versionAvisada = false;

export const puedeInstalarse = () => !esAppInstalada() && (esIOS() || Boolean(invitacion));

export async function instalar() {
  document.getElementById("invitacion-instalar")?.remove();
  if (invitacion) {
    invitacion.prompt();
    await invitacion.userChoice;
    invitacion = null;
    return;
  }
  mostrarMensaje(
    esIOS()
      ? "En Safari toca Compartir y luego Agregar a inicio."
      : "Abre el menú del navegador y elige Instalar app."
  );
}

/**
 * Le cuenta al service worker que archivos uso esta version, para que el portal
 * abra sin señal. Sale de lo que de verdad se cargo: no hay lista que mantener.
 */
export async function guardarParaSinSenal() {
  if (!("serviceWorker" in navigator)) {
    return;
  }
  const direcciones = performance
    .getEntriesByType("resource")
    .map(({ name }) => name)
    .filter((direccion) => direccion.includes(`/v/${VERSION}/`));
  const encargo = { tipo: "guardar", version: VERSION, direcciones: [...new Set(direcciones)] };
  const registro = await navigator.serviceWorker.ready;
  registro.active.postMessage(encargo);
  // Recien publicada una version, el service worker anterior sigue a cargo un
  // rato, y el del portal antiguo no conoce este encargo: se le repite al nuevo.
  const nuevo = registro.installing || registro.waiting;
  nuevo?.addEventListener("statechange", () => {
    if (nuevo.state === "activated") {
      nuevo.postMessage(encargo);
    }
  });
}

/** Al salir no queda nada de una persona en el equipo. */
export function olvidarGuardado() {
  window.caches?.delete(DATOS_GUARDADOS);
}

/** Una sola invitacion, hasta que la cierren. */
export function invitarAInstalar() {
  if (!puedeInstalarse() || localStorage.getItem(CLAVE_OCULTAR) || document.getElementById("invitacion-instalar")) {
    return;
  }
  const franja = document.createElement("aside");
  franja.id = "invitacion-instalar";
  franja.className = "invitacion";
  franja.innerHTML = `
    <p>${
      esIOS()
        ? "Tenlo a mano: toca <strong>Compartir</strong> y luego <strong>Agregar a inicio</strong>."
        : "Instala el portal para abrirlo desde tu pantalla de inicio."
    }</p>
    ${esIOS() ? "" : '<button type="button" class="boton chico" data-instalar>Instalar</button>'}
    <button type="button" class="boton-icono" data-ocultar aria-label="No mostrar más">${icono("cerrar", 18)}</button>`;
  franja.addEventListener("click", (evento) => {
    if (evento.target.closest("[data-ocultar]")) {
      franja.remove();
    } else if (evento.target.closest("[data-instalar]")) {
      instalar();
    } else {
      return;
    }
    localStorage.setItem(CLAVE_OCULTAR, "1");
  });
  document.body.appendChild(franja);
}

export function prepararInstalacion() {
  if ("serviceWorker" in navigator) {
    // La pagina nunca se recarga sola por un service worker nuevo: asi fue como
    // el login quedo alguna vez dando vueltas sin dejar escribir la clave.
    navigator.serviceWorker.register(`/sw.js?v=${VERSION}`).catch(() => {});
    navigator.serviceWorker.addEventListener("message", ({ data }) => {
      if (data?.tipo === "abrir") {
        // Se toco un aviso del celular con el portal ya abierto.
        const camino = String(data.url).split("#")[1];
        if (camino && estado.user) {
          irA(camino);
        } else if (camino) {
          // En la pantalla de ingreso: se abre al entrar.
          history.replaceState(null, "", `#${camino}`);
        }
      } else if (data?.tipo === "fresco") {
        // Se mostro lo guardado y despues llego algo distinto del servidor.
        emitir("refrescar");
      }
    });
  }

  window.addEventListener("beforeinstallprompt", (evento) => {
    evento.preventDefault();
    invitacion = evento;
    if (document.documentElement.dataset.vista) {
      invitarAInstalar();
    }
  });
  window.addEventListener("appinstalled", () => {
    invitacion = null;
    document.getElementById("invitacion-instalar")?.remove();
  });

  // Hay una version nueva publicada: se ofrece, y la persona elige cuando.
  escuchar("version-nueva", () => {
    if (versionAvisada) {
      return;
    }
    versionAvisada = true;
    mostrarMensaje("Hay una versión nueva del portal", {
      fijo: true,
      boton: { texto: "Actualizar", accion: () => location.reload() },
    });
  });
}
