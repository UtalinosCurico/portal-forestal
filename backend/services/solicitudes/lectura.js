// Todo lo que se LEE de las solicitudes: la bandeja, sus contadores, el detalle y
// el historial. Lo que se guarda esta en pedidos, cambiosProducto, lote y mensajes.

const { isGlobalRole, requireTeamAssigned } = require("../../middleware/roles");
const { SOLICITUD_STATUS } = require("../../config/solicitudFlow");
const { SOLICITUD_ITEM_STATUS } = require("../../config/solicitudItemFlow");
const { HttpError } = require("../../utils/httpError");
const { getChileDayBounds } = require("../../utils/dateTime");
const { buildHistoryPdf } = require("../../utils/simplePdf");
const { actualizarResumenGuardado } = require("../../utils/textosSolicitud");
const { consultar, crearParametros, dialecto, textoBuscable } = require("../../db/consulta");
const { loadEquiposMap, loadUsersMap } = require("../operationalPgStore");
const { listUsers } = require("../userStore");
const empresasService = require("../empresasService");
const { DIAS_SIN_MOVIMIENTO, condicionBandeja } = require("./bandejas");
const {
  assertSolicitudVisible,
  buildBusinessItemSignature,
  buildItemStatusSummary,
  buildItemStatusText,
  buildSolicitudSummary,
  getActorRole,
  normalizeFilters,
  normalizeHistoryPagination,
} = require("./reglas");

const MAX_PALABRAS_BUSQUEDA = 5;

const COLUMNAS_SOLICITUD = `
  s.id, s.solicitante_id, s.equipo, s.equipo_id, s.repuesto, s.cantidad,
  s.comentario, s.estado, s.archivado, s.reviewed_at, s.reviewed_by,
  s.dispatched_at, s.dispatched_by, s.received_at, s.received_by,
  s.created_at, s.updated_at`;

const COLUMNAS_PRODUCTO = `
  id, solicitud_id, nombre_item, cantidad, unidad_medida, codigo_referencia,
  usuario_final, comentario, estado_item, comentario_gestion, encargado_id,
  enviado_por_id, recepcionado_por_id, created_at, updated_at`;

function idONulo(valor) {
  return valor === null || valor === undefined ? null : Number(valor);
}

function nombreDe(usersMap, id) {
  return id === null ? null : usersMap.get(id)?.nombre || null;
}

// ── Filtros ────────────────────────────────────────────────────────────────

/**
 * Cada palabra tiene que aparecer en alguna parte de la solicitud: "aceite
 * salas" encuentra los aceites que pidio Salas. No importan tildes ni
 * mayusculas. "#78" busca exactamente esa solicitud.
 */
function condicionesDeTexto(texto, parametros, alias, usersMap, equiposMap) {
  const palabras = textoBuscable(texto).split(/\s+/).filter(Boolean).slice(0, MAX_PALABRAS_BUSQUEDA);
  const contiene = (columna, marcador) =>
    `${dialecto.sinTildes(columna)} LIKE ${marcador} ESCAPE '\\'`;

  return palabras.map((palabra) => {
    if (/^#\d{1,9}$/.test(palabra)) {
      return `${alias}.id = ${parametros.agregar(Number(palabra.slice(1)))}`;
    }

    const marcador = parametros.agregar(`%${palabra.replace(/[\\%_]/g, "\\$&")}%`);
    const opciones = [
      `CAST(${alias}.id AS TEXT) LIKE ${marcador} ESCAPE '\\'`,
      contiene(`${alias}.repuesto`, marcador),
      contiene(`${alias}.comentario`, marcador),
      contiene(`${alias}.equipo`, marcador),
      `EXISTS (
        SELECT 1 FROM solicitud_items sb
        WHERE sb.solicitud_id = ${alias}.id
          AND (${["nombre_item", "codigo_referencia", "comentario", "usuario_final"]
            .map((columna) => contiene(`sb.${columna}`, marcador))
            .join(" OR ")})
      )`,
    ];

    // Personas y equipos viven en otra parte segun el motor, pero sus nombres
    // ya estan en memoria: se buscan aca y a la consulta van solo los ids.
    const personas = [...usersMap.values()]
      .filter((usuario) => textoBuscable(usuario.nombre).includes(palabra))
      .map((usuario) => usuario.id);
    if (personas.length) {
      opciones.push(`${alias}.solicitante_id IN (${parametros.lista(personas)})`);
    }
    const equipos = [...equiposMap]
      .filter(([, nombre]) => textoBuscable(nombre).includes(palabra))
      .map(([id]) => id);
    if (equipos.length) {
      opciones.push(`${alias}.equipo_id IN (${parametros.lista(equipos)})`);
    }

    return `(${opciones.join(" OR ")})`;
  });
}

