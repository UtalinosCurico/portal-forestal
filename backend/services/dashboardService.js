const { get } = require("../db/database");
const { consultar, crearParametros, dialecto } = require("../db/consulta");
const { isGlobalRole, requireTeamAssigned } = require("../middleware/roles");
const { SOLICITUD_STATUS } = require("../config/solicitudFlow");
const { HttpError } = require("../utils/httpError");
const { addDaysToDateKey, formatChileDateKey, getChileDayBounds } = require("../utils/dateTime");
const { loadEquiposMap, loadUsersMap } = require("./operationalPgStore");
const empresasService = require("./empresasService");

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function getActorRole(actor) {
  return actor.rol || actor.role;
}

function normalizeDate(value, field) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const text = String(value).trim();
  if (!DATE_PATTERN.test(text)) {
    throw new HttpError(400, `${field} debe tener formato YYYY-MM-DD`);
  }
  return text;
}

function normalizeFilters(actor, filters = {}) {
  const role = getActorRole(actor);
  const normalized = {
    fechaDesde: normalizeDate(filters.fechaDesde, "fechaDesde"),
    fechaHasta: normalizeDate(filters.fechaHasta, "fechaHasta"),
    equipoId: null,
  };

  if (isGlobalRole(role) && (filters.equipoId || filters.equipo_id)) {
    const equipoId = Number(filters.equipoId || filters.equipo_id);
    if (!Number.isInteger(equipoId) || equipoId <= 0) {
      throw new HttpError(400, "Ese equipo no existe.");
    }
    normalized.equipoId = equipoId;
  }

  if (normalized.fechaDesde && normalized.fechaHasta && normalized.fechaDesde > normalized.fechaHasta) {
    throw new HttpError(400, "fechaDesde no puede ser mayor que fechaHasta");
  }

  return normalized;
}

/**
 * Que solicitudes entran en el resumen: las del equipo o la empresa de quien
 * mira, y las de las fechas elegidas. Junta sus valores en `p`.
 */
function condicionesDeResumen(actor, filtros, elegidos, p, { conFechas = true } = {}) {
  const condiciones = ["1 = 1"];
  if (!isGlobalRole(getActorRole(actor))) {
    requireTeamAssigned(actor);
    condiciones.push(`s.equipo_id = ${p.agregar(Number(actor.equipo_id))}`);
  }
  empresasService.pushEmpresaCondition(condiciones, {
    actor,
    filters: filtros,
    alias: "s",
    push: (valor) => p.agregar(valor),
  });
  if (elegidos.equipoId) {
    condiciones.push(`s.equipo_id = ${p.agregar(elegidos.equipoId)}`);
  }
  if (conFechas) {
    agregarFechas(condiciones, p, elegidos.fechaDesde, elegidos.fechaHasta);
  }
  return condiciones.join(" AND ");
}

function agregarFechas(condiciones, p, desde, hasta) {
  if (desde) {
    condiciones.push(`s.created_at >= ${p.agregar(getChileDayBounds(desde).startUtcSql)}`);
  }
  if (hasta) {
    condiciones.push(`s.created_at < ${p.agregar(getChileDayBounds(hasta).endUtcSql)}`);
  }
}

function getSeriesRange(filters) {
  const today = formatChileDateKey(new Date());
  const from = filters.fechaDesde || null;
  const to = filters.fechaHasta || null;

  if (from && to) {
    return { start: from, end: to };
  }

  if (from && !to) {
    return { start: from, end: addDaysToDateKey(from, 6) };
  }

  if (!from && to) {
    return { start: addDaysToDateKey(to, -6), end: to };
  }

  return { start: addDaysToDateKey(today, -6), end: today };
}

async function getSolicitudesPorEstado(actor, filtros, elegidos) {
  const p = crearParametros();
  const filas = await consultar(
    `SELECT s.estado, COUNT(*) AS total
     FROM solicitudes s
     WHERE ${condicionesDeResumen(actor, filtros, elegidos, p)}
     GROUP BY s.estado`,
    p.valores
  );
  return new Map(filas.map((fila) => [fila.estado, Number(fila.total)]));
}

