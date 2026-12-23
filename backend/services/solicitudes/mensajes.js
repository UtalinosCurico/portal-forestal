// La conversacion de una solicitud: mensajes y fotos.

const { consultar } = require("../../db/consulta");
const { isGlobalRole } = require("../../middleware/roles");
const { HttpError } = require("../../utils/httpError");
const { recortarConElipsis } = require("../../utils/textosSolicitud");
const { loadUsersMap } = require("../operationalPgStore");
const { notifySolicitudMessage } = require("./avisos");
const { registrarHistorial } = require("./guardado");
const { exigirSolicitud, getContactosForSolicitud } = require("./lectura");
const { IMAGE_DATA_LIMIT, getActorRole } = require("./reglas");

async function createSolicitudMessage(actor, solicitudId, payload = {}) {
  const solicitud = await exigirSolicitud(actor, solicitudId);

  const mensaje = payload.mensaje ? String(payload.mensaje).trim() : "";
  const imagenData = payload.imagen_data ? String(payload.imagen_data).trim() : "";
  const imagenNombre = payload.imagen_nombre ? String(payload.imagen_nombre).trim() : null;
  const destinatarioId = payload.destinatario_id ? Number(payload.destinatario_id) : null;

  if (!mensaje && !imagenData) {
    throw new HttpError(400, "Escribe un mensaje o agrega una foto.");
  }
  if (imagenData && !imagenData.startsWith("data:image/")) {
    throw new HttpError(400, "Ese archivo no es una foto.");
  }
  if (imagenData.length > IMAGE_DATA_LIMIT) {
    throw new HttpError(400, "La foto es demasiado grande.");
  }
  if (destinatarioId) {
    const contactos = await getContactosForSolicitud(actor, solicitud);
    if (!contactos.some((contacto) => Number(contacto.id) === destinatarioId)) {
      throw new HttpError(403, "No puedes escribirle a esa persona.");
    }
  }

  const [fila] = await consultar(
    `INSERT INTO solicitud_mensajes
       (solicitud_id, remitente_id, destinatario_id, mensaje, imagen_nombre, imagen_data)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, created_at`,
    [
      Number(solicitudId),
      Number(actor.id),
      destinatarioId,
      mensaje || null,
      imagenNombre,
      imagenData || null,
    ]
  );
  await registrarHistorial(null, {
    solicitudId,
    accion: "MENSAJE_ENVIADO",
    anterior: solicitud.estado,
    detalle: mensaje
      ? `Mensaje interno: ${recortarConElipsis(mensaje, 120)}`
      : "Imagen adjunta enviada",
    actor,
  });
  await notifySolicitudMessage(actor, solicitud, { destinatarioId, mensaje });

  const usuarios = await loadUsersMap();
  return {
    id: Number(fila.id),
    solicitud_id: Number(solicitudId),
    remitente_id: Number(actor.id),
    remitente_nombre:
      usuarios.get(Number(actor.id))?.nombre || actor.nombre || actor.name || "Usuario",
    destinatario_id: destinatarioId,
    destinatario_nombre: usuarios.get(destinatarioId)?.nombre || null,
    mensaje: mensaje || null,
    imagen_nombre: imagenNombre,
    imagen_data: imagenData || null,
    created_at: fila.created_at,
  };
}

async function removeSolicitudMessageImage(actor, solicitudId, mensajeId) {
  const solicitud = await exigirSolicitud(actor, solicitudId);
  const ids = [Number(mensajeId), Number(solicitudId)];
  const [mensaje] = await consultar(
    `SELECT remitente_id, imagen_data IS NOT NULL AS con_foto
     FROM solicitud_mensajes
     WHERE id = $1 AND solicitud_id = $2`,
    ids
  );
  if (!mensaje) {
    throw new HttpError(404, "Ese mensaje ya no está.");
  }
  if (!mensaje.con_foto) {
    throw new HttpError(409, "Ese mensaje no tiene foto.");
  }
  if (!isGlobalRole(getActorRole(actor)) && Number(mensaje.remitente_id) !== Number(actor.id)) {
    throw new HttpError(403, "No puedes quitar la foto de otra persona.");
  }

  await consultar(
    `UPDATE solicitud_mensajes
     SET imagen_data = NULL, imagen_nombre = NULL
     WHERE id = $1 AND solicitud_id = $2`,
    ids
  );
  await registrarHistorial(null, {
    solicitudId,
    accion: "IMAGEN_ELIMINADA",
    anterior: solicitud.estado,
    detalle: "Se eliminó una imagen del chat de la solicitud",
    actor,
  });

  return { id: ids[0], solicitud_id: ids[1], imagen_eliminada: true };
}

module.exports = { createSolicitudMessage, removeSolicitudMessageImage };
