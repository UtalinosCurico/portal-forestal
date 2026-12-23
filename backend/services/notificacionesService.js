const EventEmitter = require("events");
const { consultar, crearParametros, dialecto } = require("../db/consulta");
const { isGlobalRole, requireTeamAssigned } = require("../middleware/roles");
const { HttpError } = require("../utils/httpError");
const { ROLES } = require("../config/appRoles");
const { loadEquiposMap } = require("./operationalPgStore");
const pushService = require("./pushService");
const empresasService = require("./empresasService");
const { etiquetaEstadoProducto, etiquetaEstadoSolicitud } = require("../utils/textosSolicitud");

const notificationBus = new EventEmitter();
notificationBus.setMaxListeners(100);

// En Vercel la funcion se congela apenas responde: el aviso al telefono que no
// alcanzo a salir no sale nunca. Por eso se espera, pero sin que un proveedor
// lento deje a la persona mirando la pantalla.
const ESPERA_PUSH_MS = 2500;

async function dispatchPushNotifications(notifications) {
  let reloj;
  const tope = new Promise((resolver) => {
    reloj = setTimeout(resolver, ESPERA_PUSH_MS);
  });
  const envios = Promise.allSettled(
    [notifications]
      .flat()
      .filter(Boolean)
      .map((notification) => pushService.sendPushForNotification(notification))
  );
  await Promise.race([envios, tope]);
  clearTimeout(reloj);
}

function getActorRole(actor) {
  return actor.rol || actor.role;
}

function toBooleanFlag(value) {
  if (value === undefined || value === null || value === "") {
    return false;
  }
  return ["1", "true", "si", "yes"].includes(String(value).trim().toLowerCase());
}

function normalizeLimit(value, fallback = 30) {
  const limit = Number(value || fallback);
  if (!Number.isInteger(limit) || limit <= 0) {
    return fallback;
  }
  return Math.min(limit, 100);
}

const MANAGEMENT_NOTIFICATION_ROLES = [ROLES.ADMIN, ROLES.SUPERVISOR];

const REQUESTER_STATUS_LABELS = {
  EN_REVISION: "está en gestión",
  APROBADO: "fue aprobada",
  EN_DESPACHO: "va en camino",
  ENTREGADO: "fue entregada",
  RECHAZADO: "fue rechazada",
};

function buildSolicitudNotificationMessage({ equipoNombre, repuesto, cantidad }) {
  const messageParts = [
    equipoNombre ? `Equipo: ${equipoNombre}` : null,
    repuesto ? `Repuesto: ${repuesto}` : null,
    Number.isFinite(Number(cantidad)) ? `Cantidad: ${cantidad}` : null,
  ].filter(Boolean);

  return messageParts.length ? messageParts.join(" | ") : "Se registró una nueva solicitud";
}

function buildSolicitudItemMessage({ equipoNombre, itemNombre, accion, estadoItem }) {
  const parts = [
    equipoNombre ? `Equipo: ${equipoNombre}` : null,
    itemNombre ? `Item: ${itemNombre}` : null,
    accion ? `Acción: ${accion}` : null,
    estadoItem ? `Estado: ${etiquetaEstadoProducto(estadoItem)}` : null,
  ].filter(Boolean);

  return parts.join(" | ") || "Hubo cambios en un producto de la solicitud";
}

// Minutos durante los cuales varios cambios sobre la MISMA solicitud se
// resumen en un solo aviso, en vez de generar uno por producto.
//
// Un trabajador arma su pedido agregando los productos de a uno, asi que una
// sola solicitud disparaba una tanda de avisos identicos ("Cambio en producto
// de solicitud") separados por segundos. Media hora cubre de sobra ese armado
// sin tapar un cambio hecho mas tarde, que si merece aviso propio.
const VENTANA_AGRUPACION_ITEMS_MINUTOS = 30;

function buildSolicitudItemGroupedMessage({ equipoNombre, cantidadCambios }) {
  const equipo = equipoNombre ? `Equipo: ${equipoNombre} | ` : "";
  return `${equipo}${cantidadCambios} cambios en los productos de esta solicitud`;
}

