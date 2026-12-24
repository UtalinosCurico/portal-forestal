// Inicio: que esta detenido, que acaba de llegar, que avisos faltan por leer y
// como va el periodo. Cada numero y cada fila llevan a su lugar en Solicitudes.

import { esAngosto } from "../compartido/dispositivo.js";
import { mostrar, pintar } from "../compartido/dom.js";
import { ESTADO_SOLICITUD } from "../compartido/estados.js";
import { claveDeDia, fechaLarga, fechaCorta } from "../compartido/fechas.js";
import { barrasHtml, cifrasHtml, columnasHtml, columnasPorTramo } from "../compartido/graficos.js";
import { icono } from "../compartido/iconos.js";
import { consulta, contar, escapar } from "../compartido/texto.js";
import { apiRequest, descargar } from "../nucleo/api.js";
import { abrirAvisos, atenderAviso, listaDeAvisosHtml } from "../nucleo/avisos.js";
import { empresaActual } from "../nucleo/empresa.js";
import { esOficina, estado } from "../nucleo/estado.js";
import { escuchar } from "../nucleo/eventos.js";
import { intentarCon, mostrarMensaje } from "../nucleo/mensajes.js";
import { resumenActual } from "../nucleo/pulso.js";
import { filaHtml } from "./solicitudes/fila.js";

const DIA = 86_400_000;

const RANGOS = {
  semana: { nombre: "7 días", desde: () => haceDias(6) },
  mes: { nombre: "30 días", desde: () => haceDias(29) },
  trimestre: { nombre: "3 meses", desde: () => haceDias(90) },
  ano: { nombre: "Este año", desde: () => `${claveDeDia().slice(0, 4)}-01-01` },
};
const CLAVE_PERIODO = "prueba_inicio_periodo";

// El servidor manda el nombre del estado; aca se busca su color.
const ESTADO_POR_NOMBRE = {
  Pendiente: ESTADO_SOLICITUD.PENDIENTE,
  "En gestión": ESTADO_SOLICITUD.EN_REVISION,
  Despachado: ESTADO_SOLICITUD.EN_DESPACHO,
  Entregado: ESTADO_SOLICITUD.ENTREGADO,
};

const haceDias = (dias) => claveDeDia(new Date(Date.now() - dias * DIA));

const enlace = (bandeja) => `#/solicitudes?bandeja=${bandeja}`;

/** Las listas del dia. La oficina ve lo trabado; faena, lo que tiene que recibir. */
function listasDelDia() {
  return esOficina()
    ? [
        {
          id: "detenidas",
          titulo: "Detenidas",
          vacio: ["visto", "Nada detenido", "Todas las abiertas se han movido estos días."],
        },
        {
          id: "pendientes",
          titulo: "Recién pedidas",
          vacio: ["visto", "Nada pendiente", "Todo lo pedido ya está en gestión."],
        },
      ]
    : [
        {
          id: "despacho",
          titulo: "Por confirmar",
          vacio: ["camion", "Nada en camino", "Cuando algo salga hacia ti, aparecerá aquí."],
        },
        {
          id: "activas",
          titulo: "En curso",
          vacio: ["solicitudes", "No hay pedidos en curso", "Pide algo y sigue aquí cómo va."],
        },
      ];
}

const vacioHtml = ([nombre, titulo, texto]) =>
  `<div class="vacio">${icono(nombre, 24)}<h3>${titulo}</h3><p>${texto}</p></div>`;

const cargando = (lineas) => `<div class="cargando">${"<i></i>".repeat(lineas)}</div>`;

