// Reportes: cuanto se consume de cada producto y cuanto conviene pedir. Un solo
// pedido al servidor trae todo; cada pestaña lo muestra a su manera.

import { mostrar, pintar } from "../../compartido/dom.js";
import { claveDeDia, fechaCorta } from "../../compartido/fechas.js";
import { icono } from "../../compartido/iconos.js";
import { consulta, contar, escapar } from "../../compartido/texto.js";
import { apiRequest, descargar } from "../../nucleo/api.js";
import { empresaActual } from "../../nucleo/empresa.js";
import { escuchar } from "../../nucleo/eventos.js";
import { intentarCon, mostrarMensaje } from "../../nucleo/mensajes.js";
import { crearAnalisis } from "./analisis.js";
import { PERIODOS } from "./comun.js";
import { crearNombres } from "./nombres.js";
import { crearProductos } from "./productos.js";
import { crearResumen } from "./resumen.js";

const PESTANAS = {
  resumen: { nombre: "Resumen", crear: crearResumen },
  productos: { nombre: "Productos", crear: crearProductos },
  analisis: { nombre: "Análisis", crear: crearAnalisis },
  nombres: { nombre: "Nombres", crear: crearNombres },
};

// Semana por defecto: los turnos rotan cada semana, y mirarlo por mes promedia
// justo la diferencia que interesa ver. Se mantiene al salir y volver.
const elegido = { periodo: "ultimos-3", desde: "", hasta: "", equipoId: "", agrupacion: "semana" };

