// Cambiar de una vez el estado de varios productos, en vez de uno por uno.

const { isGlobalRole } = require("../../middleware/roles");
const { SOLICITUD_ITEM_STATUS, pierdeAvance } = require("../../config/solicitudItemFlow");
const { HttpError } = require("../../utils/httpError");
const { consultar, crearParametros, enTransaccion } = require("../../db/consulta");
const { detalleProductosEnLote } = require("../../utils/textosSolicitud");
const { getSolicitudById, loadSolicitudItemsByIds } = require("./lectura");
const { notifySolicitudStatusForActor } = require("./avisos");
const { VALID_ITEM_STATUS, getActorRole } = require("./reglas");
const { recalcularSolicitud, registrarHistorial, reservarSolicitud } = require("./guardado");

const MAX_PRODUCTOS = 200;

function leerPedido(payload = {}) {
  const ids = Array.isArray(payload.item_ids) ? payload.item_ids.map(Number) : [];
  const itemIds = [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0);
  if (!itemIds.length) {
    throw new HttpError(400, "Elige al menos un producto");
  }
  if (itemIds.length > MAX_PRODUCTOS) {
    throw new HttpError(400, `Puedes cambiar hasta ${MAX_PRODUCTOS} productos a la vez`);
  }

  const estado = String(payload.estado_item || "").trim().toUpperCase();
  if (!VALID_ITEM_STATUS.has(estado)) {
    throw new HttpError(400, "estado_item inválido");
  }
  return { itemIds, estado };
}

async function cambiarEstadoDeProductos(actor, payload = {}) {
  if (!isGlobalRole(getActorRole(actor))) {
    throw new HttpError(403, "Eso solo lo hace un administrador o un supervisor.");
  }

  const { itemIds, estado } = leerPedido(payload);
  const productos = await loadSolicitudItemsByIds(itemIds);
  if (productos.length !== itemIds.length) {
    throw new HttpError(404, "Alguno de los productos ya no existe. Actualiza la lista.");
  }

  // Vienen ordenados por solicitud: dos personas marcando a la vez las reservan
  // en el mismo orden y ninguna deja esperando a la otra para siempre.
  const porCambiar = productos.filter((producto) => producto.estado_item !== estado);
  const porSolicitud = new Map();
  for (const producto of porCambiar) {
    porSolicitud.set(producto.solicitud_id, [
      ...(porSolicitud.get(producto.solicitud_id) || []),
      producto,
    ]);
  }

  // Igual que al cambiarlos de a uno: si nadie figura enviando o recibiendo,
  // queda quien hizo el cambio.
  const persona = {
    [SOLICITUD_ITEM_STATUS.ENVIADO]: "enviado_por_id",
    [SOLICITUD_ITEM_STATUS.ENTREGADO]: "recepcionado_por_id",
  }[estado];

  const conEstadoNuevo = [];
  await enTransaccion(async (cliente) => {
    for (const [solicitudId, lista] of porSolicitud) {
      const anterior = await reservarSolicitud(cliente, solicitudId);
      const p = crearParametros();
      const columnas = [`estado_item = ${p.agregar(estado)}`, "updated_at = CURRENT_TIMESTAMP"];
      if (persona) {
        columnas.push(`${persona} = COALESCE(${persona}, ${p.agregar(Number(actor.id))})`);
      }
      await consultar(
        `UPDATE solicitud_items
         SET ${columnas.join(", ")}
         WHERE solicitud_id = ${p.agregar(solicitudId)}
           AND id IN (${p.lista(lista.map((producto) => producto.id))})`,
        p.valores,
        cliente
      );

      const resultado = await recalcularSolicitud(cliente, solicitudId, {
        estado: anterior,
        actor,
        retrocede: lista.some((producto) => pierdeAvance(producto.estado_item, estado)),
        reason: "El estado general se ajustó según el avance de los productos",
      });
      await registrarHistorial(cliente, {
        solicitudId,
        accion: "ITEMS_ACTUALIZADOS",
        anterior,
        nuevo: resultado.nuevo,
        detalle: detalleProductosEnLote(lista, estado),
        actor,
      });
      if (resultado.cambio) {
        conEstadoNuevo.push(solicitudId);
      }
    }
  });

  for (const solicitudId of conEstadoNuevo) {
    await notifySolicitudStatusForActor(actor, await getSolicitudById(solicitudId));
  }

  return {
    estado_item: estado,
    productos: porCambiar.length,
    solicitudes: porSolicitud.size,
    // Con que estaba cada uno, para poder deshacer.
    anteriores: porCambiar.map((producto) => ({
      id: producto.id,
      solicitud_id: producto.solicitud_id,
      estado_item: producto.estado_item,
    })),
  };
}

module.exports = { cambiarEstadoDeProductos };
