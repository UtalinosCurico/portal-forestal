// Reglas de las solicitudes que no dependen de la base de datos: como se leen
// los filtros, como se limpia lo que llega, como se resume una lista de
// productos y que estado le corresponde a la solicitud segun ellos.

const { isGlobalRole, requireTeamAssigned } = require("../../middleware/roles");
const { SOLICITUD_STATUS } = require("../../config/solicitudFlow");
const {
  SOLICITUD_ITEM_STATUS,
  SOLICITUD_ITEM_STATUS_LIST,
} = require("../../config/solicitudItemFlow");
const { HttpError } = require("../../utils/httpError");
const { etiquetaEstadoSolicitud, resumenProductos } = require("../../utils/textosSolicitud");
const { normalizarBandeja } = require("./bandejas");

const VALID_STATUS = new Set(Object.values(SOLICITUD_STATUS));
const VALID_ITEM_STATUS = new Set(SOLICITUD_ITEM_STATUS_LIST);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const IMAGE_DATA_LIMIT = 3_500_000;
const CLIENT_REQUEST_ID_MAX_LENGTH = 120;

function getActorRole(actor) {
  return actor.rol || actor.role;
}

function getRoleLabel(role) {
  const normalized = String(role || "").trim().toUpperCase();
  const labels = {
    ADMIN: "Administrador",
    SUPERVISOR: "Supervisor",
    JEFE_FAENA: "Jefe de faena",
    MECANICO: "Mecánico",
    OPERADOR: "Operador",
  };
  return labels[normalized] || normalized || "Usuario";
}

function getSolicitudStatusLabel(status) {
  return etiquetaEstadoSolicitud(status) || "Proceso";
}

function canEditItemBaseFields(actorRole, solicitud) {
  return (
    isGlobalRole(actorRole) ||
    ![SOLICITUD_STATUS.ENTREGADO, SOLICITUD_STATUS.RECHAZADO].includes(solicitud?.estado)
  );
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
    bandeja: normalizarBandeja(filters.bandeja),
    estado: null,
    equipoId: null,
    usuarioId: null,
    archivo: "todas",
    texto: "",
    soloUrgentes: false,
    diasUrgencia: 3,
    fechaDesde: normalizeDate(filters.fechaDesde || filters.fecha_desde, "fechaDesde"),
    fechaHasta: normalizeDate(filters.fechaHasta || filters.fecha_hasta, "fechaHasta"),
  };

  if (filters.estado) {
    const estado = String(filters.estado).trim().toUpperCase();
    if (!VALID_STATUS.has(estado)) {
      throw new HttpError(400, "estado inválido");
    }
    normalized.estado = estado;
  }

  const archivo = String(filters.archivo || filters.archived || filters.modo || "todas")
    .trim()
    .toLowerCase();
  if (["activas", "activa", "active"].includes(archivo)) {
    normalized.archivo = "activas";
  } else if (["archivadas", "archivada", "entregadas", "entregada", "archived"].includes(archivo)) {
    normalized.archivo = "entregadas";
  } else if (["todas", "todos", "all", ""].includes(archivo)) {
    normalized.archivo = "todas";
  } else {
    throw new HttpError(400, "archivo inválido");
  }

  if (isGlobalRole(role) && (filters.equipoId || filters.equipo_id)) {
    const equipoId = Number(filters.equipoId || filters.equipo_id);
    if (!Number.isInteger(equipoId) || equipoId <= 0) {
      throw new HttpError(400, "equipoId inválido");
    }
    normalized.equipoId = equipoId;
  }

  if (filters.usuarioId || filters.usuario_id || filters.solicitanteId || filters.solicitante_id) {
    const usuarioId = Number(
      filters.usuarioId || filters.usuario_id || filters.solicitanteId || filters.solicitante_id
    );
    if (!Number.isInteger(usuarioId) || usuarioId <= 0) {
      throw new HttpError(400, "usuarioId inválido");
    }
    normalized.usuarioId = usuarioId;
  }

  const texto = String(filters.texto || filters.search || filters.q || "").trim();
  if (texto) {
    normalized.texto = texto.slice(0, 120);
  }

  const urgentFlag = filters.soloUrgentes ?? filters.solo_urgentes ?? filters.urgentes;
  normalized.soloUrgentes = ["1", "true", "si", "yes"].includes(
    String(urgentFlag || "").trim().toLowerCase()
  );
  const diasUrgencia = Number(filters.diasUrgencia || filters.dias_urgencia || 3);
  if (Number.isInteger(diasUrgencia) && diasUrgencia > 0 && diasUrgencia <= 90) {
    normalized.diasUrgencia = diasUrgencia;
  }

  if (normalized.fechaDesde && normalized.fechaHasta && normalized.fechaDesde > normalized.fechaHasta) {
    throw new HttpError(400, "fechaDesde no puede ser mayor que fechaHasta");
  }

  return normalized;
}

