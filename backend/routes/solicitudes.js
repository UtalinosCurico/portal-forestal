const express = require("express");
const { asyncHandler } = require("../utils/asyncHandler");
const { authenticate } = require("../middleware/auth");
const { authorize } = require("../middleware/authorize");
const { ROLES } = require("../config/appRoles");
const solicitudesService = require("../services/solicitudesService");
const alertasService = require("../services/alertasService");

const router = express.Router();

// Quien puede entrar a Solicitudes. Que ve cada uno lo decide el servicio: faena
// solo su equipo, la oficina la empresa que tenga elegida.
const TODOS = [ROLES.ADMIN, ROLES.SUPERVISOR, ROLES.JEFE_FAENA, ROLES.MECANICO, ROLES.OPERADOR];
const OFICINA = [ROLES.ADMIN, ROLES.SUPERVISOR];

// El portal pide las fotos del chat por separado (?fotos=aparte). Sin ese aviso
// se mandan como siempre, para quien tenga abierta una version anterior.
function pideFotosAparte(req) {
  return req.query.fotos === "aparte";
}

/** La cola del telefono avisa asi cuando no sabe si el envio anterior llego. */
const esReenvioRepetido = async (req, solicitudId) =>
  Boolean(req.get("X-Portal-Reenvio")) &&
  solicitudesService.yaHabiaLlegado(req.user, solicitudId, req.body || {});

/** Una respuesta que trae la solicitud completa, con o sin las fotos. */
function conSolicitud(req, data) {
  if (!pideFotosAparte(req) || !data) {
    return data;
  }
  if (data.solicitud?.mensajes) {
    return { ...data, solicitud: solicitudesService.sinFotos(data.solicitud) };
  }
  return data.mensajes ? solicitudesService.sinFotos(data) : data;
}

router.use(authenticate);

router.get(
  "/",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const result = await solicitudesService.listSolicitudes(req.user, req.query || {});
    res.json({
      status: "ok",
      data: result.data,
      meta: { total: result.total, page: result.page, pages: result.pages },
    });
  })
);

// Cuantas hay en cada bandeja, y una marca que cambia cuando algo se mueve.
router.get(
  "/resumen",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const data = await solicitudesService.contarBandejas(req.user, req.query || {});
    res.json({ status: "ok", data });
  })
);

// Sugerencias para no volver a escribir lo que se pide siempre.
router.get(
  "/productos-frecuentes",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const data = await solicitudesService.listProductosFrecuentes(req.user, req.query || {});
    res.json({ status: "ok", data });
  })
);

// Cambiar varios productos a la vez, de una o de muchas solicitudes.
router.patch(
  "/items/estado",
  authorize(...OFICINA),
  asyncHandler(async (req, res) => {
    const data = await solicitudesService.cambiarEstadoDeProductos(req.user, req.body || {});
    res.json({ status: "ok", mensaje: "Productos actualizados correctamente", data });
  })
);

// Solo para pestañas del portal anterior que sigan abiertas (ver listPendingItems).
router.get(
  "/items/pendientes",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const data = await solicitudesService.listPendingItems(req.user, req.query || {});
    res.json({ status: "ok", data });
  })
);

router.get(
  "/:id/historial",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const solicitudId = Number(req.params.id);
    const result = await solicitudesService.getSolicitudHistory(req.user, solicitudId, req.query || {});
    res.json({
      status: "ok",
      data: result.data,
      meta: result.meta,
    });
  })
);

router.get(
  "/:id/export-pdf",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const solicitudId = Number(req.params.id);
    const result = await solicitudesService.exportSolicitudHistoryPdf(req.user, solicitudId);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
    res.send(result.buffer);
  })
);

router.get(
  "/:id",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const solicitudId = Number(req.params.id);
    const data = await solicitudesService.getSolicitudDetail(req.user, solicitudId, {
      fotosAparte: pideFotosAparte(req),
    });
    res.json({
      status: "ok",
      data,
    });
  })
);

router.post(
  "/",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const created = await solicitudesService.createSolicitud(req.user, req.body || {});
    const { meta, ...data } = created || {};
    const mergedIntoPending = meta?.action === "merged_into_pending";
    res.status(mergedIntoPending ? 200 : 201).json({
      status: "ok",
      mensaje: mergedIntoPending
        ? `Se actualizó la solicitud pendiente #${meta?.solicitudId} sin crear duplicados`
        : "Solicitud creada correctamente",
      data: conSolicitud(req, data),
      ...(meta ? { meta } : {}),
    });

    // Se revisa despues de responder: la secretaria no debe esperar a que se
    // recorra un ano de historial para que la solicitud quede creada.
    if (Array.isArray(data?.items) && data.items.length) {
      alertasService
        .revisarPedidosNuevos({
          solicitudId: data.id,
          equipoId: data.equipo_id,
          equipoNombre: data.nombre_equipo,
          items: data.items,
        })
        .catch(() => {});
    }
  })
);

