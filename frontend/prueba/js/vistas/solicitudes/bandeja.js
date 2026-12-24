// La lista de solicitudes de la bandeja elegida.

import { pintar } from "../../compartido/dom.js";
import { icono } from "../../compartido/iconos.js";
import { escapar } from "../../compartido/texto.js";
import { esOficina } from "../../nucleo/estado.js";
import { traerLista, traerPagina } from "./datos.js";
import { filaHtml } from "./fila.js";

const VACIO = {
  activas: ["No hay solicitudes abiertas", "Cuando alguien pida algo, aparecerá aquí."],
  pendientes: ["Nada pendiente", "Todo lo pedido ya está en gestión."],
  gestion: ["Nada en gestión", "Aquí quedan las que alguien ya tomó."],
  despacho: ["Nada en camino", "Aquí quedan las que ya salieron a faena."],
  detenidas: ["Nada detenido", "Todas las abiertas se han movido estos días."],
  cerradas: ["Todavía no hay cerradas", "Aquí quedan las entregadas, rechazadas y archivadas."],
};

function vacioHtml(filtros, hayFiltros) {
  if (hayFiltros) {
    return `
      <div class="vacio">
        ${icono("buscar", 26)}
        <h3>Nada calza con lo que buscas</h3>
        <p>Puede estar en otra bandeja.</p>
        <button type="button" class="boton suave" data-buscar-en-todo>Buscar en todas</button>
        <button type="button" class="boton fantasma" data-quitar-filtros>Quitar filtros</button>
      </div>`;
  }
  const [titulo, texto] = VACIO[filtros.bandeja] || VACIO.activas;
  return `
    <div class="vacio">
      ${icono("solicitudes", 26)}
      <h3>${titulo}</h3>
      <p>${texto}</p>
      ${esOficina() ? "" : '<a class="boton" href="#/solicitudes/nueva">Pedir algo</a>'}
    </div>`;
}

/** `caja` es el elemento que se desplaza. */
export function crearBandeja({ caja, senal }) {
  let filtros = {};
  let hayFiltros = false;
  let filas = [];
  let total = 0;
  let paginas = 1;
  let abierta = null;
  let pedido = null;

  function marcar() {
    for (const fila of caja.querySelectorAll(".fila")) {
      if (Number(fila.dataset.id) === abierta) {
        fila.setAttribute("aria-current", "true");
      } else {
        fila.removeAttribute("aria-current");
      }
    }
  }

  function pintarFilas() {
    const enfocada = document.activeElement?.closest?.(".fila")?.dataset.id;
    const quedan = total - filas.length;
    const cambio = pintar(
      caja,
      filas.length
        ? filas.map(filaHtml).join("") +
            (quedan > 0
              ? `<button type="button" class="boton fantasma sol-mas-filas" data-ver-mas>Ver más (quedan ${quedan})</button>`
              : "")
        : vacioHtml(filtros, hayFiltros)
    );
    marcar();
    if (cambio && enfocada) {
      caja.querySelector(`.fila[data-id="${enfocada}"]`)?.focus({ preventScroll: true });
    }
  }

  async function cargar({ silencioso = false } = {}) {
    pedido?.abort();
    const control = new AbortController();
    pedido = control;
    if (!silencioso) {
      caja.scrollTo(0, 0);
      pintar(caja, `<div class="cargando">${"<i></i>".repeat(6)}</div>`);
    }
    caja.setAttribute("aria-busy", "true");
    try {
      const { data, meta } = await traerLista(filtros, { senal: control.signal, paginas });
      if (control.signal.aborted || senal.aborted) {
        return;
      }
      filas = data || [];
      total = Number(meta?.total || filas.length);
      pintarFilas();
    } catch (error) {
      // Al refrescar solo, lo que ya se ve sigue sirviendo.
      if (!error.cancelado && !silencioso) {
        pintar(
          caja,
          `<div class="vacio">${icono("alerta", 26)}<h3>No se pudo cargar</h3><p>${escapar(error.message)}</p>
           <button type="button" class="boton suave" data-reintentar>Reintentar</button></div>`
        );
      }
    } finally {
      if (pedido === control) {
        caja.removeAttribute("aria-busy");
      }
    }
  }

  async function verMas(boton) {
    boton.disabled = true;
    boton.textContent = "Cargando…";
    try {
      const { data, meta } = await traerPagina(filtros, paginas + 1);
      paginas += 1;
      const conocidas = new Set(filas.map((fila) => fila.id));
      filas = [...filas, ...(data || []).filter((fila) => !conocidas.has(fila.id))];
      total = data?.length ? Number(meta?.total || 0) : filas.length;
    } finally {
      pintarFilas();
    }
  }

  caja.addEventListener(
    "click",
    (evento) => {
      const boton = evento.target.closest("[data-ver-mas]");
      if (boton) {
        verMas(boton).catch(() => {});
      } else if (evento.target.closest("[data-reintentar]")) {
        cargar();
      }
    },
    { signal: senal }
  );

  // Con las flechas se recorre la lista sin sacar la mano del teclado.
  caja.addEventListener(
    "keydown",
    (evento) => {
      const paso = { ArrowDown: 1, ArrowUp: -1 }[evento.key];
      const actual = evento.target.closest(".fila");
      if (!paso || !actual) {
        return;
      }
      evento.preventDefault();
      const enlaces = [...caja.querySelectorAll(".fila")];
      enlaces[enlaces.indexOf(actual) + paso]?.focus();
    },
    { signal: senal }
  );

  senal.addEventListener("abort", () => pedido?.abort());

  return {
    mostrar(nuevos, conFiltros) {
      filtros = nuevos;
      hayFiltros = conFiltros;
      paginas = 1;
      return cargar();
    },
    refrescar: () => cargar({ silencioso: true }),
    marcarAbierta(id) {
      abierta = id;
      marcar();
    },
    fila: (id) => filas.find((fila) => fila.id === id) || null,
    /** La solicitud abierta cambio: su fila se pone al dia sin esperar. */
    actualizar(solicitud) {
      const indice = filas.findIndex((fila) => fila.id === solicitud.id);
      if (indice >= 0) {
        filas[indice] = {
          ...filas[indice],
          ...solicitud,
          total_mensajes: solicitud.mensajes?.length ?? filas[indice].total_mensajes,
        };
        pintarFilas();
      }
    },
    quitar(id) {
      if (filas.some((fila) => fila.id === id)) {
        filas = filas.filter((fila) => fila.id !== id);
        total -= 1;
        pintarFilas();
      }
    },
  };
}