function buildSolicitudStatusMessage({ equipoNombre, repuesto, estado }) {
  const parts = [
    equipoNombre ? `Equipo: ${equipoNombre}` : null,
    repuesto ? `Repuesto: ${repuesto}` : null,
    estado ? `Estado: ${etiquetaEstadoSolicitud(estado)}` : null,
  ].filter(Boolean);

  return parts.join(" | ") || "La solicitud cambio de estado";
}

function buildSolicitudStatusTitle({ estado, audience }) {
  if (audience === "management") {
    if (estado === "ENTREGADO") {
      return "Recepción confirmada en solicitud";
    }
    return "Actualización desde faena";
  }

  return REQUESTER_STATUS_LABELS[estado]
    ? `Tu solicitud ${REQUESTER_STATUS_LABELS[estado]}`
    : "Actualización de solicitud";
}

async function insertNotificationsForRoles(basePayload, roles = []) {
  const notifications = [];

  for (const role of roles) {
    notifications.push(
      await insertNotification({
        ...basePayload,
        rolDestino: role,
      })
    );
  }

  return notifications.filter(Boolean);
}

const COLUMNAS = `id, tipo, titulo, mensaje, rol_destino, usuario_destino_id, equipo_id,
  referencia_id, leida, created_at, read_at`;

const idONulo = (valor) => (valor === null || valor === undefined ? null : Number(valor));

/** Los equipos viven en otra base que los avisos, asi que el nombre se pone aca. */
async function conEquipo(filas) {
  const equipos = await loadEquiposMap();
  return filas.map((fila) => ({
    ...fila,
    id: Number(fila.id),
    usuario_destino_id: idONulo(fila.usuario_destino_id),
    equipo_id: idONulo(fila.equipo_id),
    nombre_equipo: equipos.get(Number(fila.equipo_id)) || null,
    referencia_id: idONulo(fila.referencia_id),
    leida: Boolean(fila.leida),
  }));
}

async function insertNotification({
  tipo,
  titulo,
  mensaje,
  rolDestino = null,
  usuarioDestinoId = null,
  equipoId = null,
  referenciaId = null,
}) {
  const filas = await consultar(
    `INSERT INTO notificaciones
       (tipo, titulo, mensaje, rol_destino, usuario_destino_id, equipo_id, referencia_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${COLUMNAS}`,
    [tipo, titulo, mensaje, rolDestino, usuarioDestinoId, equipoId, referenciaId]
  );
  const [notification] = await conEquipo(filas);

  if (notification) {
    notificationBus.emit("notification", notification);
  }

  return notification;
}

/** Las condiciones de los avisos que ve una persona. Junta sus valores en `p`. */
function condicionesDeVisibilidad(actor, p, filters = {}) {
  const role = getActorRole(actor);
  const condiciones = [
    `(n.rol_destino = ${p.agregar(role)} OR n.usuario_destino_id = ${p.agregar(Number(actor.id))}
      OR (n.rol_destino IS NULL AND n.usuario_destino_id IS NULL))`,
  ];

  if (!isGlobalRole(role)) {
    requireTeamAssigned(actor);
    condiciones.push(`(n.equipo_id IS NULL OR n.equipo_id = ${p.agregar(Number(actor.equipo_id))})`);
  }

  // Los avisos sin equipo (novedades del portal, por ejemplo) valen para las
  // dos empresas; los que si tienen equipo se quedan en la suya.
  empresasService.pushEmpresaCondition(condiciones, {
    actor,
    filters,
    alias: "n",
    incluirSinEquipo: true,
    push: (valor) => p.agregar(valor),
  });
  return condiciones;
}

function canActorReceiveNotification(actor, notification, filters = {}) {
  const role = getActorRole(actor);
  const roleMatches = notification.rol_destino === role;
  const directUserMatches = Number(notification.usuario_destino_id) === Number(actor.id);
  const globalNotification =
    notification.rol_destino === null && notification.usuario_destino_id === null;

  if (!(roleMatches || directUserMatches || globalNotification)) {
    return false;
  }

  if (!isGlobalRole(role)) {
    requireTeamAssigned(actor);
    if (notification.equipo_id && Number(notification.equipo_id) !== Number(actor.equipo_id)) {
      return false;
    }
  }

  // Los avisos sin equipo valen para las dos empresas; el resto se queda en la suya.
  const equipoIds = empresasService.resolveEmpresaEquipoIds(actor, filters);
  if (equipoIds && notification.equipo_id) {
    return equipoIds.includes(Number(notification.equipo_id));
  }

  return true;
}

