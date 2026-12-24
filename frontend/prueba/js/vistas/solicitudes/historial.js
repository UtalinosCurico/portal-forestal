// Lo que ha pasado con una solicitud, de lo ultimo a lo primero.

import { mostrar, pintar } from "../../compartido/dom.js";
import { etiquetaTiempo } from "../../compartido/fechas.js";
import { esAccionDeProducto, humanizarPartes, nombreAccion } from "../../compartido/humanizar.js";
import { icono } from "../../compartido/iconos.js";
import { escapar } from "../../compartido/texto.js";
import { rol } from "../../nucleo/estado.js";
import { intentarCon, mostrarMensaje } from "../../nucleo/mensajes.js";
import * as datos from "./datos.js";
import { permisosSobre } from "./permisos.js";

function movimientoHtml(movimiento) {
  const esProducto = esAccionDeProducto(movimiento.accion);
  const partes = humanizarPartes(movimiento.detalle, { esProducto });
  const esNota = movimiento.accion === "COMENTARIO_PROCESO";
  return `
    <li${esNota ? ' class="es-nota"' : ""}>
      <strong>${escapar(nombreAccion(movimiento.accion))}</strong>
      ${partes.map((parte) => `<p>${escapar(parte)}</p>`).join("")}
      <small>${escapar(movimiento.actor_name || "Sistema")} · ${etiquetaTiempo(movimiento.created_at)}</small>
    </li>`;
}

export function crearHistorial({ caja, senal, alAnotar }) {
  caja.innerHTML = `
    <form class="anotar hidden">
      <label class="campo"><span>Nota de seguimiento</span>
        <textarea name="nota" rows="2" maxlength="1000" placeholder="Queda en el historial. No avisa a nadie."></textarea></label>
      <button type="submit" class="boton suave chico">Agregar nota</button>
    </form>
    <ol class="movimientos"></ol>
    <div class="movimientos-mas"></div>`;
  const formulario = caja.querySelector("form");
  const lista = caja.querySelector(".movimientos");
  const pie = caja.querySelector(".movimientos-mas");
  let solicitud = null;
  let visible = false;
  let filas = [];
  let total = 0;
  let pagina = 1;

  function pintarFilas() {
    pintar(lista, filas.map(movimientoHtml).join(""));
    const quedan = total - filas.length;
    pintar(
      pie,
      quedan > 0
        ? `<button type="button" class="boton fantasma ancho" data-mas-historial>Ver anteriores (${quedan})</button>`
        : ""
    );
  }

  /** La solicitud trae hasta 20. Si hay mas, las ultimas se piden al mirarlas. */
  async function ponerAlDia() {
    const { historial = [], historial_meta: meta } = solicitud;
    const nuevoTotal = Number(meta?.total ?? historial.length);
    if (nuevoTotal <= historial.length) {
      filas = [...historial].reverse();
      total = nuevoTotal;
      pagina = 1;
      pintarFilas();
      return;
    }
    if (!visible || (nuevoTotal === total && filas.length)) {
      return;
    }
    if (!filas.length) {
      pintar(lista, '<li class="cargando"><i></i><i></i><i></i></li>');
    }
    try {
      const respuesta = await datos.traerHistorial(solicitud.id, 1, senal);
      filas = respuesta.data || [];
      total = Number(respuesta.meta?.total || filas.length);
      pagina = 1;
      pintarFilas();
    } catch (error) {
      if (!error.cancelado) {
        pintar(lista, `<li class="vacio">${icono("alerta", 24)}<p>${escapar(error.message)}</p></li>`);
      }
    }
  }

  pie.addEventListener("click", (evento) => {
    const boton = evento.target.closest("[data-mas-historial]");
    if (boton) {
      intentarCon(boton, async () => {
        const { data } = await datos.traerHistorial(solicitud.id, pagina + 1, senal);
        pagina += 1;
        const conocidas = new Set(filas.map(({ id }) => id));
        filas = [...filas, ...(data || []).filter(({ id }) => !conocidas.has(id))];
        if (!data?.length) {
          total = filas.length;
        }
        pintarFilas();
      });
    }
  });

  formulario.addEventListener("submit", (evento) => {
    evento.preventDefault();
    const campo = formulario.elements.nota;
    const nota = campo.value.trim();
    if (!nota) {
      campo.focus();
      return;
    }
    intentarCon(formulario.querySelector("[type=submit]"), async () => {
      const guardada = await alAnotar(datos.anotarSeguimiento(solicitud.id, nota));
      campo.value = "";
      if (guardada) {
        mostrarMensaje("Nota agregada");
      }
    });
  });

  return {
    pintar(nueva) {
      solicitud = nueva;
      mostrar(formulario, permisosSobre(nueva, rol()).anotar);
      ponerAlDia();
    },
    mostrar(seVe) {
      const recien = seVe && !visible;
      visible = seVe;
      if (recien && solicitud) {
        ponerAlDia();
      }
    },
  };
}