/** Lo que esta persona puede ver: su equipo, o la empresa que tiene elegida. */
function condicionesDeAlcance(actor, filters, parametros, alias) {
  const condiciones = [];
  if (!isGlobalRole(getActorRole(actor))) {
    requireTeamAssigned(actor);
    condiciones.push(`${alias}.equipo_id = ${parametros.agregar(Number(actor.equipo_id))}`);
  }
  // Maule Norte y Forest Saint se leen por separado: quien mira una empresa no
  // ve las solicitudes de la otra.
  empresasService.pushEmpresaCondition(condiciones, {
    actor,
    filters,
    alias,
    push: (valor) => parametros.agregar(valor),
  });
  return condiciones;
}

/**
 * Arma el WHERE de la lista.
 *
 * Con `ignorarBandeja` se saltan la bandeja y el estado: es lo que necesitan
 * los contadores, que muestran cuantas hay en cada una sin importar cual este
 * abierta.
 */
async function construirFiltro(actor, filters = {}, { alias = "s", ignorarBandeja = false } = {}) {
  const filtro = normalizeFilters(actor, filters);
  const parametros = crearParametros();
  const condiciones = condicionesDeAlcance(actor, filters, parametros, alias);

  if (filtro.equipoId) {
    condiciones.push(`${alias}.equipo_id = ${parametros.agregar(filtro.equipoId)}`);
  }

  if (!ignorarBandeja) {
    if (filtro.bandeja) {
      condiciones.push(condicionBandeja(filtro.bandeja, parametros, alias));
    }
    if (filtro.estado) {
      condiciones.push(`${alias}.estado = ${parametros.agregar(filtro.estado)}`);
    } else if (!filtro.bandeja && filtro.archivo !== "todas") {
      const entregada = `${alias}.estado = ${parametros.agregar(SOLICITUD_STATUS.ENTREGADO)}`;
      const archivada = dialecto.esVerdadero(`${alias}.archivado`);
      const cerrada = `(${entregada} OR ${archivada})`;
      condiciones.push(filtro.archivo === "activas" ? `NOT ${cerrada}` : cerrada);
    }
    if (filtro.soloUrgentes) {
      const dias = dialecto.diasDesde(`COALESCE(${alias}.updated_at, ${alias}.created_at)`);
      condiciones.push(`${dias} >= ${parametros.agregar(filtro.diasUrgencia)}`);
    }
  }

  if (filtro.usuarioId) {
    condiciones.push(`${alias}.solicitante_id = ${parametros.agregar(filtro.usuarioId)}`);
  }
  if (filtro.fechaDesde) {
    const { startUtcSql } = getChileDayBounds(filtro.fechaDesde);
    condiciones.push(`${alias}.created_at >= ${parametros.agregar(startUtcSql)}`);
  }
  if (filtro.fechaHasta) {
    const { endUtcSql } = getChileDayBounds(filtro.fechaHasta);
    condiciones.push(`${alias}.created_at < ${parametros.agregar(endUtcSql)}`);
  }

  if (filtro.texto) {
    const [usersMap, equiposMap] = await Promise.all([loadUsersMap(), loadEquiposMap()]);
    condiciones.push(
      ...condicionesDeTexto(filtro.texto, parametros, alias, usersMap, equiposMap)
    );
  }

  return {
    where: condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "",
    parametros,
    filtro,
  };
}

// ── Filas ──────────────────────────────────────────────────────────────────