async function getSolicitudesPorEquipo(actor, filtros, elegidos) {
  const p = crearParametros();
  const [equipos, filas] = await Promise.all([
    loadEquiposMap(),
    consultar(
      `SELECT s.equipo_id, COUNT(*) AS total
       FROM solicitudes s
       WHERE ${condicionesDeResumen(actor, filtros, elegidos, p)}
       GROUP BY s.equipo_id`,
      p.valores
    ),
  ]);
  return filas
    .map((fila) => ({
      equipo: equipos.get(Number(fila.equipo_id)) || "Sin equipo",
      total: Number(fila.total),
    }))
    .sort((a, b) => a.equipo.localeCompare(b.equipo, "es", { numeric: true }));
}

async function getSolicitudesSerie(actor, filtros, elegidos) {
  const { start, end } = getSeriesRange(elegidos);
  const p = crearParametros();
  const condiciones = [condicionesDeResumen(actor, filtros, elegidos, p, { conFechas: false })];
  agregarFechas(condiciones, p, start, end);
  const filas = await consultar(
    `SELECT s.created_at FROM solicitudes s WHERE ${condiciones.join(" AND ")}`,
    p.valores
  );

  const porDia = new Map();
  for (const { created_at: creada } of filas) {
    const dia = formatChileDateKey(creada);
    porDia.set(dia, (porDia.get(dia) || 0) + 1);
  }
  const serie = [];
  for (let fecha = start; fecha <= end; fecha = addDaysToDateKey(fecha, 1)) {
    serie.push({ fecha, total: porDia.get(fecha) || 0 });
  }
  return serie;
}

async function getSolicitudesEnviadas(actor, filtros, elegidos) {
  const p = crearParametros();
  const [equipos, filas] = await Promise.all([
    loadEquiposMap(),
    consultar(
      `SELECT s.id, s.equipo_id, s.repuesto, s.cantidad, s.estado, s.created_at,
              s.dispatched_at, s.received_at
       FROM solicitudes s
       WHERE ${condicionesDeResumen(actor, filtros, elegidos, p)}
       ORDER BY s.id DESC
       LIMIT 15`,
      p.valores
    ),
  ]);
  return filas.map(({ equipo_id: equipoId, ...fila }) => ({
    ...fila,
    id: Number(fila.id),
    equipo: equipos.get(Number(equipoId)) || "Sin equipo",
    cantidad: Number(fila.cantidad),
  }));
}

/** El inventario vive siempre en SQLite. */
async function getStockCritico() {
  const fila = await get(
    "SELECT COUNT(*) AS total FROM inventario WHERE stock_central <= critical_level"
  );
  return Number(fila?.total || 0);
}

// ── Lo que necesita tu accion ──────────────────────────────────────────────

const DIAS_ATRASADO = 3;

function mapActionUrgency(days) {
  if (days > 7) return "alta";
  if (days >= DIAS_ATRASADO) return "media";
  return "normal";
}

/** Productos sin gestionar de solicitudes abiertas, primero los que llevan mas esperando. */
async function productosPorGestionar(actor, filtros, { limite, desdeDias = 0 }) {
  const p = crearParametros();
  const alcance = condicionesDeResumen(actor, filtros, {}, p);
  const dias = dialecto.diasDesde(
    "COALESCE(si.updated_at, si.created_at, s.updated_at, s.created_at)"
  );
  return consultar(
    `SELECT si.id AS item_id, si.solicitud_id, si.nombre_item, si.cantidad, si.unidad_medida,
            si.codigo_referencia, s.estado, s.equipo_id, s.equipo, s.solicitante_id,
            ${dias} AS dias_sin_movimiento
     FROM solicitud_items si
     INNER JOIN solicitudes s ON s.id = si.solicitud_id
     WHERE ${alcance}
       AND si.estado_item = 'POR_GESTIONAR'
       AND s.estado NOT IN ('ENTREGADO', 'RECHAZADO')
       AND NOT (${dialecto.esVerdadero("s.archivado")})
       AND ${dias} >= ${p.agregar(desdeDias)}
     ORDER BY dias_sin_movimiento DESC, si.id ASC
     LIMIT ${p.agregar(limite)}`,
    p.valores
  );
}

async function solicitudesPendientes(actor, filtros, limite) {
  const p = crearParametros();
  const alcance = condicionesDeResumen(actor, filtros, {}, p);
  return consultar(
    `SELECT s.id AS solicitud_id, s.repuesto, s.estado, s.equipo_id, s.equipo, s.solicitante_id,
            ${dialecto.diasDesde("COALESCE(s.updated_at, s.created_at)")} AS dias_sin_movimiento
     FROM solicitudes s
     WHERE ${alcance}
       AND s.estado = ${p.agregar(SOLICITUD_STATUS.PENDIENTE)}
       AND NOT (${dialecto.esVerdadero("s.archivado")})
     ORDER BY dias_sin_movimiento DESC, s.id ASC
     LIMIT ${p.agregar(limite)}`,
    p.valores
  );
}

