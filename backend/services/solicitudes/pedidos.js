// La solicitud entera: crearla, cambiarla, dejarle una nota y eliminarla.

const { get } = require("../../db/database");
const { consultar, crearParametros, enTransaccion } = require("../../db/consulta");
const { isGlobalRole, requireTeamAssigned } = require("../../middleware/roles");
const { SOLICITUD_STATUS, canTransition } = require("../../config/solicitudFlow");
const { SOLICITUD_ITEM_STATUS } = require("../../config/solicitudItemFlow");
const { HttpError } = require("../../utils/httpError");
const { verificarNoPisar } = require("../../utils/concurrencia");
const {
  contarProductos,
  detalleSolicitudActualizada,
  etiquetaEstadoSolicitud,
} = require("../../utils/textosSolicitud");
const {
  VALID_STATUS,
  assertSolicitudVisible,
  buildSolicitudSummary,
  getActorRole,
  getRoleLabel,
  getSolicitudStatusLabel,
  normalizeClientRequestId,
  normalizeItems,
} = require("./reglas");
const { notifySolicitudCreatedForActor, notifySolicitudStatusForActor } = require("./avisos");
const { exigirSolicitud, getSolicitudById, loadSolicitudRecord } = require("./lectura");
const { prepararProductos } = require("./productos");
const {
  buscarReenvio,
  columnasDeEstado,
  esReenvioSimultaneo,
  insertarProducto,
  nombreDeActor,
  registrarHistorial,
  reservarSolicitud,
} = require("./guardado");

const { EN_DESPACHO, ENTREGADO, PENDIENTE, RECHAZADO } = SOLICITUD_STATUS;

async function exigirEquipo(equipoId) {
  const equipo = await get("SELECT id, nombre_equipo FROM equipos WHERE id = ?", [Number(equipoId)]);
  if (!equipo) {
    throw new HttpError(400, "Ese equipo no existe.");
  }
  return { id: Number(equipo.id), nombre: equipo.nombre_equipo };
}

/** Faena pide para su equipo; la oficina elige para cual. */
async function equipoParaPedir(actor, payload) {
  if (!isGlobalRole(getActorRole(actor))) {
    requireTeamAssigned(actor);
    return exigirEquipo(actor.equipo_id);
  }
  const elegido = Number(payload.equipo_id || payload.equipoId || 0);
  if (!elegido) {
    throw new HttpError(400, "Elige el equipo.");
  }
  return exigirEquipo(elegido);
}

// ── Crear ──────────────────────────────────────────────────────────────────

async function pedidoYaRecibido(actor, clientRequestId) {
  const anterior = await buscarReenvio("solicitudes", "id, solicitante_id", clientRequestId);
  if (!anterior) {
    return null;
  }
  if (Number(anterior.solicitante_id) !== Number(actor.id)) {
    throw new HttpError(409, "client_request_id ya fue utilizado por otra solicitud");
  }
  console.warn(`[FMN] Solicitud repetida evitada, client_request_id=${clientRequestId}`);
  return getSolicitudById(Number(anterior.id), actor);
}

async function createSolicitud(actor, payload) {
  const clientRequestId = normalizeClientRequestId(payload);
  const equipo = await equipoParaPedir(actor, payload);
  const items = await prepararProductos(actor, normalizeItems(payload), {
    equipo_id: equipo.id,
    equipo: equipo.nombre,
  });
  const resumen = buildSolicitudSummary(items);
  const comentario = payload.comentario ? String(payload.comentario).trim() : null;

  const anterior = await pedidoYaRecibido(actor, clientRequestId);
  if (anterior) {
    return anterior;
  }

  let solicitudId;
  try {
    solicitudId = await enTransaccion(async (cliente) => {
      const [fila] = await consultar(
        `INSERT INTO solicitudes
           (solicitante_id, client_request_id, equipo, equipo_id, repuesto, cantidad, comentario,
            estado, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP)
         RETURNING id`,
        [
          Number(actor.id),
          clientRequestId,
          payload.equipo ? String(payload.equipo) : equipo.nombre,
          equipo.id,
          resumen.repuestoResumen,
          resumen.cantidadResumen,
          comentario,
          PENDIENTE,
        ],
        cliente
      );
      const id = Number(fila.id);
      for (const item of items) {
        await insertarProducto(cliente, id, item);
      }
      await registrarHistorial(cliente, {
        solicitudId: id,
        accion: "CREADA",
        anterior: null,
        nuevo: PENDIENTE,
        detalle: comentario || `Solicitud creada con ${contarProductos(resumen.totalItems)}`,
        actor,
      });
      return id;
    });
  } catch (error) {
    const repetida =
      esReenvioSimultaneo(error, "solicitudes") && (await pedidoYaRecibido(actor, clientRequestId));
    if (repetida) {
      return repetida;
    }
    throw error;
  }

  const creada = await getSolicitudById(solicitudId, actor);
  await notifySolicitudCreatedForActor(actor, creada);
  return creada;
}