function mapSolicitud(row, usersMap, equiposMap) {
  const equipoId = idONulo(row.equipo_id);
  const reviewedBy = idONulo(row.reviewed_by);
  const dispatchedBy = idONulo(row.dispatched_by);
  const receivedBy = idONulo(row.received_by);
  return {
    ...row,
    id: Number(row.id),
    solicitante_id: Number(row.solicitante_id),
    equipo_id: equipoId,
    cantidad: Number(row.cantidad),
    archivado: Boolean(row.archivado),
    reviewed_by: reviewedBy,
    dispatched_by: dispatchedBy,
    received_by: receivedBy,
    dias_sin_movimiento: Number(row.dias_sin_movimiento || 0),
    solicitante_name: nombreDe(usersMap, Number(row.solicitante_id)) || "Usuario",
    nombre_equipo: equipoId === null ? null : equiposMap.get(equipoId) || null,
    reviewed_by_name: nombreDe(usersMap, reviewedBy),
    dispatched_by_name: nombreDe(usersMap, dispatchedBy),
    received_by_name: nombreDe(usersMap, receivedBy),
  };
}

function mapProducto(row, usersMap) {
  const encargadoId = idONulo(row.encargado_id);
  const enviadoPorId = idONulo(row.enviado_por_id);
  const recepcionadoPorId = idONulo(row.recepcionado_por_id);
  return {
    ...row,
    id: Number(row.id),
    solicitud_id: Number(row.solicitud_id),
    cantidad: Number(row.cantidad),
    unidad_medida: row.unidad_medida || null,
    codigo_referencia: row.codigo_referencia || null,
    usuario_final: row.usuario_final || null,
    detalle: row.comentario || null,
    estado_item: row.estado_item || SOLICITUD_ITEM_STATUS.POR_GESTIONAR,
    comentario_gestion: row.comentario_gestion || null,
    encargado_id: encargadoId,
    encargado_nombre: nombreDe(usersMap, encargadoId),
    enviado_por_id: enviadoPorId,
    enviado_por_nombre: nombreDe(usersMap, enviadoPorId),
    recepcionado_por_id: recepcionadoPorId,
    recepcionado_por_nombre: nombreDe(usersMap, recepcionadoPorId),
    updated_at: row.updated_at || null,
  };
}

/** Lo que se dice de los productos de una solicitud, tanto en la lista como en el detalle. */
function resumenDeProductos(items, row) {
  if (!items.length && row) {
    // Solicitudes muy antiguas, de antes de que los productos fueran por separado.
    const estado = buildItemStatusSummary(
      row.repuesto ? [{ estado_item: SOLICITUD_ITEM_STATUS.POR_GESTIONAR }] : []
    );
    return {
      total_items: row.repuesto ? 1 : 0,
      total_unidades: Number(row.cantidad || 0),
      resumen_items: actualizarResumenGuardado(row.repuesto) || "Solicitud",
      item_status_summary: estado,
      item_status_text: buildItemStatusText(estado),
    };
  }

  const resumen = buildSolicitudSummary(items);
  const estado = buildItemStatusSummary(items);
  return {
    total_items: resumen.totalItems,
    total_unidades: resumen.totalUnidades,
    resumen_items: resumen.repuestoResumen,
    item_status_summary: estado,
    item_status_text: buildItemStatusText(estado),
  };
}

// ── Piezas de una solicitud ────────────────────────────────────────────────

async function loadSolicitudRecord(solicitudId, cliente = null) {
  const dias = dialecto.diasDesde("COALESCE(s.updated_at, s.created_at)");
  const [rows, usersMap, equiposMap] = await Promise.all([
    consultar(
      `SELECT ${COLUMNAS_SOLICITUD}, ${dias} AS dias_sin_movimiento
       FROM solicitudes s
       WHERE s.id = $1`,
      [Number(solicitudId)],
      cliente
    ),
    loadUsersMap(),
    loadEquiposMap(),
  ]);
  return rows[0] ? mapSolicitud(rows[0], usersMap, equiposMap) : null;
}

async function getSolicitudItemsBySolicitudIds(solicitudIds = []) {
  const agrupados = new Map();
  if (!solicitudIds.length) {
    return agrupados;
  }

  const parametros = crearParametros();
  const [rows, usersMap] = await Promise.all([
    consultar(
      `SELECT ${COLUMNAS_PRODUCTO}
       FROM solicitud_items
       WHERE solicitud_id IN (${parametros.lista(solicitudIds.map(Number))})
       ORDER BY solicitud_id ASC, id ASC`,
      parametros.valores
    ),
    loadUsersMap(),
  ]);

  for (const row of rows) {
    const id = Number(row.solicitud_id);
    if (!agrupados.has(id)) {
      agrupados.set(id, []);
    }
    agrupados.get(id).push(mapProducto(row, usersMap));
  }
  return agrupados;
}

