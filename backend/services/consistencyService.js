// El estado de una solicitud sale del estado de sus productos. Si alguna vez
// quedan distintos (una correccion a mano en la base, un cierre a medias), esto
// los encuentra y los vuelve a poner de acuerdo.

const { consultar, enTransaccion } = require("../db/consulta");
const { registrarHistorial } = require("./solicitudes/guardado");
const {
  buildItemStatusSummary,
  deriveSolicitudStatusFromItemSummary,
} = require("./solicitudes/reglas");

function estadoEsperado(items, estadoActual) {
  return deriveSolicitudStatusFromItemSummary(buildItemStatusSummary(items), estadoActual);
}

/** Revisa todas las solicitudes abiertas y corrige las que no calzan. */
async function repairSolicitudConsistency(actor) {
  const filas = await consultar(`
    SELECT s.id, s.estado, si.estado_item
    FROM solicitudes s
    INNER JOIN solicitud_items si ON si.solicitud_id = s.id
    WHERE s.estado NOT IN ('ENTREGADO', 'RECHAZADO')
    ORDER BY s.id ASC
  `);

  const solicitudes = new Map();
  for (const fila of filas) {
    const id = Number(fila.id);
    if (!solicitudes.has(id)) {
      solicitudes.set(id, { id, estado: fila.estado, items: [] });
    }
    solicitudes.get(id).items.push(fila);
  }

  const details = [];
  for (const { id, estado, items } of solicitudes.values()) {
    const esperado = estadoEsperado(items, estado);
    if (esperado === estado) {
      continue;
    }

    await enTransaccion(async (cliente) => {
      await consultar(
        "UPDATE solicitudes SET estado = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
        [esperado, id],
        cliente
      );
      await registrarHistorial(cliente, {
        solicitudId: id,
        accion: "ESTADO_AUTO_POR_PRODUCTOS",
        anterior: estado,
        nuevo: esperado,
        detalle: "El estado no calzaba con el de sus productos y se corrigió",
        actor,
      });
    });
    details.push({ id, from: estado, to: esperado });
  }

  return { checked: solicitudes.size, repaired: details.length, details };
}

/** Lo mismo para una sola solicitud, sin tocar nada. */
async function checkSolicitudConsistency(solicitudId) {
  const id = Number(solicitudId);
  const [solicitud] = await consultar("SELECT id, estado FROM solicitudes WHERE id = $1", [id]);
  if (!solicitud) {
    return null;
  }
  const items = await consultar(
    "SELECT estado_item FROM solicitud_items WHERE solicitud_id = $1",
    [id]
  );
  if (!items.length) {
    return null;
  }

  const expected = estadoEsperado(items, solicitud.estado);
  return {
    solicitudId: id,
    currentStatus: solicitud.estado,
    expectedStatus: expected,
    inconsistent: expected !== solicitud.estado,
  };
}

module.exports = { repairSolicitudConsistency, checkSolicitudConsistency };