function subscribeToNotifications(actor, listener, filters = {}) {
  const handler = (notification) => {
    try {
      if (canActorReceiveNotification(actor, notification, filters)) {
        listener(notification);
      }
    } catch {
      // Ignorar errores del listener para no tumbar el stream.
    }
  };

  notificationBus.on("notification", handler);
  return () => {
    notificationBus.off("notification", handler);
  };
}

async function listNotificaciones(actor, filters = {}) {
  const p = crearParametros();
  const condiciones = condicionesDeVisibilidad(actor, p, filters);
  if (toBooleanFlag(filters.soloNoLeidas || filters.unreadOnly)) {
    condiciones.push(`n.leida = ${p.agregar(false)}`);
  }
  const filas = await consultar(
    `SELECT ${COLUMNAS}
     FROM notificaciones n
     WHERE ${condiciones.join(" AND ")}
     ORDER BY n.id DESC
     LIMIT ${p.agregar(normalizeLimit(filters.limit, 30))}`,
    p.valores
  );
  return conEquipo(filas);
}

async function markAsRead(actor, notificationId) {
  const id = Number(notificationId);
  const p = crearParametros();
  const condiciones = condicionesDeVisibilidad(actor, p);
  const [aviso] = await consultar(
    `SELECT n.leida FROM notificaciones n
     WHERE ${condiciones.join(" AND ")} AND n.id = ${p.agregar(id)}`,
    p.valores
  );
  if (!aviso) {
    throw new HttpError(404, "Notificación no encontrada");
  }
  if (!aviso.leida) {
    await consultar(
      "UPDATE notificaciones SET leida = $1, read_at = CURRENT_TIMESTAMP WHERE id = $2",
      [true, id]
    );
  }
  return { id, leida: true };
}

/**
 * Marca varias como leidas de una vez: las indicadas en `ids`, o todas las que
 * ve quien pregunta. Antes el portal mandaba una peticion por cada aviso.
 */
async function markManyAsRead(actor, { ids = null, empresa = null } = {}) {
  const pedidas = Array.isArray(ids) ? new Set(ids.map(Number)) : null;
  const pendientes = await listNotificaciones(actor, { soloNoLeidas: 1, limit: 100, empresa });
  const elegidas = pendientes
    .map((notificacion) => Number(notificacion.id))
    .filter((id) => !pedidas || pedidas.has(id));

  if (elegidas.length) {
    const p = crearParametros();
    await consultar(
      `UPDATE notificaciones
       SET leida = ${p.agregar(true)}, read_at = CURRENT_TIMESTAMP
       WHERE id IN (${p.lista(elegidas)})`,
      p.valores
    );
  }
  return { leidas: elegidas.length };
}

async function createSolicitudNotification({ solicitudId, equipoId, equipoNombre, repuesto, cantidad }) {
  const notifications = await insertNotificationsForRoles(
    {
      tipo: "SOLICITUD_NUEVA",
      titulo: "Nueva solicitud en faena",
      mensaje: buildSolicitudNotificationMessage({ equipoNombre, repuesto, cantidad }),
      equipoId: equipoId || null,
      referenciaId: solicitudId || null,
    },
    MANAGEMENT_NOTIFICATION_ROLES
  );

  await dispatchPushNotifications(notifications);
  return notifications.at(-1) || null;
}