// ── Cambiar ────────────────────────────────────────────────────────────────

/** Lo que faena no puede cambiar de una solicitud. La oficina puede todo. */
function revisarPermisosDeFaena(solicitud, payload, { cambiaProductos, estadoPedido }) {
  const pendiente = solicitud.estado === PENDIENTE;
  if (cambiaProductos && !pendiente) {
    throw new HttpError(409, "Solo puedes cambiar lo pedido mientras está pendiente.");
  }
  if ([payload.equipo, payload.equipo_id, payload.equipoId].some((valor) => valor !== undefined)) {
    throw new HttpError(403, "No puedes pasar la solicitud a otro equipo.");
  }
  if (estadoPedido && estadoPedido !== ENTREGADO) {
    throw new HttpError(403, "Solo puedes confirmar que llegó.");
  }
  if (estadoPedido === ENTREGADO && ![EN_DESPACHO, ENTREGADO].includes(solicitud.estado)) {
    throw new HttpError(409, "Podrás confirmar que llegó cuando esté en despacho.");
  }
  if (payload.comentario !== undefined && !pendiente && estadoPedido !== ENTREGADO) {
    throw new HttpError(409, "Solo puedes cambiar el comentario mientras está pendiente.");
  }
}

/** Reabrir una rechazada no puede borrar en silencio lo que ya se habia avanzado. */
async function exigirSinAvance(cliente, solicitudId) {
  const [{ total }] = await consultar(
    "SELECT COUNT(*) AS total FROM solicitud_items WHERE solicitud_id = $1 AND estado_item <> $2",
    [Number(solicitudId), SOLICITUD_ITEM_STATUS.POR_GESTIONAR],
    cliente
  );
  if (Number(total) > 0) {
    throw new HttpError(
      409,
      `No se puede reabrir la solicitud: ${total} producto(s) tienen avance registrado. Corrige los estados de los productos antes de reabrir.`
    );
  }
}

// Al despachar o entregar la solicitud entera, sus productos la siguen. Los que
// se cerraron sin comprar quedan como estaban, y despachar no devuelve lo que ya
// llego.
const ARRASTRE = {
  [EN_DESPACHO]: {
    estado: SOLICITUD_ITEM_STATUS.ENVIADO,
    respetar: [
      SOLICITUD_ITEM_STATUS.ENTREGADO,
      SOLICITUD_ITEM_STATUS.NO_APLICA,
      SOLICITUD_ITEM_STATUS.RESUELTO_FAENA,
    ],
    personas: ["enviado_por_id"],
    detalle: "Toda la solicitud y sus productos se marcaron como en despacho",
  },
  [ENTREGADO]: {
    estado: SOLICITUD_ITEM_STATUS.ENTREGADO,
    respetar: [SOLICITUD_ITEM_STATUS.NO_APLICA, SOLICITUD_ITEM_STATUS.RESUELTO_FAENA],
    personas: ["enviado_por_id", "recepcionado_por_id"],
    detalle: "Toda la solicitud y sus productos se marcaron como entregados",
  },
};

async function arrastrarProductos(cliente, solicitudId, { estado, respetar, personas }, actorId) {
  const p = crearParametros();
  const columnas = [
    `estado_item = ${p.agregar(estado)}`,
    ...personas.map((columna) => `${columna} = COALESCE(${columna}, ${p.agregar(actorId)})`),
    "updated_at = CURRENT_TIMESTAMP",
  ];
  await consultar(
    `UPDATE solicitud_items
     SET ${columnas.join(", ")}
     WHERE solicitud_id = ${p.agregar(Number(solicitudId))}
       AND estado_item NOT IN (${p.lista(respetar)})`,
    p.valores,
    cliente
  );
}

