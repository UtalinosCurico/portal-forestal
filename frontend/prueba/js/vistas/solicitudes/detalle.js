// Una solicitud abierta: en que va, sus productos, sus mensajes y su historial.
//
// La estructura se arma una vez por solicitud y despues solo se cambia lo que
// cambio. Asi un refresco no borra un mensaje a medio escribir ni mueve lo que
// se estaba leyendo.

import { confirmar, cuidarCambios } from "../../compartido/dialogo.js";
import { alCambiarAncho, cabeColumnaLateral, esAngosto } from "../../compartido/dispositivo.js";
import { mostrar, pintar } from "../../compartido/dom.js";
import {
  CADENA_PRODUCTO,
  ESTADO_PRODUCTO,
  ESTADO_SOLICITUD,
  nombreEstado,
  nombreEstadoProducto,
  pildoraSolicitud,
} from "../../compartido/estados.js";
import { etiquetaTiempo, fechaCorta, fechaExacta } from "../../compartido/fechas.js";
import { icono } from "../../compartido/iconos.js";
import { abrirMenu } from "../../compartido/menu.js";
import { contar, escapar, numero } from "../../compartido/texto.js";
import { cerrarVentana, crearVentana } from "../../compartido/ventanas.js";
import { descargar } from "../../nucleo/api.js";
import { cambiarALaDelEquipo, empresaActual } from "../../nucleo/empresa.js";
import { rol } from "../../nucleo/estado.js";
import { escuchar } from "../../nucleo/eventos.js";
import { intentar, intentarCon, mostrarError, mostrarMensaje } from "../../nucleo/mensajes.js";
import { irA } from "../../nucleo/navegacion.js";
import { crearConversacion } from "./conversacion.js";
import * as datos from "./datos.js";
import { crearHistorial } from "./historial.js";
import { pasoSiguiente, permisosSobre, preguntaAntesDe } from "./permisos.js";
import { abrirProducto, cabezaDeProductosHtml, filaDeProductoHtml } from "./productos.js";

// ── Las ultimas que se abrieron, para mostrarlas al tiro ─────────────────────

const RECIENTES = new Map();
const CUANTAS_RECIENTES = 30;

function recordar(solicitud) {
  RECIENTES.delete(solicitud.id);
  RECIENTES.set(solicitud.id, solicitud);
  if (RECIENTES.size > CUANTAS_RECIENTES) {
    RECIENTES.delete(RECIENTES.keys().next().value);
  }
}

escuchar("sesion-cerrada", () => RECIENTES.clear());

// ── Piezas ───────────────────────────────────────────────────────────────────

const PASOS = [
  ["Pedida", "created_at", "solicitante_name", "solicitudes"],
  ["En gestión", "reviewed_at", "reviewed_by_name", "herramientas"],
  ["En despacho", "dispatched_at", "dispatched_by_name", "camion"],
  ["Entregada", "received_at", "received_by_name", "visto"],
];
const LLEGO_A = { PENDIENTE: 0, EN_REVISION: 1, APROBADO: 1, EN_DESPACHO: 2, ENTREGADO: 3 };

function pasoHtml(clase, nombre, dibujo, fecha, quien) {
  const cuando = fecha ? [quien, fechaExacta(fecha)].filter(Boolean).join(", ") : "";
  return `
    <li data-paso="${clase}"${clase === "actual" ? ' aria-current="step"' : ""}${cuando ? ` title="${escapar(cuando)}"` : ""}>
      <i>${icono(dibujo, 18)}</i><span>${nombre}</span>${fecha ? `<time>${fechaCorta(fecha)}</time>` : ""}
    </li>`;
}

function recorridoHtml(solicitud) {
  if (solicitud.estado === "RECHAZADO") {
    return (
      pasoHtml("hecho", "Pedida", "solicitudes", solicitud.created_at, solicitud.solicitante_name) +
      pasoHtml("mal", "Rechazada", "cerrar", solicitud.updated_at)
    );
  }
  const actual = LLEGO_A[solicitud.estado] ?? 0;
  return PASOS.map(([nombre, fecha, quien, dibujo], indice) =>
    pasoHtml(
      indice < actual || actual === 3 ? "hecho" : indice === actual ? "actual" : "falta",
      nombre,
      dibujo,
      indice <= actual ? solicitud[fecha] : null,
      solicitud[quien]
    )
  ).join("");
}