async function createPedidoInusualNotification({
  solicitudId,
  equipoId,
  equipoNombre,
  nombreItem,
  cantidad,
  valorTipico,
  vecesLoTipico,
}) {
  const notifications = await insertNotificationsForRoles(
    {
      tipo: "SOLICITUD_PEDIDO_INUSUAL",
      titulo: "Pedido fuera de lo normal",
      mensaje:
        `${equipoNombre || "Un equipo"} pidio ${cantidad} de "${nombreItem}"` +
        (vecesLoTipico
          ? ` (${vecesLoTipico}x lo habitual, que es ${valorTipico})`
          : ""),
      equipoId: equipoId || null,
      referenciaId: solicitudId || null,
    },
    MANAGEMENT_NOTIFICATION_ROLES
  );

  await dispatchPushNotifications(notifications);
  return notifications.at(-1) || null;
}

async function createSolicitudStatusNotification({
  solicitudId,
  equipoId,
  equipoNombre,
  repuesto,
  estado,
  solicitanteId,
  audience = "requester",
}) {
  const baseNotification = {
    tipo: "SOLICITUD_ESTADO",
    titulo: buildSolicitudStatusTitle({ estado, audience }),
    mensaje: buildSolicitudStatusMessage({ equipoNombre, repuesto, estado }),
    equipoId: equipoId || null,
    referenciaId: solicitudId || null,
  };

  let notifications = [];
  if (audience === "management") {
    notifications = await insertNotificationsForRoles(baseNotification, MANAGEMENT_NOTIFICATION_ROLES);
  } else if (solicitanteId) {
    notifications = [
      await insertNotification({
        ...baseNotification,
        usuarioDestinoId: solicitanteId,
      }),
    ].filter(Boolean);
  } else if (equipoId) {
    notifications = [
      await insertNotification({
        ...baseNotification,
        rolDestino: ROLES.JEFE_FAENA,
      }),
    ].filter(Boolean);
  }

  await dispatchPushNotifications(notifications);
  return notifications.at(-1) || null;
}

async function createEnvioNotification({
  envioId,
  equipoId,
  equipoNombre,
  repuesto,
  cantidad,
  estadoVisual,
}) {
  if (!equipoId) {
    return;
  }

  const parts = [
    equipoNombre ? `Equipo: ${equipoNombre}` : null,
    repuesto ? `Repuesto: ${repuesto}` : null,
    Number.isFinite(Number(cantidad)) ? `Cantidad: ${cantidad}` : null,
    estadoVisual ? `Seguimiento: ${estadoVisual}` : null,
  ].filter(Boolean);

  const envioNotification = await insertNotification({
    tipo: "ENVIO_NUEVO",
    titulo: "Nuevo envío hacia tu equipo",
    mensaje: parts.join(" | ") || "Se registró un nuevo envio",
    rolDestino: ROLES.JEFE_FAENA,
    equipoId,
    referenciaId: envioId || null,
  });
  await dispatchPushNotifications(envioNotification);
}

async function createSolicitudMessageNotification({
  solicitudId,
  equipoId,
  remitenteNombre,
  destinatarioId = null,
  destinatarioRol = null,
  mensaje,
}) {
  const preview = String(mensaje || "").trim();
  const body = preview
    ? `${remitenteNombre || "Nuevo mensaje"}: ${preview.slice(0, 140)}`
    : `${remitenteNombre || "Nuevo mensaje"} envió una imagen o archivo de apoyo.`;

  const messageNotification = await insertNotification({
    tipo: "SOLICITUD_MENSAJE",
    titulo: "Nuevo mensaje en una solicitud",
    mensaje: body,
    usuarioDestinoId: destinatarioId,
    rolDestino: destinatarioId ? null : destinatarioRol,
    equipoId: equipoId || null,
    referenciaId: solicitudId || null,
  });
  await dispatchPushNotifications(messageNotification);
}

