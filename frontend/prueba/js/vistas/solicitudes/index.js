// Solicitudes: la bandeja a un lado y la solicitud abierta al otro. En el
// celular se ve de a una cosa.
//
//   #/solicitudes               la bandeja (?bandeja=detenidas para elegir otra)
//   #/solicitudes/78            la solicitud 78 (?ver=mensajes abre esa parte)
//   #/solicitudes/nueva         pedir (?repetir=78 parte de un pedido anterior)

import { cerrarVentana, crearVentana } from "../../compartido/ventanas.js";
import { esAngosto } from "../../compartido/dispositivo.js";
import { esperarPausa, mostrar, pintar } from "../../compartido/dom.js";
import { fechaCorta } from "../../compartido/fechas.js";
import { icono } from "../../compartido/iconos.js";
import { abrirMenu } from "../../compartido/menu.js";
import { consulta, escapar, numero } from "../../compartido/texto.js";
import { apiRequest, descargar } from "../../nucleo/api.js";
import { abrirBuscador } from "../../nucleo/buscador.js";
import { empresaActual } from "../../nucleo/empresa.js";
import { esAdmin, esOficina, estado } from "../../nucleo/estado.js";
import { escuchar } from "../../nucleo/eventos.js";
import { intentar, mostrarError, mostrarMensaje } from "../../nucleo/mensajes.js";
import { irA } from "../../nucleo/navegacion.js";
import { pedirResumen, resumenActual } from "../../nucleo/pulso.js";
import { crearBandeja } from "./bandeja.js";
import { crearDetalle } from "./detalle.js";
import { abrirPedido } from "./nueva.js";

const BANDEJAS = [
  ["activas", "Activas", "marca"],
  ["pendientes", "Pendientes", "pendiente"],
  ["gestion", "En gestión", "gestion"],
  ["despacho", "En despacho", "despacho"],
  ["detenidas", "Detenidas", "mal"],
  ["cerradas", "Cerradas", "neutro"],
];
const FILTROS_VACIOS = { texto: "", equipoId: "", fechaDesde: "", fechaHasta: "" };
const CLAVE_FILTROS = "prueba_solicitudes_filtros";

/** Los de la ultima vez en esta pestaña, si son de la misma empresa. */
function filtrosGuardados() {
  try {
    const { empresa, filtros } = JSON.parse(sessionStorage.getItem(CLAVE_FILTROS)) || {};
    return empresa === estado.empresa ? filtros : null;
  } catch {
    return null;
  }
}

