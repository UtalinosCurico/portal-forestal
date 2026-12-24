// Lo que rodea a cada pantalla: el menu del costado en el computador (la banda de
// arriba en el celular), la barra de abajo, el cambio de empresa y la cuenta.

import { esAngosto } from "../compartido/dispositivo.js";
import { mostrar, pintar, porId } from "../compartido/dom.js";
import { ROL } from "../compartido/estados.js";
import { icono } from "../compartido/iconos.js";
import { abrirMenu } from "../compartido/menu.js";
import { contar, escapar, iniciales } from "../compartido/texto.js";
import { apiRequest } from "./api.js";
import { abrirAvisos } from "./avisos.js";
import { abrirBuscador } from "./buscador.js";
import { elegirEmpresa, empresaActual } from "./empresa.js";
import { esAdmin, esOficina, estado, nombreUsuario, rol } from "./estado.js";
import { escuchar } from "./eventos.js";
import { instalar, puedeInstalarse } from "./instalacion.js";
import { mostrarError } from "./mensajes.js";
import { irA, puedeVer, VISTAS } from "./navegacion.js";
import { resumenActual } from "./pulso.js";

const EN_BANDA = ["inicio", "solicitudes", "reportes", "usuarios", "powerbi"];
const DATASCOPE = "https://app.mydatascope.com/";
const CLAVE_NOVEDADES = "prueba_novedades_seen_at";

const sinRevisar = { novedades: 0, feedback: 0 };
let vista = null;
let cerrarSesion = () => {};

/** Lo que espera a esta persona: pedidos por atender o entregas por confirmar. */
function porAtender() {
  const bandejas = resumenActual()?.bandejas;
  return Number((esOficina() ? bandejas?.pendientes : bandejas?.despacho) || 0);
}

function enlace(nombre, contador = 0) {
  const { titulo, icono: dibujo } = VISTAS[nombre];
  return `
    <a href="#/${nombre}" title="${titulo}"${vista === nombre ? ' aria-current="page"' : ""}>
      ${icono(dibujo, 20)}<span>${titulo}</span>
      ${contador ? `<b class="contador">${contador > 99 ? "99+" : contador}</b>` : ""}
    </a>`;
}

function pintarSecciones() {
  const pendientes = porAtender();
  pintar(
    porId("nav-principal"),
    EN_BANDA.filter(puedeVer)
      .map((nombre) => enlace(nombre, nombre === "solicitudes" ? pendientes : 0))
      .join("") +
      `<a href="${DATASCOPE}" title="DataScope" target="_blank" rel="noopener noreferrer">
        ${icono("afuera", 20)}<span>DataScope</span></a>`
  );
  const sinLeer = Number(document.documentElement.dataset.sinLeer || 0);
  pintar(
    porId("barra"),
    `${enlace("inicio")}
     ${enlace("solicitudes", pendientes)}
     <a class="barra-pedir" href="#/solicitudes/nueva">${icono("mas", 24)}<span>Pedir</span></a>
     <button type="button" data-abrir="avisos">${icono("campana", 20)}<span>Avisos</span>
       <b class="contador${sinLeer ? "" : " hidden"}" data-contador-avisos>${sinLeer}</b></button>
     <button type="button" data-abrir="mas" aria-haspopup="menu">${icono("menu", 20)}<span>Más</span>
       ${sinRevisar.novedades + sinRevisar.feedback ? '<i class="punto-nuevo"></i>' : ""}</button>`
  );
}

function pintarEmpresa() {
  const boton = porId("btn-empresa");
  const actual = empresaActual();
  mostrar(boton, estado.empresaPuedeCambiar && Boolean(actual));
  if (actual) {
    pintar(
      boton,
      `<i class="punto" data-tono="${actual.id}"></i><span>${escapar(actual.nombre)}</span>${icono("abajo", 16)}`
    );
    boton.setAttribute("aria-label", `Empresa: ${actual.nombre}. Cambiar`);
    boton.title = actual.nombre;
  }
}

export function pintarMarco() {
  pintarSecciones();
  pintarEmpresa();
  pintar(
    porId("btn-cuenta"),
    `<b class="avatar">${escapar(iniciales(nombreUsuario()))}${
      sinRevisar.novedades + sinRevisar.feedback ? '<i class="punto-nuevo"></i>' : ""
    }</b>
     <span><strong>${escapar(nombreUsuario())}</strong><small>${escapar(ROL[rol()] || rol())}</small></span>`
  );
}

// ── Menus ────────────────────────────────────────────────────────────────────

