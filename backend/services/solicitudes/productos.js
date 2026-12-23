// Lo que se revisa de cada producto antes de guardarlo, venga en un pedido nuevo,
// en uno que se cambia entero o agregado de a uno.

const { isGlobalRole } = require("../../middleware/roles");
const { SOLICITUD_ITEM_STATUS } = require("../../config/solicitudItemFlow");
const { conNombreDeSiempre } = require("./catalogo");
const {
  assertEncargadoAllowed,
  assertReceiverAllowed,
  assertSenderAllowed,
} = require("./lectura");
const { getActorRole } = require("./reglas");

// Cerrar un producto sin comprarlo lo decide la oficina.
const SOLO_OFICINA = [SOLICITUD_ITEM_STATUS.NO_APLICA, SOLICITUD_ITEM_STATUS.RESUELTO_FAENA];

/** `conservarEstado`: al cambiar un pedido entero, lo que la oficina ya cerro sigue cerrado. */
async function prepararProductos(actor, items, solicitud, { conservarEstado = false } = {}) {
  const puedeCerrar = conservarEstado || isGlobalRole(getActorRole(actor));
  for (const item of items) {
    if (item.encargado_id) {
      await assertEncargadoAllowed(actor, solicitud, item.encargado_id);
    }
    if (item.enviado_por_id) {
      await assertSenderAllowed(actor, solicitud, item.enviado_por_id);
    }
    if (item.recepcionado_por_id) {
      await assertReceiverAllowed(actor, solicitud, item.recepcionado_por_id);
    }
  }
  const permitidos = items.map((item) =>
    !puedeCerrar && SOLO_OFICINA.includes(item.estado_item)
      ? { ...item, estado_item: SOLICITUD_ITEM_STATUS.POR_GESTIONAR }
      : item
  );
  return conNombreDeSiempre(permitidos, Number(solicitud.equipo_id));
}

module.exports = { prepararProductos };