function tituloHtml(solicitud) {
  const quien = [solicitud.nombre_equipo || solicitud.equipo, solicitud.solicitante_name]
    .filter(Boolean)
    .map(escapar);
  return `
    <h2>Solicitud #${solicitud.id}
      ${solicitud.archivado ? '<span class="estado">Archivada</span>' : ""}
      ${solicitud.estado ? pildoraSolicitud(solicitud.estado) : ""}</h2>
    <p>${[...quien, solicitud.created_at && etiquetaTiempo(solicitud.created_at)].filter(Boolean).join(" · ")}</p>`;
}

function comentarioHtml(solicitud, permisos) {
  if (!solicitud.comentario) {
    return "";
  }
  return `
    ${icono("mensaje", 18)}
    <p>${escapar(solicitud.comentario)}</p>
    ${permisos.editarComentario ? `<button type="button" class="boton-icono" data-comentario aria-label="Editar el comentario">${icono("lapiz", 16)}</button>` : ""}`;
}

function estructuraHtml() {
  return `
    <header class="det-cabeza">
      <a class="boton-icono det-volver" href="#/solicitudes" aria-label="Volver a la lista">${icono("atras", 24)}</a>
      <div class="det-titulo"></div>
      <div class="det-accion"></div>
      <button type="button" class="boton-icono" data-mas aria-haspopup="menu" aria-expanded="false" aria-label="Más acciones">${icono("puntos", 20)}</button>
    </header>
    <div class="det-cuerpo">
      <div class="det-pestanas segmentado" role="group" aria-label="Partes de la solicitud"></div>
      <div class="det-principal">
        <ol class="recorrido"></ol>
        <div class="det-comentario hidden"></div>
        <div class="prod-cabeza"></div>
        <ul class="productos"></ul>
        <div class="eleccion hidden" role="region" aria-label="Productos elegidos"></div>
      </div>
      <section class="det-mensajes" aria-label="Mensajes"></section>
      <section class="det-historial" aria-label="Historial"></section>
    </div>`;
}