function elegirDeEmpresas() {
  abrirMenu(
    porId("btn-empresa"),
    estado.empresas.map((empresa) => ({
      texto: empresa.nombre,
      detalle: contar(empresa.equipos?.length, "equipo"),
      tono: empresa.id,
      marcado: empresa.id === estado.empresa,
      accion: () => elegirEmpresa(empresa.id),
    })),
    { titulo: "Empresa" }
  );
}

const abrirApoyo = (archivo, funcion) => async () => {
  try {
    const modulo = await import(`../apoyo/${archivo}.js`);
    await modulo[funcion]();
  } catch (error) {
    mostrarError(error);
  }
};

const abrirAsistente = abrirApoyo("asistente", "alternarAsistente");

function abrirCuenta(boton) {
  const enCelular = esAngosto();
  const equipo = estado.user?.equipo_nombre;
  abrirMenu(
    boton,
    [
      ...(enCelular
        ? EN_BANDA.slice(2)
            .filter(puedeVer)
            .map((nombre) => ({
              texto: VISTAS[nombre].titulo,
              icono: VISTAS[nombre].icono,
              accion: () => irA(`/${nombre}`),
            }))
        : []),
      enCelular && { texto: "PumAI, tu asistente", icono: "puma", accion: abrirAsistente },
      enCelular && { separador: true },
      {
        texto: "Novedades",
        icono: "megafono",
        contador: sinRevisar.novedades || "",
        accion: () => {
          sinRevisar.novedades = 0;
          localStorage.setItem(CLAVE_NOVEDADES, new Date().toISOString());
          pintarMarco();
          abrirApoyo("novedades", "abrirNovedades")();
        },
      },
      {
        texto: "Ideas y errores",
        icono: "idea",
        contador: sinRevisar.feedback || "",
        accion: abrirApoyo("feedback", "abrirFeedback"),
      },
      { texto: "Cómo usar el portal", icono: "ayuda", accion: () => irA("/como-usar") },
      {
        texto: "DataScope",
        icono: "afuera",
        accion: () => window.open(DATASCOPE, "_blank", "noopener"),
      },
      puedeInstalarse() && {
        texto: "Instalar en este equipo",
        icono: "descargar",
        accion: instalar,
      },
      { separador: true },
      { texto: "Cerrar sesión", icono: "salir", accion: () => cerrarSesion() },
    ],
    {
      titulo: nombreUsuario(),
      bajada: [ROL[rol()] || rol(), equipo].filter(Boolean).join(" · "),
    }
  );
}

// ── Novedades y feedback por revisar ─────────────────────────────────────────

/** Al entrar: si hay novedades publicadas o, para administracion, feedback. */
export async function revisarApoyo() {
  const desde = localStorage.getItem(CLAVE_NOVEDADES) || "1970-01-01T00:00:00Z";
  const [novedades, feedback] = await Promise.allSettled([
    apiRequest(`/api/novedades/count?since=${encodeURIComponent(desde)}`),
    esAdmin() ? apiRequest("/api/feedback/count") : null,
  ]);
  sinRevisar.novedades = Number(novedades.value?.data?.count || 0);
  sinRevisar.feedback = Number(feedback.value?.data?.unread || 0);
  pintarMarco();
}

export function prepararMarco(alCerrarSesion) {
  cerrarSesion = alCerrarSesion;

  porId("btn-buscar").innerHTML = `${icono("buscar", 20)}<span>Buscar</span><kbd>/</kbd>`;
  porId("btn-asistente").innerHTML = `${icono("puma", 22)}<span>PumAI</span>`;
  porId("btn-avisos").innerHTML =
    `${icono("campana", 20)}<span>Avisos</span><b class="contador hidden" data-contador-avisos>0</b>`;

  porId("btn-buscar").addEventListener("click", () => abrirBuscador());
  porId("btn-avisos").addEventListener("click", abrirAvisos);
  porId("btn-asistente").addEventListener("click", abrirAsistente);
  porId("btn-empresa").addEventListener("click", elegirDeEmpresas);
  porId("btn-cuenta").addEventListener("click", (evento) => abrirCuenta(evento.currentTarget));
  porId("barra").addEventListener("click", (evento) => {
    const boton = evento.target.closest("[data-abrir]");
    if (boton?.dataset.abrir === "avisos") {
      abrirAvisos();
    } else if (boton) {
      abrirCuenta(boton);
    }
  });

  escuchar("vista", (nombre) => {
    vista = nombre;
    pintarSecciones();
  });
  escuchar("resumen", pintarSecciones);
}