async function updateSolicitud(actor, solicitudId, payload) {
  const actual = await loadSolicitudRecord(solicitudId);
  if (!actual) {
    throw new HttpError(404, "Esa solicitud ya no existe.");
  }
  assertSolicitudVisible(actor, actual);

  const esOficina = isGlobalRole(getActorRole(actor));
  const cambiaProductos =
    Array.isArray(payload.items) ||
    [payload.repuesto, payload.cantidad, payload.nombre_item].some((valor) => valor !== undefined);
  if (!esOficina) {
    revisarPermisosDeFaena(actual, payload, {
      cambiaProductos,
      estadoPedido: payload.estado ? String(payload.estado).trim().toUpperCase() : null,
    });
  }

  const traeComentario = payload.comentario !== undefined;
  const comentario = {
    anterior: String(actual.comentario ?? "").trim(),
    nuevo: String(payload.comentario ?? "").trim(),
  };
  // Mismo resguardo que el detalle de un producto (utils/concurrencia): si otra
  // persona cambio el comentario general mientras esta pantalla estaba abierta,
  // no se pisa. Sin `comentario_visto` (scripts, acciones encoladas sin
  // conexion) se guarda como siempre.
  if (traeComentario) {
    verificarNoPisar({
      campo: "comentario",
      etiqueta: "el comentario general",
      visto: payload.comentario_visto,
      almacenado: actual.comentario,
      nuevo: comentario.nuevo,
    });
  }

  const p = crearParametros();
  const columnas = [];

  let items = null;
  if (cambiaProductos) {
    items = await prepararProductos(actor, normalizeItems(payload), actual, {
      conservarEstado: true,
    });
    const resumen = buildSolicitudSummary(items);
    columnas.push(
      `repuesto = ${p.agregar(resumen.repuestoResumen)}`,
      `cantidad = ${p.agregar(resumen.cantidadResumen)}`
    );
  }

  if (traeComentario) {
    columnas.push(`comentario = ${p.agregar(comentario.nuevo || null)}`);
  }

  // Si viene el equipo elegido, su nombre manda sobre el que venga escrito:
  // poner la misma columna dos veces lo rechaza PostgreSQL.
  let equipo = null;
  if (payload.equipo_id !== undefined || payload.equipoId !== undefined) {
    const equipoId = Number(payload.equipo_id || payload.equipoId || 0);
    if (!equipoId) {
      throw new HttpError(400, "equipo_id inválido");
    }
    equipo = await exigirEquipo(equipoId);
    columnas.push(
      `equipo_id = ${p.agregar(equipo.id)}`,
      `equipo = ${p.agregar(equipo.nombre || null)}`
    );
  } else if (payload.equipo !== undefined) {
    columnas.push(`equipo = ${p.agregar(payload.equipo ? String(payload.equipo) : null)}`);
  }

  let estado = actual.estado;
  if (payload.estado !== undefined) {
    estado = String(payload.estado).trim().toUpperCase();
    if (!VALID_STATUS.has(estado)) {
      throw new HttpError(400, "Estado inválido");
    }
    if (!esOficina && !canTransition(actual.estado, estado)) {
      throw new HttpError(
        409,
        `Transición no permitida: ${etiquetaEstadoSolicitud(actual.estado)} → ${etiquetaEstadoSolicitud(estado)}`
      );
    }
    columnas.push(`estado = ${p.agregar(estado)}`);
  }
  const cambiaEstado = estado !== actual.estado;
  const arrastre = cambiaEstado ? ARRASTRE[estado] : null;
  if (cambiaEstado) {
    columnas.push(...columnasDeEstado(estado, Number(actor.id), p));
  }

  if (!columnas.length) {
    throw new HttpError(400, "No hay cambios que guardar.");
  }

  await enTransaccion(async (cliente) => {
    const estadoAhora = await reservarSolicitud(cliente, solicitudId);
    // Lo que se reviso arriba valia para el estado que tenia.
    if (estadoAhora !== actual.estado && (cambiaProductos || payload.estado !== undefined)) {
      throw new HttpError(
        409,
        "Otra persona acaba de cambiar esta solicitud. Revísala y vuelve a intentarlo."
      );
    }
    if (actual.estado === RECHAZADO && estado === PENDIENTE) {
      await exigirSinAvance(cliente, solicitudId);
    }

    await consultar(
      `UPDATE solicitudes
       SET ${columnas.join(", ")}, updated_at = CURRENT_TIMESTAMP
       WHERE id = ${p.agregar(Number(solicitudId))}`,
      p.valores,
      cliente
    );

    if (items) {
      await consultar(
        "DELETE FROM solicitud_items WHERE solicitud_id = $1",
        [Number(solicitudId)],
        cliente
      );
      for (const item of items) {
        await insertarProducto(cliente, solicitudId, item);
      }
    }
    if (arrastre) {
      await arrastrarProductos(cliente, solicitudId, arrastre, Number(actor.id));
    }

    await registrarHistorial(cliente, {
      solicitudId,
      accion: cambiaEstado ? "ESTADO_ACTUALIZADO" : "SOLICITUD_ACTUALIZADA",
      anterior: actual.estado,
      nuevo: estado,
      detalle: detalleSolicitudActualizada({
        detalleMasivo: arrastre?.detalle || null,
        estado: { anterior: actual.estado, nuevo: estado },
        productosActualizados: Boolean(items),
        comentario: traeComentario ? comentario : null,
      }),
      actor,
    });

    if (equipo && equipo.id !== Number(actual.equipo_id || 0)) {
      await consultar(
        "UPDATE notificaciones SET equipo_id = $1 WHERE referencia_id = $2 AND tipo LIKE 'SOLICITUD_%'",
        [equipo.id, Number(solicitudId)],
        cliente
      );
    }
  });

  const cambiada = await getSolicitudById(solicitudId, actor);
  if (cambiaEstado) {
    await notifySolicitudStatusForActor(actor, cambiada);
  }
  return cambiada;
}

