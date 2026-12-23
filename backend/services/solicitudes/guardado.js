// Las piezas con que se guarda una solicitud. Todas reciben el `cliente` de
// `enTransaccion`: lo que se cambia junto se guarda junto, o no se guarda.

const { consultar, crearParametros, dialecto } = require("../../db/consulta");
const { SOLICITUD_STATUS } = require("../../config/solicitudFlow");
const { SOLICITUD_ITEM_STATUS } = require("../../config/solicitudItemFlow");
const { HttpError } = require("../../utils/httpError");
const { detalleEstadoAjustado } = require("../../utils/textosSolicitud");
const {
  buildItemStatusSummary,
  buildSolicitudSummary,
  deriveSolicitudStatusFromItemSummary,
} = require("./reglas");

const nombreDeActor = (actor) => actor.nombre || actor.name || "Sistema";

async function registrarHistorial(
  cliente,
  { solicitudId, accion, anterior, nuevo = anterior, detalle, actor }
) {
  const [fila] = await consultar(
    `INSERT INTO solicitud_historial
       (solicitud_id, accion, estado_anterior, estado_nuevo, detalle, actor_id, actor_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, created_at`,
    [Number(solicitudId), accion, anterior, nuevo, detalle, Number(actor.id), nombreDeActor(actor)],
    cliente
  );
  return fila;
}

/**
 * Toma la solicitud para cambiarla y devuelve su estado de este momento.
 *
 * Si otra persona la esta cambiando, espera a que termine. Sin esto, dos
 * productos marcados a la vez se calculaban cada uno sin ver al otro y la
 * solicitud quedaba con un estado que no era el de sus productos.
 */
async function reservarSolicitud(cliente, solicitudId) {
  const [solicitud] = await consultar(
    `SELECT estado FROM solicitudes WHERE id = $1 ${dialecto.reservar()}`,
    [Number(solicitudId)],
    cliente
  );
  if (!solicitud) {
    throw new HttpError(404, "Esa solicitud ya no existe.");
  }
  return solicitud.estado;
}

/** Quien reviso, despacho y recibio, segun el estado al que llega la solicitud. */
function columnasDeEstado(estado, actorId, parametros) {
  const { PENDIENTE, EN_REVISION, APROBADO, EN_DESPACHO, ENTREGADO, RECHAZADO } = SOLICITUD_STATUS;
  const borrar = (paso) => [`${paso}_at = NULL`, `${paso}_by = NULL`];
  const marcar = (paso) => [
    `${paso}_at = CURRENT_TIMESTAMP`,
    `${paso}_by = ${parametros.agregar(actorId)}`,
  ];
  // Un paso que ya se dio conserva su fecha y su autor: confirmar que llego no
  // puede dejar a quien recibe como la persona que despacho.
  const siFalta = (paso) => [
    `${paso}_at = COALESCE(${paso}_at, CURRENT_TIMESTAMP)`,
    `${paso}_by = COALESCE(${paso}_by, ${parametros.agregar(actorId)})`,
  ];

  switch (estado) {
    case PENDIENTE:
      return [...borrar("reviewed"), ...borrar("dispatched"), ...borrar("received")];
    case EN_REVISION:
    case APROBADO:
    case RECHAZADO:
      return [...marcar("reviewed"), ...borrar("dispatched"), ...borrar("received")];
    case EN_DESPACHO:
      return [...siFalta("reviewed"), ...siFalta("dispatched"), ...borrar("received")];
    case ENTREGADO:
      return [...siFalta("reviewed"), ...siFalta("dispatched"), ...marcar("received")];
    default:
      return [];
  }
}

async function insertarProducto(cliente, solicitudId, item, clientRequestId = null) {
  const [fila] = await consultar(
    `INSERT INTO solicitud_items (
       solicitud_id, client_request_id, nombre_item, cantidad, unidad_medida,
       codigo_referencia, usuario_final, comentario, estado_item, comentario_gestion,
       encargado_id, enviado_por_id, recepcionado_por_id, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, CURRENT_TIMESTAMP)
     RETURNING id`,
    [
      Number(solicitudId),
      clientRequestId,
      item.nombre_item,
      Number(item.cantidad),
      item.unidad_medida || null,
      item.codigo_referencia || null,
      item.usuario_final || null,
      item.comentario || null,
      item.estado_item || SOLICITUD_ITEM_STATUS.POR_GESTIONAR,
      item.comentario_gestion || null,
      item.encargado_id || null,
      item.enviado_por_id || null,
      item.recepcionado_por_id || null,
    ],
    cliente
  );
  return Number(fila.id);
}

/**
 * Pone al dia el resumen y el estado de la solicitud segun sus productos.
 * La solicitud tiene que estar reservada, y `estado` es el que tenia.
 */
async function recalcularSolicitud(cliente, solicitudId, { estado, actor, retrocede, reason }) {
  const items = await consultar(
    `SELECT nombre_item, cantidad, estado_item
     FROM solicitud_items
     WHERE solicitud_id = $1
     ORDER BY id ASC`,
    [Number(solicitudId)],
    cliente
  );
  if (!items.length) {
    throw new HttpError(409, "La solicitud tiene que quedar con al menos un producto.");
  }

  const resumen = buildSolicitudSummary(
    items.map((item) => ({ ...item, cantidad: Number(item.cantidad) }))
  );
  const nuevo = deriveSolicitudStatusFromItemSummary(buildItemStatusSummary(items), estado, {
    retrocede,
  });
  const cambio = nuevo !== estado;

  const p = crearParametros();
  const columnas = [
    `repuesto = ${p.agregar(resumen.repuestoResumen)}`,
    `cantidad = ${p.agregar(resumen.cantidadResumen)}`,
    "updated_at = CURRENT_TIMESTAMP",
  ];
  if (cambio) {
    columnas.push(
      `estado = ${p.agregar(nuevo)}`,
      ...columnasDeEstado(nuevo, Number(actor.id), p)
    );
  }
  await consultar(
    `UPDATE solicitudes SET ${columnas.join(", ")} WHERE id = ${p.agregar(Number(solicitudId))}`,
    p.valores,
    cliente
  );

  if (cambio) {
    await registrarHistorial(cliente, {
      solicitudId,
      accion: "ESTADO_AUTO_POR_PRODUCTOS",
      anterior: estado,
      nuevo,
      detalle: detalleEstadoAjustado(reason, estado, nuevo),
      actor,
    });
  }
  return { anterior: estado, nuevo, cambio };
}

/** El guardado ya hecho con ese identificador, si es un reenvio. */
async function buscarReenvio(tabla, columnas, clientRequestId) {
  if (!clientRequestId) {
    return null;
  }
  const [fila] = await consultar(
    `SELECT ${columnas} FROM ${tabla} WHERE client_request_id = $1 LIMIT 1`,
    [clientRequestId]
  );
  return fila || null;
}

/** El mismo pedido llego dos veces casi juntas y la base rechazo el segundo. */
function esReenvioSimultaneo(error, tabla) {
  return (
    (error?.code === "23505" &&
      String(error.constraint || "").includes(`${tabla}_client_request_id`)) ||
    String(error?.message || "").includes(`${tabla}.client_request_id`)
  );
}

module.exports = {
  buscarReenvio,
  columnasDeEstado,
  esReenvioSimultaneo,
  insertarProducto,
  nombreDeActor,
  recalcularSolicitud,
  registrarHistorial,
  reservarSolicitud,
};
