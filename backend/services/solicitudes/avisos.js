// Avisos que salen al mover una solicitud. Quien administra no se avisa a si
// mismo: si el cambio lo hace faena se entera la oficina, y al reves.

const { isGlobalRole } = require("../../middleware/roles");
const notificacionesService = require("../notificacionesService");
const { getActorRole } = require("./reglas");

function shouldNotifyManagement(actor) {
  return !isGlobalRole(getActorRole(actor));
}

/**
 * Cuando sale un aviso, el cambio ya quedo guardado. Si el aviso falla se anota,
 * pero no se le dice a la persona que hubo un error: volveria a hacer algo que
 * ya esta hecho.
 */
const sinFallar =
  (avisar) =>
  async (...args) => {
    try {
      return await avisar(...args);
    } catch (error) {
      console.error("[AVISOS] No se pudo avisar de un cambio ya guardado:", error.message);
      return null;
    }
  };

async function notifySolicitudCreatedForActor(actor, solicitud) {
  if (!shouldNotifyManagement(actor) || !solicitud?.id) {
    return null;
  }

  return notificacionesService.createSolicitudNotification({
    solicitudId: solicitud.id,
    equipoId: solicitud.equipo_id,
    equipoNombre: solicitud.nombre_equipo || solicitud.equipo,
    repuesto: solicitud.resumen_items || solicitud.repuesto,
    cantidad: solicitud.total_unidades || solicitud.cantidad,
  });
}

async function notifySolicitudStatusForActor(actor, solicitud) {
  if (!solicitud?.id) {
    return null;
  }

  return notificacionesService.createSolicitudStatusNotification({
    solicitudId: solicitud.id,
    equipoId: solicitud.equipo_id,
    equipoNombre: solicitud.nombre_equipo || solicitud.equipo,
    repuesto: solicitud.resumen_items || solicitud.repuesto,
    estado: solicitud.estado,
    solicitanteId: solicitud.solicitante_id,
    audience: shouldNotifyManagement(actor) ? "management" : "requester",
  });
}

async function notifySolicitudItemForActor(actor, solicitud, { itemNombre, accion, estadoItem = null }) {
  if (!shouldNotifyManagement(actor) || !solicitud?.id) {
    return null;
  }

  return notificacionesService.createSolicitudItemNotification({
    solicitudId: solicitud.id,
    equipoId: solicitud.equipo_id,
    equipoNombre: solicitud.nombre_equipo || solicitud.equipo,
    itemNombre,
    accion,
    estadoItem,
  });
}

/** A la persona elegida; si no se eligio, a quien pidio o a cargo del equipo. */
async function notifySolicitudMessage(actor, solicitud, { destinatarioId, mensaje }) {
  const avisar = (destino) =>
    notificacionesService.createSolicitudMessageNotification({
      solicitudId: solicitud.id,
      equipoId: solicitud.equipo_id,
      remitenteNombre: actor.nombre || actor.name,
      mensaje,
      ...destino,
    });

  if (destinatarioId) {
    await avisar({ destinatarioId });
  } else if (shouldNotifyManagement(actor)) {
    await avisar({ destinatarioRol: "JEFE_FAENA" });
    await avisar({ destinatarioRol: "SUPERVISOR" });
  } else if (solicitud.solicitante_id && Number(solicitud.solicitante_id) !== Number(actor.id)) {
    await avisar({ destinatarioId: Number(solicitud.solicitante_id) });
  }
}

module.exports = {
  notifySolicitudCreatedForActor: sinFallar(notifySolicitudCreatedForActor),
  notifySolicitudItemForActor: sinFallar(notifySolicitudItemForActor),
  notifySolicitudMessage: sinFallar(notifySolicitudMessage),
  notifySolicitudStatusForActor: sinFallar(notifySolicitudStatusForActor),
};
