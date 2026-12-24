// Lo que la pantalla de Solicitudes le pide al servidor, y lo que hace cuando no
// hay señal o cuando otra persona escribio al mismo tiempo.

import { confirmar } from "../../compartido/dialogo.js";
import { idUnico } from "../../compartido/dom.js";
import { consulta } from "../../compartido/texto.js";
import { apiRequest, conEmpresa } from "../../nucleo/api.js";
import { guardarEnCola } from "../../nucleo/cola.js";
import { mostrarMensaje } from "../../nucleo/mensajes.js";

// Las fotos del chat pesan: se piden aparte, cuando se ven.
const SIN_FOTOS = "?fotos=aparte";

export const POR_PAGINA = 40;

export function traerLista(filtros, { senal, paginas = 1 } = {}) {
  const limit = Math.min(100, POR_PAGINA * paginas);
  return apiRequest(`/api/solicitudes${consulta({ ...filtros, limit })}`, { signal: senal });
}

export function traerPagina(filtros, page) {
  return apiRequest(`/api/solicitudes${consulta({ ...filtros, limit: POR_PAGINA, page })}`);
}

export async function traerSolicitud(id, senal) {
  const { data } = await apiRequest(`/api/solicitudes/${id}${SIN_FOTOS}`, { signal: senal });
  return data;
}

/**
 * Envia un cambio. Sin señal lo deja en la cola y devuelve null. `repetible`
 * dice que mandarlo dos veces da lo mismo: solo entonces se encola tambien
 * cuando la conexion se corto a mitad de camino y no se sabe si llego.
 */
async function enviar({ url, method, body, description, repetible = false }) {
  if (navigator.onLine) {
    try {
      return await apiRequest(url, { method, body });
    } catch (error) {
      if (!error.sinRed || !repetible) {
        throw error;
      }
    }
  }
  // Con la empresa puesta: si la cambian antes de que vuelva la señal, el pedido
  // igual llega a la que corresponde.
  await guardarEnCola({ url: conEmpresa(url), method, body, description });
  mostrarMensaje("Sin señal. Quedó guardado y se enviará solo.");
  return null;
}

/**
 * Si otra persona cambio el mismo texto mientras se editaba, el servidor no lo
 * pisa: lo devuelve. Aca se muestra y se pregunta. Lo escrito no se pierde.
 */
async function cuidandoTextos(guardar, cambios) {
  try {
    return await guardar(cambios);
  } catch (error) {
    const actual = error.details?.texto_actual;
    if (error.status !== 409 || typeof actual !== "string") {
      throw error;
    }
    const reemplazar = await confirmar({
      titulo: "Otra persona cambió este texto",
      mensaje: `Ahora dice: “${actual || "(vacío)"}”. ¿Lo reemplazas por el tuyo?`,
      aceptar: "Reemplazar",
      cancelar: "Dejarme revisar",
    });
    if (!reemplazar) {
      throw Object.assign(new Error("Sin guardar"), { cancelado: true });
    }
    const campo = error.details.campo || "comentario";
    return guardar({ ...cambios, [`${campo}_visto`]: actual });
  }
}

const datosDe = (respuesta) => respuesta && respuesta.data;

export const cambiarSolicitud = (id, cambios, description) =>
  cuidandoTextos(
    (body) =>
      enviar({
        url: `/api/solicitudes/${id}${SIN_FOTOS}`,
        method: "PUT",
        body,
        description,
        repetible: true,
      }),
    cambios
  ).then(datosDe);

export async function crearSolicitud(pedido) {
  const cantidad = pedido.items.length;
  return enviar({
    url: "/api/solicitudes",
    method: "POST",
    body: pedido,
    description: `Pedido con ${cantidad} ${cantidad === 1 ? "producto" : "productos"}`,
    // Lleva client_request_id: el servidor reconoce un reenvio.
    repetible: true,
  });
}

export const nuevoIdDePedido = () => idUnico("solicitud");

/** Va una vez por formulario: apretar dos veces no agrega dos productos. */
export const nuevoIdDeProducto = () => idUnico("solicitud-item");

/** Las escrituras sobre un producto devuelven { item, solicitud }. */
const solicitudDe = (respuesta) => respuesta?.data?.solicitud || null;

export const cambiarProducto = (id, productoId, cambios, description) =>
  cuidandoTextos(
    (body) =>
      enviar({
        url: `/api/solicitudes/${id}/items/${productoId}${SIN_FOTOS}`,
        method: "PUT",
        body,
        description,
        repetible: true,
      }),
    cambios
  ).then(solicitudDe);

export const agregarProducto = (id, producto) =>
  apiRequest(`/api/solicitudes/${id}/items${SIN_FOTOS}`, { method: "POST", body: producto }).then(
    solicitudDe
  );

export const quitarProducto = (id, productoId) =>
  apiRequest(`/api/solicitudes/${id}/items/${productoId}${SIN_FOTOS}`, { method: "DELETE" }).then(
    solicitudDe
  );

export const cambiarEstadoDeProductos = (ids, estado) =>
  apiRequest("/api/solicitudes/items/estado", {
    method: "PATCH",
    body: { item_ids: ids, estado_item: estado },
  }).then(datosDe);

/** Devuelve cada producto al estado que tenia antes de un cambio en lote. */
export async function deshacerLote(anteriores) {
  const porEstado = new Map();
  for (const { id, estado_item: estado } of anteriores) {
    porEstado.set(estado, [...(porEstado.get(estado) || []), id]);
  }
  for (const [estado, ids] of porEstado) {
    await cambiarEstadoDeProductos(ids, estado);
  }
}

export const anotarSeguimiento = (id, comentario) =>
  enviar({
    url: `/api/solicitudes/${id}/comentarios-proceso${SIN_FOTOS}`,
    method: "POST",
    body: { comentario },
    description: `Nota en la solicitud #${id}`,
  }).then(solicitudDe);

export const enviarMensaje = (id, mensaje) =>
  enviar({
    url: `/api/solicitudes/${id}/mensajes`,
    method: "POST",
    body: mensaje,
    description: `Mensaje en la solicitud #${id}`,
  });

export const quitarFoto = (id, mensajeId) =>
  apiRequest(`/api/solicitudes/${id}/mensajes/${mensajeId}/imagen`, { method: "DELETE" });

export const traerFoto = (id, mensajeId, senal) =>
  apiRequest(`/api/solicitudes/${id}/mensajes/${mensajeId}/imagen`, { signal: senal }).then(datosDe);

/** De lo ultimo a lo primero. */
export const traerHistorial = (id, page, senal) =>
  apiRequest(
    `/api/solicitudes/${id}/historial${consulta({ page, limit: 20, orden: "reciente" })}`,
    { signal: senal }
  );

export const archivar = (id, archivada) =>
  apiRequest(`/api/solicitudes/${id}/archivar`, {
    method: "PATCH",
    body: { archivar: archivada },
  });

export const eliminar = (id) => apiRequest(`/api/solicitudes/${id}`, { method: "DELETE" });

export const traerFrecuentes = (equipoId) =>
  apiRequest(`/api/solicitudes/productos-frecuentes${consulta({ equipo_id: equipoId })}`).then(datosDe);
