// La puerta de entrada a las solicitudes: lo que usan las rutas y los demas
// servicios. Cada parte vive en su archivo de solicitudes/, y todas valen igual
// para SQLite (local) y PostgreSQL (produccion).

const {
  contarBandejas,
  exportSolicitudHistoryPdf,
  getImagenDeMensaje,
  getSolicitudDetail,
  getSolicitudHistory,
  listPendingItems,
  listSolicitudes,
  listSolicitudesForExport,
  sinFotos,
  yaHabiaLlegado,
} = require("./solicitudes/lectura");
const { archivarSolicitud } = require("./solicitudes/archivo");
const {
  createSolicitudItem,
  deleteSolicitudItem,
  updateSolicitudItem,
} = require("./solicitudes/cambiosProducto");
const { listProductosFrecuentes } = require("./solicitudes/catalogo");
const { cambiarEstadoDeProductos } = require("./solicitudes/lote");
const {
  createSolicitudMessage,
  removeSolicitudMessageImage,
} = require("./solicitudes/mensajes");
const {
  addSolicitudProcessComment,
  createSolicitud,
  deleteSolicitud,
  updateSolicitud,
} = require("./solicitudes/pedidos");

module.exports = {
  // Leer
  contarBandejas,
  exportSolicitudHistoryPdf,
  getImagenDeMensaje,
  getSolicitudDetail,
  getSolicitudHistory,
  listProductosFrecuentes,
  listPendingItems,
  listSolicitudes,
  listSolicitudesForExport,
  sinFotos,
  yaHabiaLlegado,

  // Guardar
  addSolicitudProcessComment,
  archivarSolicitud,
  cambiarEstadoDeProductos,
  createSolicitud,
  createSolicitudItem,
  createSolicitudMessage,
  deleteSolicitud,
  deleteSolicitudItem,
  removeSolicitudMessageImage,
  updateSolicitud,
  updateSolicitudItem,
};