/** Productos sueltos, de cualquier solicitud. */
async function loadSolicitudItemsByIds(itemIds = []) {
  if (!itemIds.length) {
    return [];
  }
  const parametros = crearParametros();
  const [rows, usersMap] = await Promise.all([
    consultar(
      `SELECT ${COLUMNAS_PRODUCTO}
       FROM solicitud_items
       WHERE id IN (${parametros.lista(itemIds.map(Number))})
       ORDER BY solicitud_id ASC, id ASC`,
      parametros.valores
    ),
    loadUsersMap(),
  ]);
  return rows.map((row) => mapProducto(row, usersMap));
}

async function getSolicitudItemsBySolicitudId(solicitudId) {
  const agrupados = await getSolicitudItemsBySolicitudIds([solicitudId]);
  return agrupados.get(Number(solicitudId)) || [];
}

async function loadSolicitudItemRecord(solicitudId, itemId, cliente = null) {
  const [rows, usersMap] = await Promise.all([
    consultar(
      `SELECT ${COLUMNAS_PRODUCTO}
       FROM solicitud_items
       WHERE solicitud_id = $1 AND id = $2`,
      [Number(solicitudId), Number(itemId)],
      cliente
    ),
    loadUsersMap(),
  ]);
  return rows[0] ? mapProducto(rows[0], usersMap) : null;
}

async function findMatchingSolicitudItem(solicitudId, item) {
  const existentes = await getSolicitudItemsBySolicitudId(solicitudId);
  const buscada = buildBusinessItemSignature(item);
  return existentes.find((existente) => buildBusinessItemSignature(existente) === buscada) || null;
}

async function getHistorialPageBySolicitudId(solicitudId, filters = {}) {
  const pagina = normalizeHistoryPagination(filters);
  // De lo primero a lo ultimo, como se imprime; ?orden=reciente para leerlo al
  // reves, que es como se mira en pantalla: lo que acaba de pasar, arriba.
  const orden = filters.orden === "reciente" ? "DESC" : "ASC";
  const id = Number(solicitudId);
  const [conteo, rows] = await Promise.all([
    consultar("SELECT COUNT(*) AS total FROM solicitud_historial WHERE solicitud_id = $1", [id]),
    consultar(
      `SELECT id, accion, estado_anterior, estado_nuevo, detalle, actor_id, actor_name, created_at
       FROM solicitud_historial
       WHERE solicitud_id = $1
       ORDER BY id ${orden}
       LIMIT $2 OFFSET $3`,
      [id, pagina.limit, pagina.offset]
    ),
  ]);
  const total = Number(conteo[0]?.total || 0);

  return {
    data: rows.map((row) => ({ ...row, id: Number(row.id), actor_id: Number(row.actor_id) })),
    meta: {
      total,
      page: pagina.page,
      limit: pagina.limit,
      pages: Math.ceil(total / pagina.limit),
    },
  };
}

/**
 * El chat de una solicitud. Con `fotosAparte` cada mensaje dice si tiene foto
 * pero no la trae: cinco fotos son varios megas, y sin esto habia que bajarlas
 * todas para ver el estado de un pedido desde el celular.
 */
async function getSolicitudMensajesBySolicitudId(solicitudId, { fotosAparte = false } = {}) {
  const [rows, usersMap] = await Promise.all([
    consultar(
      `SELECT id, solicitud_id, remitente_id, destinatario_id, mensaje, imagen_nombre,
              CASE WHEN COALESCE(imagen_data, '') = '' THEN 0 ELSE 1 END AS tiene_imagen,
              ${fotosAparte ? "NULL AS imagen_data" : "imagen_data"}, created_at
       FROM solicitud_mensajes
       WHERE solicitud_id = $1
       ORDER BY id ASC`,
      [Number(solicitudId)]
    ),
    loadUsersMap(),
  ]);

  return rows.map((row) => {
    const destinatarioId = idONulo(row.destinatario_id);
    return {
      id: Number(row.id),
      solicitud_id: Number(row.solicitud_id),
      remitente_id: Number(row.remitente_id),
      remitente_nombre: nombreDe(usersMap, Number(row.remitente_id)) || "Usuario",
      destinatario_id: destinatarioId,
      destinatario_nombre: nombreDe(usersMap, destinatarioId),
      mensaje: row.mensaje,
      imagen_nombre: row.imagen_nombre || null,
      imagen_data: row.imagen_data || null,
      tiene_imagen: Number(row.tiene_imagen) === 1,
      created_at: row.created_at,
    };
  });
}