router.put(
  "/:id",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const solicitudId = Number(req.params.id);
    const updated = await solicitudesService.updateSolicitud(req.user, solicitudId, req.body || {});
    res.json({
      status: "ok",
      mensaje: "Solicitud actualizada correctamente",
      data: conSolicitud(req, updated),
    });
  })
);

router.patch(
  "/:id/archivar",
  authorize(...OFICINA, ROLES.JEFE_FAENA),
  asyncHandler(async (req, res) => {
    const solicitudId = Number(req.params.id);
    const archivar = (req.body || {}).archivar !== false;
    const data = await solicitudesService.archivarSolicitud(req.user, solicitudId, archivar);
    res.json({
      status: "ok",
      mensaje: archivar ? "Solicitud archivada" : "Solicitud restaurada al inbox",
      data,
    });
  })
);

router.post(
  "/:id/comentarios-proceso",
  authorize(...OFICINA, ROLES.JEFE_FAENA),
  asyncHandler(async (req, res) => {
    const solicitudId = Number(req.params.id);
    if (await esReenvioRepetido(req, solicitudId)) {
      res.json({ status: "ok", mensaje: "Ese comentario ya estaba", data: null });
      return;
    }
    const created = await solicitudesService.addSolicitudProcessComment(
      req.user,
      solicitudId,
      req.body || {}
    );
    res.status(201).json({
      status: "ok",
      mensaje: "Comentario de proceso agregado correctamente",
      data: conSolicitud(req, created),
    });
  })
);

router.put(
  "/:id/items/:itemId",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const solicitudId = Number(req.params.id);
    const itemId = Number(req.params.itemId);
    const updated = await solicitudesService.updateSolicitudItem(
      req.user,
      solicitudId,
      itemId,
      req.body || {}
    );
    res.json({
      status: "ok",
      mensaje: "Item actualizado correctamente",
      data: conSolicitud(req, updated),
    });
  })
);

router.post(
  "/:id/items",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const solicitudId = Number(req.params.id);
    const created = await solicitudesService.createSolicitudItem(req.user, solicitudId, req.body || {});
    const { meta, ...data } = created || {};
    const reusedExistingItem = meta?.action === "existing_item_reused";
    res.status(reusedExistingItem ? 200 : 201).json({
      status: "ok",
      mensaje: reusedExistingItem
        ? `El producto ya existía en la solicitud #${solicitudId}; no se duplicó`
        : "Item creado correctamente",
      data: conSolicitud(req, data),
      ...(meta ? { meta } : {}),
    });

    // Reusar un item existente no es un pedido nuevo: no hay nada que revisar.
    if (!reusedExistingItem && data?.item) {
      alertasService
        .revisarPedidosNuevos({
          solicitudId,
          equipoId: data.solicitud?.equipo_id,
          equipoNombre: data.solicitud?.nombre_equipo,
          items: [data.item],
        })
        .catch(() => {});
    }
  })
);

router.delete(
  "/:id/items/:itemId",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const solicitudId = Number(req.params.id);
    const itemId = Number(req.params.itemId);
    const deleted = await solicitudesService.deleteSolicitudItem(req.user, solicitudId, itemId);
    res.json({
      status: "ok",
      mensaje: "Item eliminado correctamente",
      data: conSolicitud(req, deleted),
    });
  })
);

router.post(
  "/:id/mensajes",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const solicitudId = Number(req.params.id);
    if (await esReenvioRepetido(req, solicitudId)) {
      res.json({ status: "ok", mensaje: "Ese mensaje ya estaba", data: null });
      return;
    }
    const data = await solicitudesService.createSolicitudMessage(
      req.user,
      solicitudId,
      req.body || {}
    );
    res.status(201).json({
      status: "ok",
      mensaje: "Mensaje enviado correctamente",
      data,
    });
  })
);

router.get(
  "/:id/mensajes/:mensajeId/imagen",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const data = await solicitudesService.getImagenDeMensaje(
      req.user,
      Number(req.params.id),
      Number(req.params.mensajeId)
    );
    // Una foto enviada no cambia nunca: el navegador puede guardarla.
    res.set("Cache-Control", "private, max-age=31536000, immutable");
    res.json({ status: "ok", data });
  })
);

router.delete(
  "/:id/mensajes/:mensajeId/imagen",
  authorize(...TODOS),
  asyncHandler(async (req, res) => {
    const solicitudId = Number(req.params.id);
    const mensajeId = Number(req.params.mensajeId);
    const data = await solicitudesService.removeSolicitudMessageImage(
      req.user,
      solicitudId,
      mensajeId
    );
    res.json({
      status: "ok",
      mensaje: "Imagen eliminada correctamente",
      data,
    });
  })
);

router.delete(
  "/:id",
  authorize(...OFICINA),
  asyncHandler(async (req, res) => {
    const solicitudId = Number(req.params.id);
    const deleted = await solicitudesService.deleteSolicitud(req.user, solicitudId);
    res.json({
      status: "ok",
      mensaje: "Solicitud eliminada correctamente",
      data: conSolicitud(req, deleted),
    });
  })
);

module.exports = router;