function normalizeSingleItem(payload = {}) {
  const nombreItemRaw = String(
    payload.nombre_item || payload.nombre || payload.repuesto || payload.item || ""
  ).trim();
  const cantidadRaw = Number(payload.cantidad);
  const nombreItem = nombreItemRaw || "Producto sin nombre";
  const cantidad = Number.isInteger(cantidadRaw) && cantidadRaw > 0 ? cantidadRaw : 1;
  const unidadMedida = String(
    payload.unidad_medida ?? payload.unidadMedida ?? payload.talla ?? payload.unidad ?? ""
  ).trim() || null;
  const codigoReferencia = String(
    payload.codigo_referencia ?? payload.codigoReferencia ?? payload.codigo ?? ""
  ).trim() || null;
  const usuarioFinal = String(payload.usuario_final ?? payload.usuarioFinal ?? "").trim() || null;
  const comentario = String(payload.detalle ?? payload.comentario ?? "").trim() || null;
  const estadoItemRaw = payload.estado_item ?? payload.estadoItem;
  const comentarioGestion = payload.comentario_gestion
    ? String(payload.comentario_gestion).trim()
    : null;
  const encargadoIdRaw = payload.encargado_id ?? payload.encargadoId;
  const enviadoPorIdRaw = payload.enviado_por_id ?? payload.enviadoPorId;
  const recepcionadoPorIdRaw = payload.recepcionado_por_id ?? payload.recepcionadoPorId;
  const encargadoId =
    encargadoIdRaw === undefined || encargadoIdRaw === null || encargadoIdRaw === ""
      ? null
      : Number(encargadoIdRaw);
  const enviadoPorId =
    enviadoPorIdRaw === undefined || enviadoPorIdRaw === null || enviadoPorIdRaw === ""
      ? null
      : Number(enviadoPorIdRaw);
  const recepcionadoPorId =
    recepcionadoPorIdRaw === undefined ||
    recepcionadoPorIdRaw === null ||
    recepcionadoPorIdRaw === ""
      ? null
      : Number(recepcionadoPorIdRaw);

  const estadoItem = estadoItemRaw
    ? String(estadoItemRaw).trim().toUpperCase()
    : SOLICITUD_ITEM_STATUS.POR_GESTIONAR;
  if (!VALID_ITEM_STATUS.has(estadoItem)) {
    throw new HttpError(400, "estado_item inválido");
  }

  if (encargadoId !== null && (!Number.isInteger(encargadoId) || encargadoId <= 0)) {
    throw new HttpError(400, "encargado_id inválido");
  }
  if (enviadoPorId !== null && (!Number.isInteger(enviadoPorId) || enviadoPorId <= 0)) {
    throw new HttpError(400, "enviado_por_id inválido");
  }
  if (
    recepcionadoPorId !== null &&
    (!Number.isInteger(recepcionadoPorId) || recepcionadoPorId <= 0)
  ) {
    throw new HttpError(400, "recepcionado_por_id inválido");
  }

  return {
    nombre_item: nombreItem,
    cantidad,
    unidad_medida: unidadMedida,
    codigo_referencia: codigoReferencia,
    usuario_final: usuarioFinal,
    comentario,
    estado_item: estadoItem,
    comentario_gestion: comentarioGestion,
    encargado_id: encargadoId,
    enviado_por_id: enviadoPorId,
    recepcionado_por_id: recepcionadoPorId,
  };
}

function normalizeItems(payload = {}) {
  const incomingItems = Array.isArray(payload.items) ? payload.items : [];
  if (incomingItems.length) {
    return incomingItems.map((item) => normalizeSingleItem(item));
  }

  return [normalizeSingleItem(payload)];
}

function normalizeClientRequestId(payload = {}) {
  const raw = payload.client_request_id ?? payload.clientRequestId ?? payload.request_id ?? null;
  if (raw === null || raw === undefined || raw === "") {
    return null;
  }

  const value = String(raw).trim();
  if (!value) {
    return null;
  }

  if (value.length > CLIENT_REQUEST_ID_MAX_LENGTH) {
    throw new HttpError(400, "client_request_id demasiado largo");
  }

  return value;
}

function buildSolicitudSummary(items) {
  const totalItems = items.length;
  const totalUnidades = items.reduce((acc, item) => acc + Number(item.cantidad || 0), 0);

  return {
    totalItems,
    totalUnidades,
    repuestoResumen: resumenProductos(items[0]?.nombre_item, totalItems),
    cantidadResumen: totalUnidades,
  };
}

function normalizeComparableText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

function buildBusinessItemSignature(item = {}) {
  return [
    normalizeComparableText(item.nombre_item ?? item.nombre ?? item.repuesto ?? item.item),
    Number(item.cantidad || 0),
    normalizeComparableText(item.unidad_medida ?? item.unidadMedida ?? item.talla ?? item.unidad),
    normalizeComparableText(item.codigo_referencia ?? item.codigoReferencia ?? item.codigo),
    normalizeComparableText(item.usuario_final ?? item.usuarioFinal),
    normalizeComparableText(item.comentario ?? item.detalle),
  ].join("|");
}