export function montar({ raiz, ruta, senal }) {
  const buscar = (id) => raiz.querySelector(`#${id}`);
  const cuerpo = buscar("rep-cuerpo");
  const equipos = empresaActual()?.equipos || [];
  if (!equipos.some(({ id }) => String(id) === elegido.equipoId)) {
    elegido.equipoId = "";
  }

  let datos = null;
  let actual = "";
  let turno = 0;

  const porSemana = () => elegido.agrupacion === "semana";

  function filtros() {
    const [fechaDesde, fechaHasta] = PERIODOS[elegido.periodo].rango?.(claveDeDia()) || [
      elegido.desde,
      elegido.hasta,
    ];
    return { fechaDesde, fechaHasta, equipoId: elegido.equipoId };
  }

  const panelDe = (id) => cuerpo.querySelector(`[data-panel="${id}"]`);
  const contexto = { senal, porSemana, filtros, recargar: () => cargar() };
  const paneles = Object.fromEntries(
    Object.entries(PESTANAS).map(([id, { crear }]) => [id, crear({ ...contexto, caja: panelDe(id) })])
  );

  // ── Pintar ─────────────────────────────────────────────────────────────────

  function pintarPestanas() {
    const parecidos = datos?.posibles_duplicados.length;
    pintar(
      buscar("rep-pestanas"),
      Object.entries(PESTANAS)
        .map(
          ([id, { nombre }]) => `
            <a href="#/reportes${id === "resumen" ? "" : `/${id}`}"${id === actual ? ' aria-current="page"' : ""}>${nombre}${
              id === "nombres" && parecidos
                ? `<b class="contador" title="Por revisar">${parecidos}</b>`
                : ""
            }</a>`
        )
        .join("")
    );
  }

  function pintarFiltros() {
    pintar(
      buscar("rep-periodos"),
      Object.entries(PERIODOS)
        .map(
          ([id, { nombre }]) =>
            `<button type="button" class="chip" data-periodo="${id}" aria-pressed="${id === elegido.periodo}">${nombre}</button>`
        )
        .join("")
    );
    pintar(
      buscar("rep-agrupacion"),
      [
        ["semana", "Por semana"],
        ["mes", "Por mes"],
      ]
        .map(
          ([id, nombre]) =>
            `<button type="button" data-agrupacion="${id}" aria-pressed="${id === elegido.agrupacion}">${nombre}</button>`
        )
        .join("")
    );
    mostrar(buscar("rep-fechas"), elegido.periodo === "fechas");
  }

  function pintarRango() {
    const { fechaDesde, fechaHasta } = filtros();
    const dias = fechaDesde
      ? `Del ${fechaCorta(fechaDesde)} al ${fechaCorta(fechaHasta || claveDeDia())}`
      : "Desde el primer pedido";
    const cuantos = datos?.periodo.claves.length;
    buscar("rep-rango").textContent = cuantos
      ? `${dias} · ${porSemana() ? contar(cuantos, "semana") : contar(cuantos, "mes", "meses")}`
      : dias;
  }

  function pintarPanel() {
    if (datos) {
      paneles[actual].pintar(datos);
    }
  }

  function elegirPestana({ partes, filtros: extra }) {
    actual = partes[0] in PESTANAS ? partes[0] : "resumen";
    Object.keys(PESTANAS).forEach((id) => mostrar(panelDe(id), id === actual));
    if (extra.get("buscar")) {
      paneles.productos.buscar(extra.get("buscar"));
    }
    pintarPestanas();
    pintarPanel();
  }

  // ── Cargar ─────────────────────────────────────────────────────────────────

  async function cargar() {
    const miTurno = ++turno;
    pintarFiltros();
    pintarRango();
    cuerpo.setAttribute("aria-busy", "true");
    try {
      const { data } = await apiRequest(
        `/api/reportes/consumo${consulta({ ...filtros(), agrupacion: elegido.agrupacion })}`,
        { signal: senal }
      );
      if (miTurno !== turno) {
        return;
      }
      datos = data;
      mostrar(buscar("rep-estado"), false);
      pintarRango();
      pintarPestanas();
      pintarPanel();
    } catch (error) {
      if (miTurno === turno && !error.cancelado) {
        // Lo que habia en pantalla es de otro periodo: no se deja como si fuera de este.
        datos = null;
        Object.keys(PESTANAS).forEach((id) => mostrar(panelDe(id), false));
        mostrar(buscar("rep-estado"), true);
        buscar("rep-estado").innerHTML = `
          <div class="vacio">${icono("alerta", 28)}<h2>No se pudo calcular</h2><p>${escapar(error.message)}</p>
            <button type="button" class="boton" data-reintentar>Volver a intentar</button></div>`;
      }
    } finally {
      if (miTurno === turno) {
        cuerpo.removeAttribute("aria-busy");
        if (datos) {
          mostrar(panelDe(actual), true);
        }
      }
    }
  }

  // ── Oyentes ────────────────────────────────────────────────────────────────

  raiz.querySelector(".reportes").addEventListener("click", (evento) => {
    const boton = evento.target.closest("button");
    if (!boton) {
      return;
    }
    if (boton.dataset.periodo) {
      if (boton.dataset.periodo === "fechas" && elegido.periodo !== "fechas") {
        // Se parte del rango que se estaba viendo.
        const { fechaDesde, fechaHasta } = filtros();
        elegido.desde = fechaDesde;
        elegido.hasta = fechaHasta || claveDeDia();
        ponerFechas();
      }
      elegido.periodo = boton.dataset.periodo;
      cargar();
    } else if (boton.dataset.agrupacion) {
      elegido.agrupacion = boton.dataset.agrupacion;
      cargar();
    } else if ("reintentar" in boton.dataset) {
      cargar();
    } else if (boton.id === "rep-excel") {
      intentarCon(boton, async () => {
        await descargar(
          `/api/reportes/excel/consumo${consulta({ ...filtros(), agrupacion: elegido.agrupacion })}`,
          "consumo.xlsx"
        );
        mostrarMensaje("Excel descargado");
      });
    }
  });

  const fechas = buscar("rep-fechas");
  function ponerFechas() {
    fechas.elements.desde.value = elegido.desde;
    fechas.elements.hasta.value = elegido.hasta;
  }
  fechas.addEventListener("submit", (evento) => evento.preventDefault());
  fechas.addEventListener("change", () => {
    elegido.desde = fechas.elements.desde.value;
    elegido.hasta = fechas.elements.hasta.value;
    cargar();
  });
  buscar("rep-equipo").addEventListener("change", (evento) => {
    elegido.equipoId = evento.target.value;
    cargar();
  });
  escuchar("refrescar", () => cargar(), senal);

  // ── Partida ────────────────────────────────────────────────────────────────

  buscar("rep-excel").innerHTML = `${icono("descargar", 18)}Excel`;
  buscar("rep-equipo").innerHTML = `<option value="">Todos los equipos</option>${equipos
    .map(
      ({ id, nombre_equipo: nombre }) =>
        `<option value="${id}"${String(id) === elegido.equipoId ? " selected" : ""}>${escapar(nombre)}</option>`
    )
    .join("")}`;
  ponerFechas();
  elegirPestana(ruta);
  cargar();
  return { alCambiarRuta: elegirPestana };
}
