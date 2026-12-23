// Le recuerda a la oficina las solicitudes con productos que nadie ha tomado.
//
// Es un aviso por solicitud y por dia. Antes avisaba cada producto por separado:
// al juntarse decian "12 cambios en los productos" sin que hubiera cambiado
// nada, y como ese texto ya no nombraba al producto, se repetian en cada
// arranque del servidor.

const { consultar, dialecto } = require("../db/consulta");
const { SOLICITUD_ITEM_STATUS } = require("../config/solicitudItemFlow");
const { loadEquiposMap } = require("./operationalPgStore");
const notificacionesService = require("./notificacionesService");

const STALE_DAYS = 5;
const JOB_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MAXIMO_POR_VEZ = 50;
let jobStarted = false;
let jobRunning = false;

/** Las que llevan mas dias primero, cada una con sus productos por gestionar. */
async function buscarDetenidas() {
  const dias = dialecto.diasDesde(
    "COALESCE(si.updated_at, si.created_at, s.updated_at, s.created_at)"
  );
  const filas = await consultar(
    `SELECT si.solicitud_id, si.nombre_item, s.equipo_id, ${dias} AS dias
       FROM solicitud_items si
       JOIN solicitudes s ON s.id = si.solicitud_id
      WHERE si.estado_item = $1
        AND ${dias} >= $2
        AND s.equipo_id IS NOT NULL
        AND s.estado NOT IN ('ENTREGADO', 'RECHAZADO')
        AND NOT (${dialecto.esVerdadero("s.archivado")})
        AND NOT EXISTS (
          SELECT 1
            FROM notificaciones n
           WHERE n.tipo = 'SOLICITUD_DETENIDA'
             AND n.referencia_id = s.id
             AND ${dialecto.diasDesde("n.created_at")} < 1
        )
      ORDER BY dias DESC, si.id`,
    [SOLICITUD_ITEM_STATUS.POR_GESTIONAR, STALE_DAYS]
  );

  const detenidas = new Map();
  for (const fila of filas) {
    const id = Number(fila.solicitud_id);
    const solicitud = detenidas.get(id) || {
      solicitudId: id,
      equipoId: Number(fila.equipo_id),
      dias: Number(fila.dias),
      productos: [],
    };
    solicitud.productos.push(fila.nombre_item || "Producto sin nombre");
    detenidas.set(id, solicitud);
  }
  return [...detenidas.values()].slice(0, MAXIMO_POR_VEZ);
}

async function notifyStaleItems() {
  if (jobRunning) {
    return { notified: 0, skipped: true };
  }

  jobRunning = true;
  try {
    const detenidas = await buscarDetenidas();
    const equipos = await loadEquiposMap();
    for (const solicitud of detenidas) {
      await notificacionesService.createSolicitudDetenidaNotification({
        ...solicitud,
        equipoNombre: equipos.get(solicitud.equipoId),
      });
    }
    return { notified: detenidas.length, skipped: false };
  } finally {
    jobRunning = false;
  }
}

function startStaleSolicitudesJob() {
  if (jobStarted) {
    return;
  }
  jobStarted = true;
  notifyStaleItems().catch(() => {});
  setInterval(() => {
    notifyStaleItems().catch(() => {});
  }, JOB_INTERVAL_MS).unref?.();
}

module.exports = {
  notifyStaleItems,
  startStaleSolicitudesJob,
};