/** Quita las fotos de una solicitud que ya se leyo completa. */
function sinFotos(solicitud) {
  return {
    ...solicitud,
    mensajes: (solicitud.mensajes || []).map((mensaje) => ({ ...mensaje, imagen_data: null })),
  };
}

// ── Personas ───────────────────────────────────────────────────────────────

const ORDEN_ROLES = { JEFE_FAENA: 1, SUPERVISOR: 2, ADMIN: 3, MECANICO: 4, OPERADOR: 5 };

/** Con quien se puede hablar o a quien se puede asignar: el equipo y la oficina. */
async function getContactosForSolicitud(actor, solicitud, { includeSelf = false } = {}) {
  const equipoId = isGlobalRole(getActorRole(actor)) ? solicitud.equipo_id : actor.equipo_id;
  const usuarios = await listUsers({ estado: "activos" });

  return usuarios
    .filter((usuario) => includeSelf || Number(usuario.id) !== Number(actor.id))
    .filter(
      (usuario) => Number(usuario.equipo_id) === Number(equipoId) || isGlobalRole(usuario.rol)
    )
    .sort(
      (a, b) =>
        (ORDEN_ROLES[a.rol] || 99) - (ORDEN_ROLES[b.rol] || 99) ||
        String(a.nombre).localeCompare(String(b.nombre))
    )
    .map((usuario) => ({
      id: Number(usuario.id),
      nombre: usuario.nombre,
      email: usuario.email,
      rol: usuario.rol,
      equipo_id: usuario.equipo_id,
      equipo_nombre: usuario.equipo_nombre,
    }));
}

async function exigirContacto(actor, solicitud, personaId, mensaje) {
  if (personaId === null || personaId === undefined) {
    return null;
  }
  const contactos = await getContactosForSolicitud(actor, solicitud, { includeSelf: true });
  const persona = contactos.find((contacto) => contacto.id === Number(personaId));
  if (!persona) {
    throw new HttpError(403, mensaje);
  }
  return persona;
}

function assertEncargadoAllowed(actor, solicitud, personaId) {
  return exigirContacto(
    actor,
    solicitud,
    personaId,
    "No puedes asignar ese encargado a este producto"
  );
}

function assertSenderAllowed(actor, solicitud, personaId) {
  return exigirContacto(
    actor,
    solicitud,
    personaId,
    "No puedes asignar ese remitente a este producto"
  );
}

function assertReceiverAllowed(actor, solicitud, personaId) {
  return exigirContacto(
    actor,
    solicitud,
    personaId,
    "No puedes asignar ese receptor a este producto"
  );
}

// ── Detalle ────────────────────────────────────────────────────────────────

async function getSolicitudById(solicitudId, actor = null, opciones = {}) {
  const solicitud = await loadSolicitudRecord(solicitudId);
  if (!solicitud) {
    return null;
  }
  if (actor) {
    assertSolicitudVisible(actor, solicitud);
  }

  const [items, historial, mensajes] = await Promise.all([
    getSolicitudItemsBySolicitudId(solicitudId),
    getHistorialPageBySolicitudId(solicitudId),
    getSolicitudMensajesBySolicitudId(solicitudId, opciones),
  ]);

  return {
    ...solicitud,
    items,
    historial: historial.data,
    historial_meta: historial.meta,
    mensajes,
    ...resumenDeProductos(items),
  };
}

/** La solicitud, si existe y esta persona puede verla. Sin sus productos ni el chat. */
async function exigirSolicitud(actor, solicitudId) {
  const solicitud = await loadSolicitudRecord(solicitudId);
  if (!solicitud) {
    throw new HttpError(404, "Esa solicitud ya no existe.");
  }
  assertSolicitudVisible(actor, solicitud);
  return solicitud;
}

/**
 * Si en el ultimo dia esta persona ya dejo ese mismo mensaje o nota. Se pregunta
 * solo en los reenvios: con mala señal el primero pudo llegar sin que el telefono
 * se enterara.
 */