async function createSolicitudItemNotification({
  solicitudId,
  equipoId,
  equipoNombre,
  itemNombre,
  accion,
  estadoItem = null,
}) {
  const notifications = [];

  for (const role of MANAGEMENT_NOTIFICATION_ROLES) {
    const [existente] = await consultar(
      `SELECT id, agrupadas
       FROM notificaciones
       WHERE tipo = 'SOLICITUD_ITEM'
         AND leida = $1
         AND referencia_id = $2
         AND rol_destino = $3
         AND ${dialecto.haceMenosDe("created_at", VENTANA_AGRUPACION_ITEMS_MINUTOS)}
       ORDER BY id DESC
       LIMIT 1`,
      [false, solicitudId || null, role]
    );

    // Ya hay un aviso sin leer de esta misma solicitud: se actualiza en vez de
    // apilar otro. No se emite ni se manda push, que es justo lo que hacia que
    // llegaran todas de una.
    if (existente) {
      const cantidadCambios = Number(existente.agrupadas || 1) + 1;
      await consultar("UPDATE notificaciones SET mensaje = $1, agrupadas = $2 WHERE id = $3", [
        buildSolicitudItemGroupedMessage({ equipoNombre, cantidadCambios }),
        cantidadCambios,
        existente.id,
      ]);
      continue;
    }

    const creada = await insertNotification({
      tipo: "SOLICITUD_ITEM",
      titulo: "Cambio en producto de solicitud",
      mensaje: buildSolicitudItemMessage({ equipoNombre, itemNombre, accion, estadoItem }),
      rolDestino: role,
      equipoId: equipoId || null,
      referenciaId: solicitudId || null,
    });

    if (creada) {
      notifications.push(creada);
    }
  }

  await dispatchPushNotifications(notifications);
  return notifications.at(-1) || null;
}


/**
 * Aviso de que alguien mando una idea o reporto un error desde el portal.
 *
 * Sin esto el feedback quedaba guardado en su tabla y nadie se enteraba: no
 * genera notificacion ni existe pantalla que lo lea, asi que quien escribia
 * tenia la impresion de que su mensaje no llegaba a ninguna parte.
 */
async function createFeedbackNotification({ tipo, titulo, autorNombre }) {
  return avisarAOficina({
    tipo: "FEEDBACK_NUEVO",
    titulo: String(tipo) === "error" ? "Reportaron un problema" : "Nueva idea para el portal",
    mensaje: `${autorNombre || "Alguien"}: ${titulo}`,
    equipoId: null,
    referenciaId: null,
  });
}

/**
 * Aviso de que a alguien se le rompio algo en el navegador.
 *
 * Va a los roles de gestion, que es como llega al telefono: el portal ya manda
 * push a quien tenga el aviso activado.
 */
async function createFalloClienteNotification({ texto, vista, quien }) {
  return avisarAOficina({
    tipo: "FALLO_CLIENTE",
    titulo: "Algo fallo en el portal",
    mensaje: `${quien || "Un usuario"}${vista ? ` en ${vista}` : ""}: ${texto}`,
    equipoId: null,
    referenciaId: null,
  });
}

/** Recordatorio de una solicitud con productos que nadie ha tomado. */
async function createSolicitudDetenidaNotification({
  solicitudId,
  equipoId,
  equipoNombre,
  productos,
  dias,
}) {
  const [primero, ...otros] = productos;
  return avisarAOficina({
    tipo: "SOLICITUD_DETENIDA",
    titulo: "Solicitud detenida",
    mensaje: [
      equipoNombre && `Equipo: ${equipoNombre}`,
      `Repuesto: ${primero}${otros.length ? ` y ${otros.length} más` : ""}`,
      `Lleva ${dias} días sin movimiento`,
    ]
      .filter(Boolean)
      .join(" | "),
    equipoId,
    referenciaId: solicitudId,
  });
}

/** Crea el aviso para administracion y supervision, y lo manda a sus equipos. */
async function avisarAOficina(payload) {
  const notifications = await insertNotificationsForRoles(payload, MANAGEMENT_NOTIFICATION_ROLES);
  await dispatchPushNotifications(notifications);
  return notifications.at(-1) || null;
}

module.exports = {
  listNotificaciones,
  markAsRead,
  markManyAsRead,
  canActorReceiveNotification,
  subscribeToNotifications,
  createSolicitudNotification,
  createSolicitudStatusNotification,
  createEnvioNotification,
  createSolicitudMessageNotification,
  createSolicitudItemNotification,
  createPedidoInusualNotification,
  createFeedbackNotification,
  createFalloClienteNotification,
  createSolicitudDetenidaNotification,
};
