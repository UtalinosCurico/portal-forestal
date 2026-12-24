// Pantallas y direcciones. Cada pantalla tiene la suya (#/solicitudes/78), asi
// que se puede volver atras, abrir en otra pestaña o mandar el enlace.
//
// Una vista es un archivo en vistas/ que exporta `montar(contexto)`. Recibe
// { raiz, ruta, senal } y puede devolver { alCambiarRuta(ruta) } para atender
// los cambios de direccion dentro de la misma pantalla. `senal` se cancela al
// salir: los oyentes y temporizadores registrados con ella se van solos.
// `montar` no espera a irA: irA espera a que la pantalla termine de armarse.

import { porId } from "../compartido/dom.js";
import { icono } from "../compartido/iconos.js";
import { escapar } from "../compartido/texto.js";
import { atenderRetroceso, cerrarParaNavegar, historialQuieto } from "../compartido/ventanas.js";
import { esOficina, estado, rol } from "./estado.js";
import { emitir } from "./eventos.js";
import { mostrarError } from "./mensajes.js";

const CLAVE_ULTIMA = "prueba_last_view";
const TODOS = ["ADMIN", "SUPERVISOR", "JEFE_FAENA", "MECANICO", "OPERADOR"];
// Consumo, stock y cuentas son informacion de gestion: no van a faena.
const SOLO_OFICINA = ["ADMIN", "SUPERVISOR"];

export const VISTAS = {
  inicio: { titulo: "Inicio", icono: "inicio", roles: TODOS },
  solicitudes: { titulo: "Solicitudes", icono: "solicitudes", roles: TODOS },
  reportes: { titulo: "Reportes", icono: "reportes", roles: SOLO_OFICINA },
  usuarios: { titulo: "Usuarios", icono: "usuarios", roles: SOLO_OFICINA },
  powerbi: { titulo: "Power BI", icono: "tendencia", roles: SOLO_OFICINA },
  "como-usar": { titulo: "Cómo usar", icono: "ayuda", roles: TODOS },
};

const MODULOS = {
  inicio: () => import("../vistas/inicio.js"),
  solicitudes: () => import("../vistas/solicitudes/index.js"),
  reportes: () => import("../vistas/reportes/index.js"),
  usuarios: () => import("../vistas/usuarios/index.js"),
  powerbi: () => import("../vistas/powerbi.js"),
  "como-usar": () => import("../vistas/como-usar.js"),
};

const CARPETA_VISTAS = new URL("../../views/", import.meta.url);
const plantillas = new Map();

let montada = null; // { nombre, control, alCambiarRuta, lista }
let ultimaDireccion = "";
let turno = 0;

export const puedeVer = (nombre) => Boolean(VISTAS[nombre]?.roles.includes(rol()));

export const vistaMontada = () => montada?.nombre || null;

function vistaInicial() {
  const guardada = localStorage.getItem(CLAVE_ULTIMA);
  const ultima = guardada === "dashboard" ? "inicio" : guardada;
  if (puedeVer(ultima)) {
    return ultima;
  }
  return esOficina() ? "inicio" : "solicitudes";
}