async function yaHabiaLlegado(actor, solicitudId, { mensaje, imagen_data: imagen, comentario }) {
  await exigirSolicitud(actor, solicitudId);
  const parametros = crearParametros();
  const base = `solicitud_id = ${parametros.agregar(Number(solicitudId))}
    AND ${dialecto.diasDesde("created_at")} = 0`;
  const autor = parametros.agregar(Number(actor.id));
  if (comentario) {
    const notas = await consultar(
      `SELECT detalle FROM solicitud_historial
       WHERE ${base} AND actor_id = ${autor} AND accion = 'COMENTARIO_PROCESO'`,
      parametros.valores
    );
    // El detalle guarda "Administrador en Pendiente: lo que escribio".
    const escrito = (detalle) => detalle.slice(detalle.indexOf(": ") + 2);
    return notas.some(({ detalle }) => escrito(detalle) === String(comentario).trim());
  }
  const iguales = await consultar(
    `SELECT id FROM solicitud_mensajes
     WHERE ${base} AND remitente_id = ${autor}
       AND COALESCE(mensaje, '') = ${parametros.agregar(String(mensaje || "").trim())}
       AND COALESCE(imagen_data, '') = ${parametros.agregar(String(imagen || "").trim())}
     LIMIT 1`,
    parametros.valores
  );
  return iguales.length > 0;
}

async function getSolicitudDetail(actor, solicitudId, opciones = {}) {
  const solicitud = await getSolicitudById(solicitudId, actor, opciones);
  if (!solicitud) {
    throw new HttpError(404, "Esa solicitud ya no existe.");
  }
  return { ...solicitud, contactos: await getContactosForSolicitud(actor, solicitud) };
}

/** Una foto del chat. */
async function getImagenDeMensaje(actor, solicitudId, mensajeId) {
  await exigirSolicitud(actor, solicitudId);
  const [mensaje] = await consultar(
    `SELECT imagen_nombre, imagen_data
     FROM solicitud_mensajes
     WHERE id = $1 AND solicitud_id = $2`,
    [Number(mensajeId), Number(solicitudId)]
  );
  if (!mensaje?.imagen_data) {
    throw new HttpError(404, "Esa foto ya no está.");
  }
  return { imagen_nombre: mensaje.imagen_nombre || null, imagen_data: mensaje.imagen_data };
}

async function getSolicitudHistory(actor, solicitudId, filters = {}) {
  await exigirSolicitud(actor, solicitudId);
  return getHistorialPageBySolicitudId(solicitudId, filters);
}

async function exportSolicitudHistoryPdf(actor, solicitudId) {
  const solicitud = await exigirSolicitud(actor, solicitudId);
  const historial = [];
  let page = 1;
  let pages = 1;
  do {
    const pagina = await getHistorialPageBySolicitudId(solicitudId, { page, limit: 50 });
    historial.push(...pagina.data);
    pages = pagina.meta.pages || 1;
    page += 1;
  } while (page <= pages);

  return {
    buffer: buildHistoryPdf({ solicitud, historial, generatedAt: new Date().toISOString() }),
    filename: `solicitud-${Number(solicitudId)}-historial.pdf`,
  };
}

// ── Bandeja ────────────────────────────────────────────────────────────────

async function contarMensajes(solicitudIds) {
  const parametros = crearParametros();
  const rows = await consultar(
    `SELECT solicitud_id, COUNT(*) AS total
     FROM solicitud_mensajes
     WHERE solicitud_id IN (${parametros.lista(solicitudIds)})
     GROUP BY solicitud_id`,
    parametros.valores
  );
  return new Map(rows.map((row) => [Number(row.solicitud_id), Number(row.total)]));
}