function buildItemStatusSummary(items = []) {
  const summary = {
    total_items: items.length,
    total: 0,
    por_gestionar: 0,
    gestionados: 0,
    enviados: 0,
    entregados: 0,
    no_aplica: 0,
    resuelto_faena: 0,
  };

  for (const item of items) {
    const status = String(item.estado_item || SOLICITUD_ITEM_STATUS.POR_GESTIONAR).toUpperCase();
    if (status === SOLICITUD_ITEM_STATUS.NO_APLICA) {
      summary.no_aplica += 1;
      continue;
    }
    if (status === SOLICITUD_ITEM_STATUS.RESUELTO_FAENA) {
      summary.resuelto_faena += 1;
      continue;
    }

    summary.total += 1;

    if (status === SOLICITUD_ITEM_STATUS.POR_GESTIONAR) {
      summary.por_gestionar += 1;
    }
    if (status === SOLICITUD_ITEM_STATUS.GESTIONADO) {
      summary.gestionados += 1;
    }
    if (status === SOLICITUD_ITEM_STATUS.ENVIADO) {
      summary.enviados += 1;
    }
    if (status === SOLICITUD_ITEM_STATUS.ENTREGADO) {
      summary.entregados += 1;
    }
  }

  return summary;
}

function buildItemStatusText(summary = {}) {
  const parts = [];

  if (Number(summary.por_gestionar || 0) > 0) {
    parts.push(`${summary.por_gestionar} por gestionar`);
  }
  if (Number(summary.gestionados || 0) > 0) {
    parts.push(`${summary.gestionados} gestionado(s)`);
  }
  if (Number(summary.enviados || 0) > 0) {
    parts.push(`${summary.enviados} enviado(s)`);
  }
  if (Number(summary.entregados || 0) > 0) {
    parts.push(`${summary.entregados} entregado(s)`);
  }
  if (Number(summary.no_aplica || 0) > 0) {
    parts.push(`${summary.no_aplica} N/A`);
  }
  if (Number(summary.resuelto_faena || 0) > 0) {
    parts.push(`${summary.resuelto_faena} resuelto(s) en faena`);
  }

  return parts.join(" | ");
}

/**
 * El estado de la solicitud segun el de sus productos. `retrocede` avisa que el
 * cambio que se esta guardando devolvio un producto hacia atras.
 */
function deriveSolicitudStatusFromItemSummary(
  summary = {},
  currentStatus = SOLICITUD_STATUS.PENDIENTE,
  { retrocede = false } = {}
) {
  const total = Number(summary.total || 0);
  if (!total) {
    return currentStatus || SOLICITUD_STATUS.PENDIENTE;
  }

  if (currentStatus === SOLICITUD_STATUS.RECHAZADO) {
    return SOLICITUD_STATUS.RECHAZADO;
  }

  if (Number(summary.entregados || 0) === total) {
    return SOLICITUD_STATUS.ENTREGADO;
  }

  if (Number(summary.enviados || 0) + Number(summary.entregados || 0) === total) {
    return SOLICITUD_STATUS.EN_DESPACHO;
  }

  if (
    Number(summary.gestionados || 0) + Number(summary.enviados || 0) + Number(summary.entregados || 0) >
    0
  ) {
    return SOLICITUD_STATUS.EN_REVISION;
  }

  if (currentStatus === SOLICITUD_STATUS.APROBADO) {
    return SOLICITUD_STATUS.APROBADO;
  }

  // Alguien la tomo y todavia no avanza ningun producto: sigue en gestion.
  // Antes bastaba con asignar un encargado o corregir un texto para que
  // volviera sola a pendiente.
  if (currentStatus === SOLICITUD_STATUS.EN_REVISION && !retrocede) {
    return SOLICITUD_STATUS.EN_REVISION;
  }

  return SOLICITUD_STATUS.PENDIENTE;
}

function normalizeHistoryPagination(filters = {}) {
  const limitRaw = Number(filters.limit || filters.pageSize || 20);
  const pageRaw = Number(filters.page || 1);
  const limit = Math.min(50, Math.max(5, Number.isInteger(limitRaw) ? limitRaw : 20));
  const page = Math.max(1, Number.isInteger(pageRaw) ? pageRaw : 1);
  return {
    limit,
    page,
    offset: (page - 1) * limit,
  };
}

function assertSolicitudVisible(actor, solicitud) {
  const role = getActorRole(actor);
  if (isGlobalRole(role)) {
    return;
  }

  requireTeamAssigned(actor);
  if (Number(solicitud.equipo_id) !== Number(actor.equipo_id)) {
    throw new HttpError(403, "Esa solicitud es de otro equipo.");
  }
}

module.exports = {
  IMAGE_DATA_LIMIT,
  VALID_ITEM_STATUS,
  VALID_STATUS,
  assertSolicitudVisible,
  buildBusinessItemSignature,
  buildItemStatusSummary,
  buildItemStatusText,
  buildSolicitudSummary,
  canEditItemBaseFields,
  deriveSolicitudStatusFromItemSummary,
  getActorRole,
  getRoleLabel,
  getSolicitudStatusLabel,
  normalizeClientRequestId,
  normalizeDate,
  normalizeFilters,
  normalizeHistoryPagination,
  normalizeItems,
  normalizeSingleItem,
};