export function crearDetalle({ caja, senal, alCambiar, alEliminar }) {
  let abierta = null; // { id, control, partes, conversacion, historial }
  let actual = null;
  let seccion = "productos";
  let vieneDeLista = false;
  const elegidos = new Set();

  const permisos = () => permisosSobre(actual, rol());

  // ── Pintar ─────────────────────────────────────────────────────────────────

  function pintarPestanas() {
    if (!abierta) {
      return;
    }
    // Con espacio para la columna del lado, los productos se ven siempre.
    const visible = cabeColumnaLateral() && seccion === "productos" ? "mensajes" : seccion;
    const partes = [
      ["productos", "Productos", actual?.items?.length],
      ["mensajes", "Mensajes", actual?.mensajes?.length],
      ["historial", "Historial", 0],
    ];
    pintar(
      abierta.partes.pestanas,
      partes
        .map(
          ([id, nombre, cantidad]) =>
            `<button type="button" data-seccion="${id}" aria-pressed="${visible === id}">${nombre}${cantidad ? ` <b>${numero(cantidad)}</b>` : ""}</button>`
        )
        .join("")
    );
    caja.dataset.seccion = seccion;
    abierta.historial.mostrar(visible === "historial");
  }

  function pintarEleccion() {
    const { eleccion, productos, cabeza } = abierta.partes;
    mostrar(eleccion, elegidos.size > 0);
    productos.classList.toggle("eligiendo", elegidos.size > 0);
    for (const casilla of productos.querySelectorAll("[data-elegir]")) {
      casilla.checked = elegidos.has(Number(casilla.value));
    }
    const todas = cabeza.querySelector("[data-elegir-todo]");
    if (todas) {
      todas.checked = elegidos.size > 0 && elegidos.size === actual.items.length;
      todas.indeterminate = elegidos.size > 0 && !todas.checked;
    }
    pintar(
      eleccion,
      elegidos.size
        ? `<strong>${contar(elegidos.size, "elegido")}</strong>
           <span>Marcar:</span>
           ${CADENA_PRODUCTO.slice(1)
             .map(
               (estado) =>
                 `<button type="button" class="boton suave chico" data-marcar="${estado}"><i class="punto" data-tono="${ESTADO_PRODUCTO[estado].tono}"></i>${nombreEstadoProducto(estado)}</button>`
             )
             .join("")}
           <button type="button" class="boton suave chico" data-marcar-otro aria-haspopup="menu">Otro${icono("abajo", 15)}</button>
           <button type="button" class="boton-icono" data-soltar aria-label="Quitar la elección">${icono("cerrar", 18)}</button>`
        : ""
    );
  }

  function pintarTodo() {
    const { partes, conversacion, historial } = abierta;
    const puede = permisos();
    const paso = actual.archivado ? null : pasoSiguiente(actual, rol());

    pintar(partes.titulo, tituloHtml(actual));
    pintar(
      partes.accion,
      paso ? `<button type="button" class="boton" data-avanzar="${paso.estado}">${paso.texto}</button>` : ""
    );
    pintar(partes.recorrido, recorridoHtml(actual));
    pintar(partes.comentario, comentarioHtml(actual, puede));
    mostrar(partes.comentario, Boolean(actual.comentario));
    pintar(partes.cabeza, cabezaDeProductosHtml(actual, puede));

    for (const id of elegidos) {
      if (!actual.items.some((producto) => producto.id === id)) {
        elegidos.delete(id);
      }
    }
    pintar(
      partes.productos,
      actual.items.map((producto) => filaDeProductoHtml(producto, puede)).join("")
    );
    pintarEleccion();
    conversacion.pintar(actual);
    historial.pintar(actual);
    pintarPestanas();
    caja.classList.toggle("con-accion", Boolean(paso));
  }

  function pintarAvance(fila) {
    // Lo que ya se sabe por la lista se muestra de inmediato.
    pintar(abierta.partes.titulo, tituloHtml({ id: abierta.id, ...fila }));
    if (fila) {
      pintar(abierta.partes.recorrido, recorridoHtml(fila));
    }
    pintar(
      abierta.partes.productos,
      `<li class="cargando">${"<i></i>".repeat(Math.min(6, fila?.total_items || 4))}</li>`
    );
    pintarPestanas();
  }

  function pintarFallo(error) {
    const noExiste = error.status === 404 || error.status === 403;
    pintar(
      abierta.partes.productos,
      `<li class="vacio">${icono("alerta", 26)}
        <h3>${noExiste ? "Esta solicitud ya no está" : "No se pudo cargar"}</h3>
        <p>${noExiste ? "La eliminaron o es de otro equipo." : escapar(error.message)}</p>
        ${noExiste ? '<a class="boton suave" href="#/solicitudes">Volver a la lista</a>' : '<button type="button" class="boton suave" data-reintentar>Reintentar</button>'}
      </li>`
    );
  }

  // ── Datos ──────────────────────────────────────────────────────────────────

  /** Llego una version de la solicitud: del servidor o de un cambio propio. */
  function recibir(solicitud) {
    if (!abierta || solicitud?.id !== abierta.id) {
      return;
    }
    actual = solicitud;
    recordar(solicitud);
    pintarTodo();
  }

  async function traer({ silencioso = false } = {}) {
    const { id, control } = abierta;
    try {
      const solicitud = await datos.traerSolicitud(id, control.signal);
      if (control.signal.aborted) {
        return;
      }
      recordar(solicitud);
      const otraEmpresa = cambiarALaDelEquipo(solicitud.equipo_id);
      if (otraEmpresa) {
        // La pantalla se arma de nuevo, ya en la empresa que corresponde.
        mostrarMensaje(`Es de ${otraEmpresa.nombre}: te cambiamos para verla`);
        return;
      }
      recibir(solicitud);
    } catch (error) {
      if (error.cancelado || control.signal.aborted) {
        return;
      }
      if (error.status === 404) {
        RECIENTES.delete(id);
      }
      if (!silencioso || error.status === 404) {
        pintarFallo(error);
      }
    }
  }

  /** Guarda un cambio y deja todo al dia. Devuelve false si quedo en la cola. */
  async function guardar(cambio) {
    const solicitud = await cambio;
    if (!solicitud) {
      return false;
    }
    recibir(solicitud);
    await alCambiar(solicitud);
    return true;
  }

  // ── La solicitud completa ──────────────────────────────────────────────────

  async function cambiarEstado(destino) {
    const pregunta = preguntaAntesDe(actual, destino, rol());
    if (pregunta && !(await confirmar(pregunta))) {
      return;
    }
    const { id } = actual;
    const guardado = await guardar(
      datos.cambiarSolicitud(id, { estado: destino }, `Solicitud #${id}: ${nombreEstado(destino)}`)
    );
    if (guardado) {
      mostrarMensaje(`Solicitud #${id}: ${nombreEstado(destino).toLowerCase()}`);
    }
  }

  function elegirEstado(boton) {
    abrirMenu(
      boton,
      Object.entries(ESTADO_SOLICITUD).map(([estado, { nombre, tono }]) => ({
        texto: nombre,
        tono,
        marcado: actual.estado === estado,
        accion: () => estado !== actual.estado && intentar(() => cambiarEstado(estado)),
      })),
      { titulo: "Estado de la solicitud", bajada: `#${actual.id}` }
    );
  }

  function elegirEquipo(boton) {
    const equipos = empresaActual()?.equipos || [];
    const { id } = actual;
    abrirMenu(
      boton,
      equipos.map((equipo) => ({
        texto: equipo.nombre_equipo,
        marcado: equipo.id === actual.equipo_id,
        accion: () =>
          equipo.id !== actual.equipo_id &&
          intentar(async () => {
            if (await guardar(datos.cambiarSolicitud(id, { equipo_id: equipo.id }))) {
              mostrarMensaje(`Ahora es de ${equipo.nombre_equipo}`);
            }
          }),
      })),
      { titulo: "Equipo que la pidió", bajada: `#${id}` }
    );
  }

  function editarComentario() {
    const { id, comentario } = actual;
    const visto = comentario || "";
    const ventana = crearVentana({
      titulo: "Comentario",
      bajada: `Solicitud #${id}`,
      clase: "ventana-angosta",
      cuerpo: `<label class="campo"><span class="sr-only">Comentario</span><textarea rows="5" data-foco maxlength="2000">${escapar(visto)}</textarea></label>`,
      pie: `
        <button type="button" class="boton suave" data-cerrar>Cancelar</button>
        <button type="button" class="boton" data-guardar>Guardar</button>`,
      antesDeCerrar: cuidarCambios(() => campo.value.trim() !== visto.trim()),
    });
    const campo = ventana.querySelector("textarea");
    ventana.querySelector("[data-guardar]").addEventListener("click", (evento) =>
      intentarCon(evento.currentTarget, async () => {
        const nuevo = campo.value.trim();
        if (nuevo !== visto.trim()) {
          await guardar(
            datos.cambiarSolicitud(
              id,
              { comentario: nuevo, comentario_visto: visto },
              `Comentario de la solicitud #${id}`
            )
          );
        }
        cerrarVentana(ventana);
      })
    );
  }

  async function archivar(archivada) {
    const { id } = actual;
    await datos.archivar(id, archivada);
    actual = { ...actual, archivado: archivada };
    pintarTodo();
    mostrarMensaje(archivada ? `Solicitud #${id} archivada` : `Solicitud #${id} de vuelta en la bandeja`, {
      boton: archivada ? { texto: "Deshacer", accion: () => intentar(() => archivar(false)) } : null,
    });
    await alCambiar(actual);
  }

  async function eliminar() {
    const { id, items } = actual;
    const seguro = await confirmar({
      titulo: `¿Eliminar la solicitud #${id}?`,
      mensaje: `Se borra con ${contar(items.length, "producto")}, sus mensajes y su historial. No se puede deshacer. Si solo quieres sacarla de la vista, archívala.`,
      aceptar: "Eliminar",
      peligro: true,
    });
    if (seguro) {
      await datos.eliminar(id);
      RECIENTES.delete(id);
      mostrarMensaje(`Solicitud #${id} eliminada`);
      await alEliminar(id);
    }
  }

  async function bajarPdf() {
    const { id } = actual;
    mostrarMensaje("Preparando el PDF…", { fijo: true });
    await descargar(`/api/solicitudes/${id}/export-pdf`, `solicitud-${id}.pdf`);
    mostrarMensaje("PDF descargado");
  }

  function abrirMas(boton) {
    if (!actual) {
      return;
    }
    const puede = permisos();
    const { id } = actual;
    abrirMenu(
      boton,
      [
        puede.gestionar && { texto: "Cambiar estado", icono: "repetir", accion: () => elegirEstado(boton) },
        puede.gestionar && { texto: "Cambiar equipo", icono: "equipo", accion: () => elegirEquipo(boton) },
        puede.editarComentario && {
          texto: actual.comentario ? "Editar comentario" : "Agregar comentario",
          icono: "lapiz",
          accion: editarComentario,
        },
        { texto: "Repetir este pedido", icono: "actualizar", accion: () => irA(`/solicitudes/nueva?repetir=${id}`) },
        { texto: "Descargar PDF", icono: "descargar", accion: () => intentar(bajarPdf) },
        puede.gestionar && { separador: true },
        puede.gestionar && {
          texto: actual.archivado ? "Sacar del archivo" : "Archivar",
          icono: "archivo",
          accion: () => intentar(() => archivar(!actual.archivado)),
        },
        puede.gestionar && { texto: "Eliminar", icono: "basura", peligro: true, accion: () => intentar(eliminar) },
      ],
      { titulo: `Solicitud #${id}` }
    );
  }

  // ── Los productos ──────────────────────────────────────────────────────────

  /** Un solo producto: se ve de inmediato y, si el servidor no quiso, vuelve. */
  async function marcarProducto(productoId, estado, { deshacer = true } = {}) {
    const producto = actual.items.find(({ id }) => id === productoId);
    if (!producto || producto.estado_item === estado) {
      return;
    }
    const previa = actual;
    const anterior = producto.estado_item;
    const { id } = actual;
    actual = {
      ...actual,
      items: actual.items.map((item) => (item.id === productoId ? { ...item, estado_item: estado } : item)),
    };
    pintarTodo();
    try {
      const guardado = await guardar(
        datos.cambiarProducto(
          id,
          productoId,
          { estado_item: estado },
          `${producto.nombre_item}: ${nombreEstadoProducto(estado)}`
        )
      );
      if (guardado) {
        mostrarMensaje(`${producto.nombre_item}: ${nombreEstadoProducto(estado).toLowerCase()}`, {
          boton: deshacer
            ? { texto: "Deshacer", accion: () => marcarProducto(productoId, anterior, { deshacer: false }) }
            : null,
        });
      }
    } catch (error) {
      if (abierta?.id === id) {
        actual = previa;
        pintarTodo();
      }
      mostrarError(error);
    }
  }

  async function marcarElegidos(estado) {
    const { id } = actual;
    const ids = [...elegidos];
    const { anteriores, productos } = await datos.cambiarEstadoDeProductos(ids, estado);
    elegidos.clear();
    await traer({ silencioso: true });
    await alCambiar(actual);
    if (!productos) {
      mostrarMensaje("Ya estaban así");
      return;
    }
    mostrarMensaje(`${contar(productos, "producto")}: ${nombreEstadoProducto(estado).toLowerCase()}`, {
      boton: {
        texto: "Deshacer",
        accion: () =>
          intentar(async () => {
            await datos.deshacerLote(anteriores);
            if (abierta?.id === id) {
              await traer({ silencioso: true });
              await alCambiar(actual);
            }
          }),
      },
    });
  }

  function elegirEstadoDeProducto(boton, productoId) {
    const producto = actual.items.find(({ id }) => id === productoId);
    abrirMenu(
      boton,
      Object.entries(ESTADO_PRODUCTO).map(([estado, { nombre, tono }]) => ({
        texto: nombre,
        tono,
        marcado: producto.estado_item === estado,
        accion: () => marcarProducto(productoId, estado),
      })),
      { titulo: producto.nombre_item, bajada: esAngosto() ? "¿En qué va?" : "" }
    );
  }

  const editarProducto = (producto) =>
    abrirProducto({ solicitud: actual, producto, permisos: permisos(), alGuardar: guardar });

  // ── Oyentes ────────────────────────────────────────────────────────────────

  const ACCIONES = {
    // Con "button": el panel tambien lleva data-seccion, para el estilo.
    "button[data-seccion]": (boton) => cambiarSeccion(boton.dataset.seccion),
    "[data-avanzar]": (boton) => intentarCon(boton, () => cambiarEstado(boton.dataset.avanzar)),
    "[data-mas]": abrirMas,
    "[data-comentario]": editarComentario,
    "[data-reintentar]": () => abierta && (pintarAvance(null), traer()),
    "[data-agregar]": () => editarProducto(null),
    "[data-producto-abrir]": (boton) =>
      editarProducto(actual.items.find(({ id }) => id === Number(boton.dataset.productoAbrir))),
    "[data-producto-estado]": (boton) =>
      elegirEstadoDeProducto(boton, Number(boton.dataset.productoEstado)),
    "[data-producto-avanzar]": (boton) =>
      marcarProducto(Number(boton.dataset.productoAvanzar), boton.dataset.estado),
    "[data-marcar]": (boton) => intentarCon(boton, () => marcarElegidos(boton.dataset.marcar)),
    "[data-marcar-otro]": (boton) =>
      abrirMenu(
        boton,
        ["POR_GESTIONAR", "RESUELTO_FAENA", "NO_APLICA"].map((estado) => ({
          texto: nombreEstadoProducto(estado),
          tono: ESTADO_PRODUCTO[estado].tono,
          accion: () => intentar(() => marcarElegidos(estado)),
        }))
      ),
    "[data-soltar]": () => {
      elegidos.clear();
      pintarEleccion();
    },
  };

  caja.addEventListener(
    "click",
    (evento) => {
      const volver = evento.target.closest(".det-volver");
      if (volver) {
        // Si se vino de la lista, volver es retroceder: deja el historial del
        // celular como estaba.
        evento.preventDefault();
        evento.stopPropagation();
        if (vieneDeLista) {
          history.back();
        } else {
          irA("/solicitudes", { reemplazar: true });
        }
        return;
      }
      for (const [selector, accion] of Object.entries(ACCIONES)) {
        const boton = evento.target.closest(selector);
        if (boton) {
          accion(boton);
          return;
        }
      }
    },
    { signal: senal }
  );

  caja.addEventListener(
    "change",
    (evento) => {
      const { target } = evento;
      if (target.matches("[data-elegir]")) {
        const id = Number(target.value);
        elegidos[target.checked ? "add" : "delete"](id);
        pintarEleccion();
      } else if (target.matches("[data-elegir-todo]")) {
        elegidos.clear();
        if (target.checked) {
          actual.items.forEach(({ id }) => elegidos.add(id));
        }
        pintarEleccion();
      }
    },
    { signal: senal }
  );

  alCambiarAncho(() => abierta && pintarPestanas(), senal);

  function cambiarSeccion(nueva) {
    seccion = nueva;
    pintarPestanas();
    if (nueva === "mensajes") {
      abierta.conversacion.irAlFinal();
    } else if (esAngosto()) {
      window.scrollTo(0, 0);
    }
  }

  function soltar() {
    abierta?.control.abort();
    abierta = null;
    actual = null;
    elegidos.clear();
  }

  senal.addEventListener("abort", soltar);

  return {
    async abrir(id, { fila = null, seccion: pedida = null } = {}) {
      if (abierta?.id === id) {
        if (pedida) {
          cambiarSeccion(pedida);
        }
        return;
      }
      // En el computador se conserva la parte que se estaba mirando: quien
      // revisa mensajes va de una solicitud a otra leyendo mensajes.
      const primera = !abierta;
      soltar();
      if (primera) {
        vieneDeLista = Boolean(fila);
      }
      seccion = pedida || (esAngosto() || primera ? "productos" : seccion);
      caja.className = "sol-detalle";
      caja.innerHTML = estructuraHtml();
      caja.dataset.seccion = seccion;
      const control = new AbortController();
      const parte = (clase) => caja.querySelector(`.${clase}`);
      abierta = {
        id,
        control,
        partes: {
          titulo: parte("det-titulo"),
          accion: parte("det-accion"),
          pestanas: parte("det-pestanas"),
          recorrido: parte("recorrido"),
          comentario: parte("det-comentario"),
          cabeza: parte("prod-cabeza"),
          productos: parte("productos"),
          eleccion: parte("eleccion"),
        },
        conversacion: crearConversacion({
          caja: parte("det-mensajes"),
          senal: control.signal,
          alEnviar: async () => {
            await traer({ silencioso: true });
            await alCambiar(actual);
          },
        }),
        historial: crearHistorial({
          caja: parte("det-historial"),
          senal: control.signal,
          alAnotar: guardar,
        }),
      };
      document.title = `Solicitud #${id} · Portal de Solicitudes`;

      const conocida = RECIENTES.get(id);
      if (conocida) {
        recibir(conocida);
        await traer({ silencioso: true });
      } else {
        pintarAvance(fila);
        await traer();
      }
      if (seccion === "mensajes") {
        abierta?.conversacion.irAlFinal();
      }
    },

    refrescar: () => abierta && traer({ silencioso: true }),

    cerrar() {
      if (abierta) {
        soltar();
        document.title = "Solicitudes · Portal de Solicitudes";
      }
    },

    /** Nada abierto: el espacio del lado se usa para decir que hacer. */
    invitar() {
      caja.className = "sol-detalle";
      delete caja.dataset.seccion;
      caja.innerHTML = `
        <div class="vacio">
          ${icono("solicitudes", 28)}
          <h2>Elige una solicitud</h2>
          <p>Aquí verás sus productos, mensajes e historial.</p>
        </div>`;
    },
  };
}