// ── Nota y eliminar ────────────────────────────────────────────────────────

async function addSolicitudProcessComment(actor, solicitudId, payload = {}) {
  const solicitud = await exigirSolicitud(actor, solicitudId);
  const comentario = String(payload.comentario || "").trim();
  if (!comentario) {
    throw new HttpError(400, "Escribe la nota.");
  }

  const detalle = `${getRoleLabel(getActorRole(actor))} en ${getSolicitudStatusLabel(solicitud.estado)}: ${comentario}`;
  const nota = await registrarHistorial(null, {
    solicitudId,
    accion: "COMENTARIO_PROCESO",
    anterior: solicitud.estado,
    detalle,
    actor,
  });

  return {
    id: Number(nota.id),
    solicitud_id: Number(solicitudId),
    accion: "COMENTARIO_PROCESO",
    estado: solicitud.estado,
    detalle,
    actor_id: Number(actor.id),
    actor_name: nombreDeActor(actor),
    created_at: nota.created_at,
    solicitud: await getSolicitudById(solicitudId, actor),
  };
}

async function deleteSolicitud(actor, solicitudId) {
  await exigirSolicitud(actor, solicitudId);
  const id = Number(solicitudId);

  await enTransaccion(async (cliente) => {
    await reservarSolicitud(cliente, id);
    // Sus avisos tambien: llevarian a una solicitud que ya no existe.
    await consultar(
      "DELETE FROM notificaciones WHERE referencia_id = $1 AND tipo LIKE 'SOLICITUD_%'",
      [id],
      cliente
    );
    for (const tabla of ["solicitud_mensajes", "solicitud_items", "solicitud_historial"]) {
      await consultar(`DELETE FROM ${tabla} WHERE solicitud_id = $1`, [id], cliente);
    }
    await consultar("DELETE FROM solicitudes WHERE id = $1", [id], cliente);
  });

  return { id, deleted_by: nombreDeActor(actor), deleted_at: new Date().toISOString() };
}

module.exports = {
  addSolicitudProcessComment,
  createSolicitud,
  deleteSolicitud,
  updateSolicitud,
};