/** "#/solicitudes/78?bandeja=activas" → { vista, partes: ["78"], filtros } */
function leerDireccion() {
  const [camino, consulta = ""] = location.hash.replace(/^#\/?/, "").split("?");
  const [vista, ...partes] = camino.split("/").filter(Boolean).map(decodeURIComponent);
  return { vista, partes, filtros: new URLSearchParams(consulta) };
}

function traerPlantilla(nombre) {
  if (!plantillas.has(nombre)) {
    const pedido = fetch(new URL(`${nombre}.html`, CARPETA_VISTAS)).then((respuesta) => {
      if (!respuesta.ok) {
        throw new Error("No se pudo abrir esta pantalla.");
      }
      return respuesta.text();
    });
    pedido.catch(() => plantillas.delete(nombre));
    plantillas.set(nombre, pedido);
  }
  return plantillas.get(nombre);
}

/** En el celular se mueve la pagina; en el computador, solo el contenido. */
export function irArriba() {
  porId("contenido").scrollTo(0, 0);
  window.scrollTo(0, 0);
}

function pintarTitulo() {
  const { titulo } = VISTAS[montada?.nombre] || {};
  document.title = titulo ? `${titulo} · Portal de Solicitudes` : "Portal de Solicitudes";
}

function pintarFallo(raiz, error) {
  // Si se publico una version nueva con el portal abierto, sus piezas pueden no
  // calzar con las que ya estaban cargadas. Se ofrece recargar, nunca solo: una
  // recarga automatica mal puesta deja la pantalla dando vueltas.
  const versionNueva = error instanceof SyntaxError;
  const sinRed = error?.sinRed || error instanceof TypeError;
  raiz.innerHTML = `
    <div class="vacio">
      ${icono("alerta", 28)}
      <h2>${versionNueva ? "Hay una versión nueva del portal" : "No se pudo abrir esta pantalla"}</h2>
      <p>${versionNueva ? "Actualiza para seguir." : sinRed ? "Revisa la señal y vuelve a intentar." : escapar(error?.message)}</p>
      <button type="button" class="boton" data-recargar>${versionNueva ? "Actualizar" : "Volver a intentar"}</button>
    </div>`;
  raiz.querySelector("[data-recargar]").addEventListener("click", () => location.reload());
}

function montar(ruta) {
  montada?.control.abort();
  montada = { nombre: ruta.vista, control: new AbortController(), alCambiarRuta: null, lista: null };
  montada.lista = armar(montada, ruta);
  return montada.lista;
}

async function armar(actual, ruta) {
  const { nombre } = actual;
  const miTurno = ++turno;
  const raiz = porId("contenido");
  document.documentElement.dataset.vista = nombre;
  delete document.documentElement.dataset.pantalla;
  localStorage.setItem(CLAVE_ULTIMA, nombre);
  pintarTitulo();
  emitir("vista", nombre);
  raiz.setAttribute("aria-busy", "true");
  // El esqueleto aparece solo si la pantalla demora: si no, es un parpadeo.
  const reloj = window.setTimeout(() => {
    raiz.innerHTML = '<div class="cargando"><i></i><i></i><i></i></div>';
  }, 160);

  try {
    const [plantilla, modulo] = await Promise.all([traerPlantilla(nombre), MODULOS[nombre]()]);
    window.clearTimeout(reloj);
    if (miTurno !== turno) {
      return;
    }
    raiz.innerHTML = plantilla;
    irArriba();
    const control = await modulo.montar({ raiz, ruta, senal: actual.control.signal });
    actual.alCambiarRuta = control?.alCambiarRuta || null;
  } catch (error) {
    window.clearTimeout(reloj);
    if (miTurno === turno) {
      console.error(error);
      pintarFallo(raiz, error);
    }
  } finally {
    if (miTurno === turno) {
      raiz.removeAttribute("aria-busy");
    }
  }
}

/** Muestra lo que diga la direccion. `forzar` vuelve a armar la pantalla. */
export async function mostrarRuta({ forzar = false } = {}) {
  const ruta = leerDireccion();
  if (!puedeVer(ruta.vista)) {
    const inicial = vistaInicial();
    history.replaceState(null, "", `#/${inicial}`);
    ruta.vista = inicial;
    ruta.partes = [];
  }
  if (!forzar && location.hash === ultimaDireccion) {
    return;
  }
  ultimaDireccion = location.hash;
  if (!forzar && montada?.nombre === ruta.vista) {
    const actual = montada;
    await actual.lista;
    if (actual !== montada) {
      return;
    }
    if (actual.alCambiarRuta) {
      try {
        await actual.alCambiarRuta(ruta);
      } catch (error) {
        mostrarError(error);
      }
      return;
    }
  }
  await montar(ruta);
}

/** Va a una direccion: irA("/solicitudes/78"). */
export async function irA(camino, { reemplazar = false } = {}) {
  const sobreVentana = cerrarParaNavegar();
  await historialQuieto();
  const direccion = `#${camino}`;
  if (direccion !== location.hash || sobreVentana) {
    history[reemplazar || sobreVentana ? "replaceState" : "pushState"](null, "", direccion);
  }
  return mostrarRuta();
}

/** Quita lo que hay en pantalla (al cerrar sesion). */
export function vaciarPantalla() {
  turno += 1;
  montada?.control.abort();
  montada = null;
  ultimaDireccion = "";
  porId("contenido").replaceChildren();
  delete document.documentElement.dataset.vista;
  delete document.documentElement.dataset.pantalla;
  history.replaceState(null, "", location.pathname);
  pintarTitulo();
}

export function iniciarNavegacion() {
  window.addEventListener("popstate", () => {
    if (!atenderRetroceso() && estado.user) {
      mostrarRuta();
    }
  });
  window.addEventListener("hashchange", () => estado.user && mostrarRuta());

  document.addEventListener("click", (evento) => {
    const enlace = evento.target.closest?.('a[href^="#/"]');
    const enOtraPestana = evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.button !== 0;
    if (enlace && !enOtraPestana) {
      evento.preventDefault();
      irA(enlace.getAttribute("href").slice(1));
    }
  });
}

/** Deja listas las demas pantallas para que abran al tiro y sin señal. */
export async function precargarVistas() {
  if (!navigator.connection?.saveData) {
    await Promise.allSettled(
      Object.keys(VISTAS)
        .filter(puedeVer)
        .flatMap((nombre) => [traerPlantilla(nombre), MODULOS[nombre]()])
    );
  }
}