export function montar({ raiz, ruta, senal }) {
  const buscar = (id) => raiz.querySelector(`#${id}`);
  const pantalla = buscar("solicitudes");
  const campoTexto = buscar("sol-texto");
  let filtros = { bandeja: "activas", ...FILTROS_VACIOS, ...filtrosGuardados() };
  let conteos = resumenActual();
  let marca = conteos?.marca || null;
  let scrollDeLista = 0;
  let cambioPropio = false;
  let bandejaLista = false;

  const hayFiltros = () => Object.keys(FILTROS_VACIOS).some((clave) => filtros[clave]);

  // ── Lo que se ve ───────────────────────────────────────────────────────────

  const bandeja = crearBandeja({ caja: buscar("sol-filas"), senal });

  const detalle = crearDetalle({
    caja: buscar("sol-detalle"),
    senal,
    async alCambiar(solicitud) {
      bandeja.actualizar(solicitud);
      await revisarConteos();
    },
    async alEliminar(id) {
      bandeja.quitar(id);
      await irA("/solicitudes", { reemplazar: true });
      await revisarConteos();
    },
  });

  let pedidoAbierto = null;

  let bandejaALaVista = null;

  function pintarBarra() {
    if (senal.aborted) {
      return; // salio de esta pantalla mientras llegaba la respuesta
    }
    pintar(
      buscar("sol-bandejas"),
      BANDEJAS.map(([id, nombre, tono]) => {
        const cantidad = conteos?.bandejas?.[id];
        // Las cerradas crecen para siempre: su numero no le sirve a nadie.
        const conNumero = id !== "cerradas" && cantidad !== undefined;
        return `<button type="button" data-bandeja="${id}" aria-pressed="${filtros.bandeja === id}">
          <span><i class="punto" data-tono="${tono}"></i>${nombre}</span>
          <b>${conNumero ? numero(cantidad) : icono("archivo", 24)}</b></button>`;
      }).join("")
    );
    // En el celular las bandejas son una tira: la elegida tiene que verse.
    const elegida = buscar("sol-bandejas").querySelector('[aria-pressed="true"]');
    if (bandejaALaVista !== filtros.bandeja && elegida?.offsetWidth) {
      bandejaALaVista = filtros.bandeja;
      elegida.scrollIntoView({ block: "nearest", inline: "center" });
    }
  }

  function pintarFiltros() {
    const equipo = empresaActual()?.equipos?.find(({ id }) => String(id) === String(filtros.equipoId));
    const puestos = [
      filtros.equipoId && ["equipoId", equipo?.nombre_equipo || "Un equipo"],
      filtros.fechaDesde && ["fechaDesde", `Desde ${fechaCorta(filtros.fechaDesde)}`],
      filtros.fechaHasta && ["fechaHasta", `Hasta ${fechaCorta(filtros.fechaHasta)}`],
    ].filter(Boolean);
    const caja = buscar("sol-filtros-puestos");
    pintar(
      caja,
      puestos
        .map(
          ([clave, nombre]) =>
            `<button type="button" class="chip" data-quitar="${clave}" aria-label="Quitar filtro: ${escapar(nombre)}">${escapar(nombre)}${icono("cerrar", 14)}</button>`
        )
        .join("")
    );
    mostrar(caja, puestos.length > 0);
    buscar("sol-filtros").setAttribute("aria-pressed", String(puestos.length > 0));
    if (document.activeElement !== campoTexto) {
      campoTexto.value = filtros.texto;
    }
  }

  // ── Numeros de cada bandeja ────────────────────────────────────────────────

  async function traerConteos() {
    const pedidos = filtros;
    if (!hayFiltros()) {
      conteos = resumenActual() || conteos;
      return;
    }
    // Con un filtro puesto, los numeros cuentan solo lo que calza.
    const { data } = await apiRequest(
      `/api/solicitudes/resumen${consulta({ ...pedidos, bandeja: "" })}`,
      { signal: senal }
    );
    // Mientras se escribe en el buscador puede llegar tarde una respuesta vieja.
    if (pedidos === filtros) {
      conteos = data;
    }
  }

  /** Despues de un cambio hecho aca: numeros y lista al dia, sin parpadeo. */
  async function revisarConteos() {
    cambioPropio = true;
    try {
      await pedirResumen();
    } catch {
      // Los numeros se ponen al dia en el proximo latido.
    } finally {
      cambioPropio = false;
    }
  }

  escuchar(
    "resumen",
    async (resumen) => {
      const seMovio = marca !== null && resumen.marca !== marca;
      marca = resumen.marca;
      if (!hayFiltros()) {
        conteos = resumen;
      }
      pintarBarra();
      if (!seMovio) {
        return;
      }
      if (!cambioPropio) {
        detalle.refrescar();
      }
      await Promise.allSettled([bandeja.refrescar(), traerConteos()]);
      pintarBarra();
    },
    senal
  );

  // Volvio la señal o se envio lo que estaba en espera.
  escuchar(
    "refrescar",
    () => {
      revisarConteos();
      bandeja.refrescar();
      detalle.refrescar();
    },
    senal
  );

  // ── Filtros ────────────────────────────────────────────────────────────────

  async function filtrar(cambios) {
    filtros = { ...filtros, ...cambios };
    sessionStorage.setItem(
      CLAVE_FILTROS,
      JSON.stringify({ empresa: estado.empresa, filtros })
    );
    pintarBarra();
    pintarFiltros();
    bandejaLista = true;
    await Promise.allSettled([bandeja.mostrar(filtros, hayFiltros()), traerConteos()]);
    pintarBarra();
  }

  function abrirFiltros() {
    const equipos = empresaActual()?.equipos || [];
    const ventana = crearVentana({
      titulo: "Filtrar",
      clase: "ventana-angosta",
      cuerpo: `
        <form class="rejilla" id="sol-form-filtros">
          ${
            esOficina()
              ? `<label class="campo"><span>Equipo</span>
                  <select name="equipoId" data-foco><option value="">Todos</option>${equipos
                    .map(
                      ({ id, nombre_equipo: nombre }) =>
                        `<option value="${id}"${String(id) === String(filtros.equipoId) ? " selected" : ""}>${escapar(nombre)}</option>`
                    )
                    .join("")}</select></label>`
              : ""
          }
          <label class="campo mitad"><span>Pedidas desde</span><input type="date" name="fechaDesde" value="${filtros.fechaDesde}" /></label>
          <label class="campo mitad"><span>Hasta</span><input type="date" name="fechaHasta" value="${filtros.fechaHasta}" /></label>
        </form>`,
      pie: `
        <button type="button" class="boton suave" data-limpiar>Limpiar</button>
        <button type="submit" class="boton" form="sol-form-filtros">Aplicar</button>`,
    });
    ventana.querySelector("form").addEventListener("submit", (evento) => {
      evento.preventDefault();
      const datos = Object.fromEntries(new FormData(evento.currentTarget));
      cerrarVentana(ventana);
      filtrar(datos);
    });
    ventana.querySelector("[data-limpiar]").addEventListener("click", () => {
      cerrarVentana(ventana);
      filtrar({ equipoId: "", fechaDesde: "", fechaHasta: "" });
    });
  }

  // ── Que parte se muestra ───────────────────────────────────────────────────

  function mostrarPanel(panel) {
    const anterior = pantalla.dataset.panel;
    if (anterior === "bandeja" && panel !== "bandeja") {
      scrollDeLista = window.scrollY;
    }
    pantalla.dataset.panel = panel;
    // En el celular la solicitud y el pedido ocupan toda la pantalla.
    if (panel === "detalle" || panel === "nueva") {
      document.documentElement.dataset.pantalla = panel;
    } else {
      delete document.documentElement.dataset.pantalla;
    }
    if (panel !== "nueva") {
      pedidoAbierto?.cerrar();
      pedidoAbierto = null;
    }
    if (panel !== "detalle") {
      detalle.cerrar();
      bandeja.marcarAbierta(null);
    }
    pintarBarra();
    if (esAngosto() && anterior !== panel) {
      window.scrollTo(0, panel === "bandeja" ? scrollDeLista : 0);
    }
  }

  async function atender({ partes, filtros: pedidos }) {
    const [parte] = partes;

    if (parte === "nueva") {
      mostrarPanel("nueva");
      pedidoAbierto?.cerrar();
      pedidoAbierto = abrirPedido({
        caja: buscar("sol-pedir"),
        repetir: Number(pedidos.get("repetir")) || null,
        alEnviar: async (solicitud) => {
          bandejaLista = false;
          await irA(solicitud ? `/solicitudes/${solicitud.id}` : "/solicitudes", { reemplazar: true });
          await revisarConteos();
        },
      });
      return;
    }

    // Un enlace puede pedir una bandeja: se aplica y la direccion queda limpia.
    if (pedidos.has("bandeja") || pedidos.has("equipo")) {
      const nueva = pedidos.get("bandeja");
      const valida = BANDEJAS.some(([id]) => id === nueva) ? nueva : "activas";
      filtrar({ ...FILTROS_VACIOS, bandeja: valida, equipoId: pedidos.get("equipo") || "" });
      await irA(["/solicitudes", ...partes].join("/"), { reemplazar: true });
      return;
    }

    // En el celular la bandeja espera a que se vuelva a ella.
    const id = Number(parte) || null;
    if (!bandejaLista && !(id && esAngosto())) {
      filtrar({});
    }
    if (!id) {
      mostrarPanel("bandeja");
      detalle.invitar();
      return;
    }
    mostrarPanel("detalle");
    bandeja.marcarAbierta(id);
    await detalle.abrir(id, { fila: bandeja.fila(id), seccion: pedidos.get("ver") });
  }

  // ── Mas opciones ───────────────────────────────────────────────────────────

  async function bajarExcel() {
    mostrarMensaje("Preparando el Excel…", { fijo: true });
    if (await intentar(() => descargar(`/api/reportes/excel/solicitudes${consulta(filtros)}`, "solicitudes.xlsx"))) {
      mostrarMensaje("Excel descargado");
    }
  }

  const herramienta = (nombre) => async () => {
    try {
      const modulo = await import("./herramientas.js");
      await modulo[nombre]();
    } catch (error) {
      mostrarError(error);
    }
  };

  // ── Oyentes ────────────────────────────────────────────────────────────────

  buscar("sol-nueva").innerHTML = `${icono("mas", 20)}Nueva solicitud`;
  buscar("sol-mas").innerHTML = icono("puntos", 20);
  buscar("sol-filtros").innerHTML = icono("filtro", 20);
  buscar("sol-buscador").insertAdjacentHTML("afterbegin", icono("buscar", 18));

  buscar("sol-bandejas").addEventListener("click", (evento) => {
    const chip = evento.target.closest("[data-bandeja]");
    if (chip && chip.dataset.bandeja !== filtros.bandeja) {
      filtrar({ bandeja: chip.dataset.bandeja });
    }
  });

  campoTexto.addEventListener(
    "input",
    esperarPausa(() => filtrar({ texto: campoTexto.value.trim() }), 280)
  );
  campoTexto.addEventListener("keydown", (evento) => {
    if (evento.key === "ArrowDown") {
      evento.preventDefault();
      raiz.querySelector(".fila")?.focus();
    }
  });

  buscar("sol-filtros").addEventListener("click", abrirFiltros);
  buscar("sol-filtros-puestos").addEventListener("click", (evento) => {
    const boton = evento.target.closest("[data-quitar]");
    if (boton) {
      filtrar({ [boton.dataset.quitar]: "" });
    }
  });
  buscar("sol-filas").addEventListener("click", (evento) => {
    if (evento.target.closest("[data-quitar-filtros]")) {
      campoTexto.value = "";
      filtrar(FILTROS_VACIOS);
    } else if (evento.target.closest("[data-buscar-en-todo]")) {
      abrirBuscador(filtros.texto);
    }
  });
  buscar("sol-mas").addEventListener("click", (evento) =>
    abrirMenu(evento.currentTarget, [
      { texto: "Descargar Excel", detalle: "Lo que muestra la bandeja", icono: "descargar", accion: bajarExcel },
      ...(esAdmin()
        ? [
            { separador: true },
            {
              texto: "Revisar estados",
              detalle: "Corrige los que no calzan con sus productos",
              icono: "herramientas",
              accion: herramienta("revisarEstados"),
            },
            {
              texto: "Errores del servidor",
              detalle: "Los últimos que hubo",
              icono: "alerta",
              accion: herramienta("verErrores"),
            },
          ]
        : []),
    ])
  );

  senal.addEventListener("abort", () => pedidoAbierto?.cerrar());

  pintarBarra();
  pintarFiltros();
  atender(ruta).catch(mostrarError);
  return { alCambiarRuta: atender };
}