async function listSolicitudes(actor, filters = {}) {
  const { where, parametros, filtro } = await construirFiltro(actor, filters);
  const limit = Math.min(100, Math.max(10, Number(filters.limit) || 50));
  const page = Math.max(1, Number(filters.page) || 1);
  const dias = dialecto.diasDesde("COALESCE(s.updated_at, s.created_at)");

  const [conteo] = await consultar(
    `SELECT COUNT(*) AS total FROM solicitudes s ${where}`,
    parametros.valores
  );
  const total = Number(conteo?.total || 0);

  // Las detenidas se miran de la que lleva mas tiempo quieta a la que menos.
  const orden =
    filtro.bandeja === "detenidas" ? "COALESCE(s.updated_at, s.created_at) ASC, s.id ASC" : "s.id DESC";
  const rows = await consultar(
    `SELECT ${COLUMNAS_SOLICITUD}, ${dias} AS dias_sin_movimiento
     FROM solicitudes s
     ${where}
     ORDER BY ${orden}
     LIMIT $${parametros.valores.length + 1} OFFSET $${parametros.valores.length + 2}`,
    [...parametros.valores, limit, (page - 1) * limit]
  );

  const pages = Math.ceil(total / limit);
  if (!rows.length) {
    return { data: [], total, page, pages };
  }

  const ids = rows.map((row) => Number(row.id));
  const [usersMap, equiposMap, productos, mensajes] = await Promise.all([
    loadUsersMap(),
    loadEquiposMap(),
    getSolicitudItemsBySolicitudIds(ids),
    contarMensajes(ids),
  ]);

  const data = rows.map((row) => {
    const id = Number(row.id);
    return {
      ...mapSolicitud(row, usersMap, equiposMap),
      ...resumenDeProductos(productos.get(id) || [], row),
      total_mensajes: mensajes.get(id) || 0,
    };
  });
  return { data, total, page, pages };
}