async function getMyActions(actor, filters = {}) {
  const limite = Math.min(30, Math.max(5, Number(filters.limit) || 12));
  const deOficina = isGlobalRole(getActorRole(actor));
  const [equipos, usuarios, pendientes, productos] = await Promise.all([
    loadEquiposMap(),
    loadUsersMap(),
    deOficina ? solicitudesPendientes(actor, filters, limite) : [],
    productosPorGestionar(actor, filters, { limite, desdeDias: deOficina ? DIAS_ATRASADO : 0 }),
  ]);

  const accion = (tipo, fila, { titulo, descripcion }) => {
    const dias = Number(fila.dias_sin_movimiento || 0);
    const equipo = equipos.get(Number(fila.equipo_id)) || fila.equipo || "Sin equipo";
    const solicitante = usuarios.get(Number(fila.solicitante_id))?.nombre || null;
    return {
      tipo,
      prioridad: mapActionUrgency(dias),
      dias_sin_movimiento: dias,
      solicitud_id: Number(fila.solicitud_id),
      item_id: fila.item_id ? Number(fila.item_id) : null,
      titulo,
      descripcion: descripcion({ equipo, solicitante }),
      equipo,
      solicitante,
      estado: fila.estado,
      cantidad: fila.cantidad === undefined ? null : Number(fila.cantidad),
      unidad_medida: fila.unidad_medida || null,
      codigo_referencia: fila.codigo_referencia || null,
    };
  };

  return [
    ...pendientes.map((fila) =>
      accion("SOLICITUD_PENDIENTE", fila, {
        titulo: fila.repuesto || "Solicitud pendiente",
        descripcion: ({ solicitante }) => `Revisar solicitud de ${solicitante || "usuario"}`,
      })
    ),
    ...productos.map((fila) =>
      accion(deOficina ? "ITEM_ATRASADO" : "ITEM_POR_GESTIONAR", fila, {
        titulo: fila.nombre_item || "Producto por gestionar",
        descripcion: ({ equipo }) =>
          deOficina
            ? `Producto sin gestionar en solicitud #${fila.solicitud_id}`
            : `Solicitud #${fila.solicitud_id} | ${equipo}`,
      })
    ),
  ]
    .sort((a, b) => b.dias_sin_movimiento - a.dias_sin_movimiento)
    .slice(0, limite);
}

async function getDashboardData(actor, filters = {}) {
  const elegidos = normalizeFilters(actor, filters);
  const [porEstado, porEquipo, serie, ultimas, stockCritico] = await Promise.all([
    getSolicitudesPorEstado(actor, filters, elegidos),
    getSolicitudesPorEquipo(actor, filters, elegidos),
    getSolicitudesSerie(actor, filters, elegidos),
    getSolicitudesEnviadas(actor, filters, elegidos),
    isGlobalRole(getActorRole(actor)) ? getStockCritico() : null,
  ]);
  const total = (estado) => porEstado.get(estado) || 0;
  const { PENDIENTE, EN_REVISION, EN_DESPACHO, ENTREGADO } = SOLICITUD_STATUS;

  return {
    filtros: elegidos,
    metricas: {
      solicitudes_pendientes: total(PENDIENTE) + total(EN_REVISION),
      despachos_pendientes: total(EN_DESPACHO),
      stock_critico: stockCritico,
    },
    solicitudes_por_estado: [
      { estado: "Pendiente", total: total(PENDIENTE) },
      { estado: "En gestión", total: total(EN_REVISION) },
      { estado: "Despachado", total: total(EN_DESPACHO) },
      { estado: "Entregado", total: total(ENTREGADO) },
    ],
    solicitudes_por_equipo: porEquipo,
    solicitudes_ultimos_7_dias: serie,
    solicitudes_enviadas: ultimas,
    envios_tracking: [],
    stock_actual_repuestos: [],
  };
}

async function getDashboardMetrics(actor, filters = {}) {
  return (await getDashboardData(actor, filters)).metricas;
}

module.exports = { getDashboardData, getDashboardMetrics, getMyActions };