export function montar({ raiz, senal }) {
  const buscar = (id) => raiz.querySelector(`#${id}`);
  const deOficina = esOficina();
  const listas = listasDelDia();
  // En el telefono la primera lista va entera y las demas se asoman.
  const cuantas = (id) => (esAngosto() && id !== listas[0].id ? 3 : 5);
  const pedir = async (direccion) => (await apiRequest(direccion, { signal: senal })).data;

  buscar("inicio-fecha").textContent = fechaLarga();
  buscar("inicio-lugar").textContent = deOficina
    ? empresaActual()?.nombre || ""
    : estado.user?.equipo_nombre || "";
  buscar("inicio-pedir").insertAdjacentHTML("afterbegin", icono("mas", 20));
  buscar("inicio-dia").innerHTML = [...listas, { id: "avisos", titulo: "Avisos sin leer" }]
    .map(
      ({ id, titulo }) => `
        <section class="panel" data-lista="${id}" aria-label="${titulo}">
          <header class="encabezado"><h2>${titulo}</h2>${
            id === "avisos"
              ? '<button type="button" class="boton fantasma chico" data-ver-avisos>Ver todos</button>'
              : `<a class="boton fantasma chico" href="${enlace(id)}">Ver todas</a>`
          }</header>
          <div>${cargando(3)}</div>
        </section>`
    )
    .join("");
  const cuerpoDe = (id) => raiz.querySelector(`[data-lista="${id}"] > div`);

  // ── Hoy ────────────────────────────────────────────────────────────────────

  function pintarCifras() {
    const { bandejas = {} } = resumenActual() || {};
    const cifra = (nombre, bandeja, tono) => ({
      nombre,
      tono,
      valor: bandejas[bandeja] ?? "–",
      enlace: enlace(bandeja),
    });
    pintar(
      buscar("inicio-cifras"),
      cifrasHtml(
        deOficina
          ? [
              cifra("Pendientes", "pendientes", "pendiente"),
              cifra("En gestión", "gestion", "gestion"),
              cifra("En despacho", "despacho", "despacho"),
              cifra("Detenidas", "detenidas", "mal"),
            ]
          : [
              cifra("Pendientes", "pendientes", "pendiente"),
              cifra("En gestión", "gestion", "gestion"),
              cifra("Por confirmar", "despacho", "despacho"),
            ]
      )
    );
  }

  /** Cada lista por su lado: si una falla, las otras se ven igual. */
  async function llenar(caja, traer) {
    try {
      pintar(caja, await traer());
    } catch (error) {
      if (!error.cancelado && caja.querySelector(".cargando")) {
        pintar(caja, vacioHtml(["alerta", "No se pudo cargar", escapar(error.message)]));
      }
    }
  }

  const traerListas = () =>
    listas.map(({ id, vacio }) =>
      llenar(cuerpoDe(id), async () => {
        const filas = await pedir(`/api/solicitudes${consulta({ bandeja: id, limit: 10 })}`);
        return filas.slice(0, cuantas(id)).map(filaHtml).join("") || vacioHtml(vacio);
      })
    );

  const traerAvisos = () =>
    llenar(cuerpoDe("avisos"), async () => {
      const avisos = await pedir("/api/notificaciones?soloNoLeidas=1&limit=30");
      return (
        listaDeAvisosHtml(avisos, cuantas("avisos")) ||
        vacioHtml(["campana", "Al día", "No tienes avisos sin leer."])
      );
    });

  // ── El periodo ─────────────────────────────────────────────────────────────

  const equipos = empresaActual()?.equipos || [];
  let rango = localStorage.getItem(CLAVE_PERIODO) in RANGOS ? localStorage.getItem(CLAVE_PERIODO) : "mes";
  let equipoId = "";

  const filtros = () => ({
    fechaDesde: RANGOS[rango].desde(),
    fechaHasta: claveDeDia(),
    equipoId,
  });

  function graficosHtml(datos) {
    const total = datos.solicitudes_por_equipo.reduce((suma, { total: uno }) => suma + uno, 0);
    if (!total) {
      return vacioHtml(["reportes", "Sin pedidos en este período", "Prueba con uno más largo."]);
    }
    return `
      <div>
        <h3>${contar(total, "solicitud", "solicitudes")} desde el ${fechaCorta(filtros().fechaDesde)}</h3>
        ${columnasHtml(columnasPorTramo(datos.solicitudes_ultimos_7_dias))}
      </div>
      <div>
        <h3>Por equipo</h3>
        ${barrasHtml(
          datos.solicitudes_por_equipo
            .map(({ equipo, total: valor }) => ({ nombre: equipo, valor }))
            .sort((a, b) => b.valor - a.valor)
        )}
      </div>
      <div>
        <h3>En qué van</h3>
        ${barrasHtml(
          datos.solicitudes_por_estado.map(({ estado: nombre, total: valor }) => ({
            nombre: ESTADO_POR_NOMBRE[nombre]?.nombre || nombre,
            tono: ESTADO_POR_NOMBRE[nombre]?.tono,
            valor,
          }))
        )}
      </div>`;
  }

  async function traerPeriodo() {
    const pedido = `${rango}|${equipoId}`;
    const caja = buscar("inicio-graficos");
    caja.setAttribute("aria-busy", "true");
    await llenar(caja, async () => {
      const datos = await pedir(`/api/dashboard${consulta(filtros())}`);
      if (pedido !== `${rango}|${equipoId}`) {
        throw Object.assign(new Error("Se eligió otro período"), { cancelado: true });
      }
      return graficosHtml(datos);
    });
    caja.removeAttribute("aria-busy");
  }

  function pintarRangos() {
    pintar(
      buscar("inicio-rangos"),
      Object.entries(RANGOS)
        .map(
          ([id, { nombre }]) =>
            `<button type="button" data-rango="${id}" aria-pressed="${id === rango}">${nombre}</button>`
        )
        .join("")
    );
  }

  if (deOficina) {
    mostrar(buscar("inicio-periodo"), true);
    buscar("inicio-graficos").innerHTML = cargando(4);
    buscar("inicio-excel").innerHTML = `${icono("descargar", 18)}Excel`;
    buscar("inicio-equipo").innerHTML = `<option value="">Todos los equipos</option>${equipos
      .map(({ id, nombre_equipo: nombre }) => `<option value="${id}">${escapar(nombre)}</option>`)
      .join("")}`;
    pintarRangos();
  }

  // ── Oyentes ────────────────────────────────────────────────────────────────

  raiz.querySelector(".inicio").addEventListener("click", (evento) => {
    const boton = evento.target.closest("button");
    if (!boton) {
      return;
    }
    if (boton.classList.contains("aviso")) {
      atenderAviso(boton);
    } else if ("verAvisos" in boton.dataset) {
      abrirAvisos();
    } else if (boton.dataset.rango) {
      rango = boton.dataset.rango;
      localStorage.setItem(CLAVE_PERIODO, rango);
      pintarRangos();
      traerPeriodo();
    } else if (boton.id === "inicio-excel") {
      intentarCon(boton, async () => {
        await descargar(`/api/reportes/excel/solicitudes${consulta(filtros())}`, "solicitudes.xlsx");
        mostrarMensaje("Excel descargado");
      });
    }
  });
  buscar("inicio-equipo").addEventListener("change", (evento) => {
    equipoId = evento.target.value;
    traerPeriodo();
  });

  let marca = resumenActual()?.marca;
  escuchar(
    "resumen",
    (resumen) => {
      pintarCifras();
      if (marca !== undefined && marca !== resumen.marca) {
        traerListas();
      }
      marca = resumen.marca;
    },
    senal
  );
  escuchar("novedad", traerAvisos, senal);
  escuchar(
    "refrescar",
    () => {
      traerListas();
      traerAvisos();
    },
    senal
  );

  pintarCifras();
  traerListas();
  traerAvisos();
  if (deOficina) {
    traerPeriodo();
  }
  return null;
}