/** Lo justo para el buscador general. El numero exacto va primero. */
async function buscarSolicitudes(actor, filters = {}, limite = 6) {
  const { where, parametros, filtro } = await construirFiltro(actor, filters);
  const numero = Number((filtro.texto.match(/^#?(\d{1,9})$/) || [])[1] || 0);
  const exacto = parametros.agregar(numero);
  const tope = parametros.agregar(limite);
  const [rows, usersMap, equiposMap] = await Promise.all([
    consultar(
      `SELECT s.id, s.estado, s.equipo, s.equipo_id, s.repuesto, s.solicitante_id
       FROM solicitudes s
       ${where}
       ORDER BY CASE WHEN s.id = ${exacto} THEN 0 ELSE 1 END, s.id DESC
       LIMIT ${tope}`,
      parametros.valores
    ),
    loadUsersMap(),
    loadEquiposMap(),
  ]);
  return rows.map((row) => ({
    id: Number(row.id),
    estado: row.estado,
    producto: actualizarResumenGuardado(row.repuesto) || "Solicitud",
    equipo: equiposMap.get(idONulo(row.equipo_id)) || row.equipo || "Sin equipo",
    solicitante: nombreDe(usersMap, Number(row.solicitante_id)),
  }));
}

async function listSolicitudesForExport(actor, filters = {}) {
  const filas = [];
  let page = 1;
  let pages = 1;
  do {
    const resultado = await listSolicitudes(actor, { ...filters, limit: 100, page });
    filas.push(...resultado.data);
    pages = resultado.pages || 1;
    page += 1;
  } while (page <= pages);

  const productos = await getSolicitudItemsBySolicitudIds(filas.map((fila) => fila.id));
  return filas.map((fila) => ({
    id: fila.id,
    equipo: fila.nombre_equipo || "Sin equipo",
    repuesto: fila.resumen_items || fila.repuesto || "",
    cantidad: fila.total_unidades || fila.cantidad || 0,
    total_items: fila.total_items || 0,
    estado: fila.estado,
    solicitante: fila.solicitante_name || "Usuario",
    created_at: fila.created_at,
    reviewed_at: fila.reviewed_at,
    dispatched_at: fila.dispatched_at,
    received_at: fila.received_at,
    updated_at: fila.updated_at,
    comentario: fila.comentario,
    items: productos.get(fila.id) || [],
  }));
}

/**
 * Productos sin gestionar de solicitudes abiertas. Ninguna pantalla lo usa: es
 * para las pestañas del portal anterior que sigan abiertas al publicar este. Se
 * puede borrar, con su ruta, unas semanas despues (ver PENDIENTES.md).
 */
async function listPendingItems(actor, filters = {}) {
  const p = crearParametros();
  const condiciones = [
    `si.estado_item = ${p.agregar(SOLICITUD_ITEM_STATUS.POR_GESTIONAR)}`,
    `s.estado NOT IN (${p.lista([SOLICITUD_STATUS.ENTREGADO, SOLICITUD_STATUS.RECHAZADO])})`,
    ...condicionesDeAlcance(actor, filters, p, "s"),
  ];
  const [filas, usuarios, equipos] = await Promise.all([
    consultar(
      `SELECT si.id AS item_id, si.solicitud_id, si.nombre_item, si.cantidad, si.unidad_medida,
              si.codigo_referencia, si.comentario, si.usuario_final,
              s.equipo AS solicitud_equipo, s.equipo_id, s.estado AS solicitud_estado,
              s.solicitante_id
       FROM solicitud_items si
       INNER JOIN solicitudes s ON s.id = si.solicitud_id
       WHERE ${condiciones.join(" AND ")}
       ORDER BY s.id ASC, si.id ASC`,
      p.valores
    ),
    loadUsersMap(),
    loadEquiposMap(),
  ]);
  return filas.map((fila) => ({
    ...fila,
    item_id: Number(fila.item_id),
    solicitud_id: Number(fila.solicitud_id),
    cantidad: Number(fila.cantidad),
    solicitud_equipo: equipos.get(Number(fila.equipo_id)) || fila.solicitud_equipo || null,
    solicitante_nombre: nombreDe(usuarios, Number(fila.solicitante_id)) || "Usuario",
  }));
}

// ── Contadores ─────────────────────────────────────────────────────────────

const BANDEJAS_CONTADAS = ["activas", "pendientes", "gestion", "despacho", "detenidas", "cerradas"];

/**
 * Cuantas solicitudes hay en cada bandeja, con los mismos filtros de equipo,
 * fechas y texto que la lista.
 *
 * `marca` cambia cada vez que algo se mueve (una solicitud, un producto, un
 * mensaje). La pantalla la compara para saber si tiene que recargar la lista
 * sin pedirla entera cada vez.
 */
async function contarBandejas(actor, filters = {}) {
  const { where, parametros } = await construirFiltro(actor, filters, { ignorarBandeja: true });
  const columnas = BANDEJAS_CONTADAS.map(
    (nombre) =>
      `SUM(CASE WHEN ${condicionBandeja(nombre, parametros)} THEN 1 ELSE 0 END) AS ${nombre}`
  );

  const alcance = crearParametros();
  const condicionesAlcance = condicionesDeAlcance(actor, filters, alcance, "s");
  const whereAlcance = condicionesAlcance.length ? `WHERE ${condicionesAlcance.join(" AND ")}` : "";

  const [[conteo], [solicitudes], [mensajes]] = await Promise.all([
    consultar(`SELECT ${columnas.join(", ")} FROM solicitudes s ${where}`, parametros.valores),
    consultar(
      `SELECT COUNT(*) AS total, MAX(COALESCE(s.updated_at, s.created_at)) AS ultima
       FROM solicitudes s ${whereAlcance}`,
      alcance.valores
    ),
    consultar(
      `SELECT MAX(sm.id) AS ultimo
       FROM solicitud_mensajes sm
       INNER JOIN solicitudes s ON s.id = sm.solicitud_id ${whereAlcance}`,
      alcance.valores
    ),
  ]);

  const ultima = solicitudes?.ultima ? new Date(solicitudes.ultima).getTime() : 0;
  return {
    bandejas: Object.fromEntries(
      BANDEJAS_CONTADAS.map((nombre) => [nombre, Number(conteo?.[nombre] || 0)])
    ),
    dias_sin_movimiento: DIAS_SIN_MOVIMIENTO,
    marca: [solicitudes?.total || 0, ultima, mensajes?.ultimo || 0].join("-"),
  };
}

module.exports = {
  assertEncargadoAllowed,
  assertReceiverAllowed,
  assertSenderAllowed,
  buscarSolicitudes,
  condicionesDeAlcance,
  contarBandejas,
  exigirSolicitud,
  exportSolicitudHistoryPdf,
  findMatchingSolicitudItem,
  getContactosForSolicitud,
  getImagenDeMensaje,
  getSolicitudById,
  getSolicitudDetail,
  getSolicitudHistory,
  getSolicitudItemsBySolicitudId,
  listPendingItems,
  listSolicitudes,
  listSolicitudesForExport,
  loadSolicitudItemRecord,
  loadSolicitudItemsByIds,
  loadSolicitudRecord,
  sinFotos,
  yaHabiaLlegado,
};
