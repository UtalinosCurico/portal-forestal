// Las bandejas de Solicitudes: que solicitudes entran en cada una.
//
// Estan definidas una sola vez y de aca salen tanto la lista como su contador.
// Antes cada pantalla contaba por su lado: "Urgentes" decia 4 y al abrirla
// aparecian 14, porque el numero usaba 7 dias y el filtro 3.

const { SOLICITUD_STATUS } = require("../../config/solicitudFlow");
const { HttpError } = require("../../utils/httpError");
const { dialecto } = require("../../db/consulta");

// Desde cuantos dias sin movimiento una solicitud abierta se considera detenida.
const DIAS_SIN_MOVIMIENTO = 3;

const ESTADOS_ABIERTOS = Object.freeze([
  SOLICITUD_STATUS.PENDIENTE,
  SOLICITUD_STATUS.EN_REVISION,
  SOLICITUD_STATUS.APROBADO,
  SOLICITUD_STATUS.EN_DESPACHO,
]);

const BANDEJAS = Object.freeze({
  activas: { estados: ESTADOS_ABIERTOS },
  pendientes: { estados: [SOLICITUD_STATUS.PENDIENTE] },
  gestion: { estados: [SOLICITUD_STATUS.EN_REVISION, SOLICITUD_STATUS.APROBADO] },
  despacho: { estados: [SOLICITUD_STATUS.EN_DESPACHO] },
  detenidas: { estados: ESTADOS_ABIERTOS, detenidas: true },
  cerradas: { cerradas: true },
});

function normalizarBandeja(valor) {
  const nombre = String(valor ?? "").trim().toLowerCase();
  if (!nombre) {
    return null;
  }
  if (!Object.hasOwn(BANDEJAS, nombre)) {
    throw new HttpError(400, "bandeja inválida");
  }
  return nombre;
}

/** Condicion SQL de una bandeja. `parametros` es el de db/consulta. */
function condicionBandeja(nombre, parametros, alias = "s") {
  const bandeja = BANDEJAS[nombre];
  const archivada = dialecto.esVerdadero(`${alias}.archivado`);

  if (bandeja.cerradas) {
    const cerrados = parametros.lista([SOLICITUD_STATUS.ENTREGADO, SOLICITUD_STATUS.RECHAZADO]);
    return `(${alias}.estado IN (${cerrados}) OR ${archivada})`;
  }

  const condiciones = [
    `${alias}.estado IN (${parametros.lista(bandeja.estados)})`,
    `NOT (${archivada})`,
  ];
  if (bandeja.detenidas) {
    const dias = dialecto.diasDesde(`COALESCE(${alias}.updated_at, ${alias}.created_at)`);
    condiciones.push(`${dias} >= ${parametros.agregar(DIAS_SIN_MOVIMIENTO)}`);
  }
  return `(${condiciones.join(" AND ")})`;
}

module.exports = {
  BANDEJAS,
  DIAS_SIN_MOVIMIENTO,
  condicionBandeja,
  normalizarBandeja,
};
