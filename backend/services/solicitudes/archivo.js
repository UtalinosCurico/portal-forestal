// Archivar saca una solicitud de las bandejas de trabajo sin borrarla.

const { consultar, enTransaccion } = require("../../db/consulta");
const { registrarHistorial } = require("./guardado");
const { exigirSolicitud } = require("./lectura");

async function archivarSolicitud(actor, solicitudId, archivar = true) {
  const solicitud = await exigirSolicitud(actor, solicitudId);
  const archivado = Boolean(archivar);

  if (solicitud.archivado !== archivado) {
    await enTransaccion(async (cliente) => {
      await consultar(
        "UPDATE solicitudes SET archivado = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
        [archivado, solicitud.id],
        cliente
      );
      await registrarHistorial(cliente, {
        solicitudId: solicitud.id,
        accion: archivado ? "SOLICITUD_ARCHIVADA" : "SOLICITUD_RESTAURADA",
        anterior: solicitud.estado,
        detalle: archivado
          ? "Salió de las bandejas de trabajo"
          : "Volvió a las bandejas de trabajo",
        actor,
      });
    });
  }

  return { id: solicitud.id, archivado };
}

module.exports = { archivarSolicitud };
