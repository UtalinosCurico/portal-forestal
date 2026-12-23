// Un producto dentro de su solicitud: cambiarlo, agregarlo y quitarlo.
// Cambiar varios de una vez esta en lote.js.

const { consultar, crearParametros, enTransaccion } = require("../../db/consulta");
const { isGlobalRole } = require("../../middleware/roles");
const { SOLICITUD_STATUS } = require("../../config/solicitudFlow");
const {
  SOLICITUD_ITEM_STATUS,
  canTransitionItemStatus,
  isItemStatusReversion,
  pierdeAvance,
} = require("../../config/solicitudItemFlow");
const { HttpError } = require("../../utils/httpError");
const { verificarNoPisar } = require("../../utils/concurrencia");
const {
  detalleProductoActualizado,
  detalleProductoAgregado,
  detalleProductoEliminado,
} = require("../../utils/textosSolicitud");
const {
  VALID_ITEM_STATUS,
  canEditItemBaseFields,
  getActorRole,
  normalizeClientRequestId,
  normalizeSingleItem,
} = require("./reglas");
const { notifySolicitudItemForActor, notifySolicitudStatusForActor } = require("./avisos");
const {
  assertEncargadoAllowed,
  assertReceiverAllowed,
  assertSenderAllowed,
  exigirSolicitud,
  findMatchingSolicitudItem,
  getSolicitudById,
  loadSolicitudItemRecord,
} = require("./lectura");
const { prepararProductos } = require("./productos");
const {
  buscarReenvio,
  esReenvioSimultaneo,
  insertarProducto,
  nombreDeActor,
  recalcularSolicitud,
  registrarHistorial,
  reservarSolicitud,
} = require("./guardado");

// Con que nombres puede llegar cada dato, y si se puede dejar vacio.
const TEXTOS = [
  { columna: "nombre_item", nombres: ["nombre_item", "nombreItem", "nombre"], obligatorio: true },
  { columna: "unidad_medida", nombres: ["unidad_medida", "unidadMedida", "talla", "unidad"] },
  { columna: "codigo_referencia", nombres: ["codigo_referencia", "codigoReferencia", "codigo"] },
  { columna: "usuario_final", nombres: ["usuario_final", "usuarioFinal"] },
  // Un detalle vacio borra el que habia: es la forma de quitar uno que ya no
  // corresponde.
  { columna: "comentario", nombres: ["detalle", "comentario"] },
];

const PERSONAS = [
  {
    columna: "encargado_id",
    nombres: ["encargado_id", "encargadoId"],
    cambio: "encargado",
    revisar: assertEncargadoAllowed,
  },
  {
    columna: "enviado_por_id",
    nombres: ["enviado_por_id", "enviadoPorId"],
    cambio: "enviado_por",
    revisar: assertSenderAllowed,
    // Si nadie dice quien fue, queda quien hizo el cambio.
    alLlegarA: SOLICITUD_ITEM_STATUS.ENVIADO,
  },
  {
    columna: "recepcionado_por_id",
    nombres: ["recepcionado_por_id", "recepcionadoPorId"],
    cambio: "recepcionado_por",
    revisar: assertReceiverAllowed,
    alLlegarA: SOLICITUD_ITEM_STATUS.ENTREGADO,
  },
];

const viene = (payload, nombres) => nombres.some((nombre) => payload[nombre] !== undefined);
const valorDe = (payload, nombres) =>
  nombres.map((nombre) => payload[nombre]).find((valor) => valor !== undefined && valor !== null);
const textoDe = (payload, nombres) => String(valorDe(payload, nombres) ?? "").trim();

/**
 * Revisa lo que llego y arma que columnas cambian. `cambios` lleva el valor
 * final de cada dato: con eso se escribe el historial, que solo cuenta lo que
 * cambio de verdad.
 */
async function leerCambios(actor, solicitud, producto, payload) {
  const rol = getActorRole(actor);
  const p = crearParametros();
  const columnas = [];
  const cambios = {};
  const poner = (columna, valor) => columnas.push(`${columna} = ${p.agregar(valor)}`);

  const exigirAbierta = () => {
    if (!canEditItemBaseFields(rol, solicitud)) {
      throw new HttpError(409, "La solicitud ya está cerrada.");
    }
  };
  const exigirOficina = () => {
    if (!isGlobalRole(rol)) {
      throw new HttpError(403, "Eso solo lo hace un administrador o un supervisor.");
    }
  };

  for (const { columna, nombres, obligatorio } of TEXTOS) {
    if (!viene(payload, nombres)) {
      continue;
    }
    exigirAbierta();
    const texto = textoDe(payload, nombres);
    if (obligatorio && !texto) {
      throw new HttpError(400, "Falta el nombre del producto.");
    }
    poner(columna, texto || null);
    cambios[columna] = texto;
  }

  if (payload.cantidad !== undefined) {
    exigirAbierta();
    const cantidad = Number(payload.cantidad);
    if (!Number.isInteger(cantidad) || cantidad <= 0) {
      throw new HttpError(400, "Revisa la cantidad.");
    }
    poner("cantidad", cantidad);
    cambios.cantidad = cantidad;
  }

  let estado = producto.estado_item;
  const traeEstado = viene(payload, ["estado_item", "estadoItem"]);
  if (traeEstado) {
    exigirOficina();
    estado = textoDe(payload, ["estado_item", "estadoItem"]).toUpperCase();
    if (!VALID_ITEM_STATUS.has(estado)) {
      throw new HttpError(400, "estado_item inválido");
    }
    // El formulario manda siempre el estado, aunque no se haya tocado. Repetir
    // el que ya tiene no es una transicion.
    if (estado !== producto.estado_item && !canTransitionItemStatus(producto.estado_item, estado)) {
      throw new HttpError(409, "El producto no puede pasar a ese estado.");
    }
    poner("estado_item", estado);
    cambios.estado_item = estado;
  }

  const gestion = ["comentario_gestion", "comentarioGestion"];
  if (viene(payload, gestion)) {
    exigirOficina();
    const texto = textoDe(payload, gestion);
    poner("comentario_gestion", texto || null);
    cambios.comentario_gestion = texto;
  }

  const cambiaEstado = estado !== producto.estado_item;
  for (const { columna, nombres, cambio, revisar, alLlegarA } of PERSONAS) {
    let id = null;
    let porDefecto = null;
    if (viene(payload, nombres)) {
      exigirOficina();
      const crudo = valorDe(payload, nombres);
      id = crudo === undefined || crudo === "" ? null : Number(crudo);
      if (id !== null && (!Number.isInteger(id) || id <= 0)) {
        throw new HttpError(400, `${columna} inválido`);
      }
    } else if (cambiaEstado && estado === alLlegarA && !producto[columna]) {
      id = Number(actor.id);
      porDefecto = nombreDeActor(actor);
    } else {
      continue;
    }
    const persona = await revisar(actor, solicitud, id);
    poner(columna, id);
    cambios[cambio] = { id, nombre: persona?.nombre || porDefecto };
  }

  if (!columnas.length) {
    throw new HttpError(400, "No hay cambios que guardar.");
  }
  return { columnas, p, cambios, estado, traeEstado };
}

async function exigirProducto(solicitudId, itemId) {
  const producto = await loadSolicitudItemRecord(solicitudId, itemId);
  if (!producto) {
    throw new HttpError(404, "Ese producto ya no está en la solicitud.");
  }
  return producto;
}

/** Los avisos de un cambio ya guardado. Devuelve la solicitud como quedo. */
async function avisarCambio(actor, solicitudId, resultado, aviso) {
  const solicitud = await getSolicitudById(solicitudId, actor);
  if (resultado.cambio) {
    await notifySolicitudStatusForActor(actor, solicitud);
  }
  await notifySolicitudItemForActor(actor, solicitud, aviso);
  return solicitud;
}

async function updateSolicitudItem(actor, solicitudId, itemId, payload = {}) {
  const solicitud = await exigirSolicitud(actor, solicitudId);
  const producto = await exigirProducto(solicitudId, itemId);

  // Antes de tocar nada: si otra persona escribio en los comentarios mientras
  // esta pantalla estaba abierta, no se pisa su texto. Ver utils/concurrencia.
  // Solo se revisa el campo que viene en el pedido: el que no viene no se toca.
  for (const [campo, etiqueta, nombres] of [
    ["comentario", "el detalle del producto", ["detalle", "comentario"]],
    ["comentario_gestion", "el comentario de gestión", ["comentario_gestion", "comentarioGestion"]],
  ]) {
    if (viene(payload, nombres)) {
      verificarNoPisar({
        campo,
        etiqueta,
        visto: payload[`${campo}_visto`],
        almacenado: producto[campo],
        nuevo: valorDe(payload, nombres),
      });
    }
  }

  const { columnas, p, cambios, estado, traeEstado } = await leerCambios(
    actor,
    solicitud,
    producto,
    payload
  );

  // Si todo lo que vino ya era lo guardado no hay cambio: no se escribe
  // historial ni se avisa, y tampoco se mueve updated_at, que cuenta para los
  // dias sin movimiento.
  const detalle = detalleProductoActualizado(producto, cambios);
  if (!detalle) {
    return { item: producto, solicitud: await getSolicitudById(solicitudId, actor) };
  }

  const resultado = await enTransaccion(async (cliente) => {
    const estadoSolicitud = await reservarSolicitud(cliente, solicitudId);
    const [ahora] = await consultar(
      "SELECT estado_item FROM solicitud_items WHERE solicitud_id = $1 AND id = $2",
      [Number(solicitudId), Number(itemId)],
      cliente
    );
    if (!ahora) {
      throw new HttpError(404, "Ese producto ya no está en la solicitud.");
    }
    if (traeEstado && ahora.estado_item !== producto.estado_item) {
      throw new HttpError(
        409,
        "Otra persona acaba de cambiar este producto. Revísalo y vuelve a intentarlo."
      );
    }

    await consultar(
      `UPDATE solicitud_items
       SET ${columnas.join(", ")}, updated_at = CURRENT_TIMESTAMP
       WHERE solicitud_id = ${p.agregar(Number(solicitudId))} AND id = ${p.agregar(Number(itemId))}`,
      p.valores,
      cliente
    );
    const recalculada = await recalcularSolicitud(cliente, solicitudId, {
      estado: estadoSolicitud,
      actor,
      retrocede: pierdeAvance(producto.estado_item, estado),
      reason: "El estado general se ajustó según el avance de los productos",
    });
    await registrarHistorial(cliente, {
      solicitudId,
      accion: isItemStatusReversion(producto.estado_item, estado)
        ? "ESTADO_ITEM_REVERTIDO"
        : "ITEM_ACTUALIZADO",
      anterior: estadoSolicitud,
      detalle,
      actor,
    });
    return recalculada;
  });

  const item = await loadSolicitudItemRecord(solicitudId, itemId);
  return {
    item,
    solicitud: await avisarCambio(actor, solicitudId, resultado, {
      itemNombre: item?.nombre_item || producto.nombre_item,
      accion: "Actualizado",
      estadoItem: item?.estado_item || estado,
    }),
  };
}

const SOLO_PENDIENTE_AGREGAR = "Solo puedes agregar productos mientras está pendiente.";
const SOLO_PENDIENTE_QUITAR = "Solo puedes quitar productos mientras está pendiente.";

function exigirPendiente(estado, mensaje) {
  if (estado !== SOLICITUD_STATUS.PENDIENTE) {
    throw new HttpError(409, mensaje);
  }
}

async function productoYaRecibido(actor, solicitudId, clientRequestId) {
  const anterior = await buscarReenvio("solicitud_items", "id, solicitud_id", clientRequestId);
  if (!anterior) {
    return null;
  }
  if (Number(anterior.solicitud_id) !== Number(solicitudId)) {
    throw new HttpError(409, "client_request_id ya fue utilizado por otro producto");
  }
  console.warn(`[FMN] Producto repetido evitado, client_request_id=${clientRequestId}`);
  return {
    item: await loadSolicitudItemRecord(solicitudId, anterior.id),
    solicitud: await getSolicitudById(solicitudId, actor),
  };
}

async function createSolicitudItem(actor, solicitudId, payload = {}) {
  const clientRequestId = normalizeClientRequestId(payload);
  const solicitud = await exigirSolicitud(actor, solicitudId);
  // Primero el reenvio: si el producto ya llego, da lo mismo que la solicitud
  // haya avanzado mientras tanto.
  const anterior = await productoYaRecibido(actor, solicitudId, clientRequestId);
  if (anterior) {
    return anterior;
  }
  exigirPendiente(solicitud.estado, SOLO_PENDIENTE_AGREGAR);

  const [nuevo] = await prepararProductos(actor, [normalizeSingleItem(payload)], solicitud);
  const igual = await findMatchingSolicitudItem(solicitudId, nuevo);
  if (igual) {
    return {
      item: igual,
      solicitud: await getSolicitudById(solicitudId, actor),
      meta: { action: "existing_item_reused", itemId: Number(igual.id) },
    };
  }

  let guardado;
  try {
    guardado = await enTransaccion(async (cliente) => {
      const estado = await reservarSolicitud(cliente, solicitudId);
      exigirPendiente(estado, SOLO_PENDIENTE_AGREGAR);
      const id = await insertarProducto(cliente, solicitudId, nuevo, clientRequestId);
      const resultado = await recalcularSolicitud(cliente, solicitudId, {
        estado,
        actor,
        reason: "El estado general se ajustó tras agregar un producto",
      });
      await registrarHistorial(cliente, {
        solicitudId,
        accion: "ITEM_CREADO",
        anterior: estado,
        detalle: detalleProductoAgregado(nuevo),
        actor,
      });
      return { id, resultado };
    });
  } catch (error) {
    const repetido =
      esReenvioSimultaneo(error, "solicitud_items") &&
      (await productoYaRecibido(actor, solicitudId, clientRequestId));
    if (repetido) {
      return repetido;
    }
    throw error;
  }

  const item = await loadSolicitudItemRecord(solicitudId, guardado.id);
  return {
    item,
    solicitud: await avisarCambio(actor, solicitudId, guardado.resultado, {
      itemNombre: nuevo.nombre_item,
      accion: "Agregado",
      estadoItem: item?.estado_item || nuevo.estado_item,
    }),
  };
}

async function deleteSolicitudItem(actor, solicitudId, itemId) {
  const solicitud = await exigirSolicitud(actor, solicitudId);
  exigirPendiente(solicitud.estado, SOLO_PENDIENTE_QUITAR);
  const producto = await exigirProducto(solicitudId, itemId);

  const resultado = await enTransaccion(async (cliente) => {
    const estado = await reservarSolicitud(cliente, solicitudId);
    exigirPendiente(estado, SOLO_PENDIENTE_QUITAR);
    await consultar(
      "DELETE FROM solicitud_items WHERE solicitud_id = $1 AND id = $2",
      [Number(solicitudId), Number(itemId)],
      cliente
    );
    // Si era el ultimo producto, esto lo rechaza y no se borra nada.
    const recalculada = await recalcularSolicitud(cliente, solicitudId, {
      estado,
      actor,
      reason: "El estado general se ajustó tras eliminar un producto",
    });
    await registrarHistorial(cliente, {
      solicitudId,
      accion: "ITEM_ELIMINADO",
      anterior: estado,
      detalle: detalleProductoEliminado(producto),
      actor,
    });
    return recalculada;
  });

  return {
    id: Number(itemId),
    solicitud_id: Number(solicitudId),
    deleted: true,
    solicitud: await avisarCambio(actor, solicitudId, resultado, {
      itemNombre: producto.nombre_item,
      accion: "Eliminado",
      estadoItem: producto.estado_item,
    }),
  };
}

module.exports = { createSolicitudItem, deleteSolicitudItem, updateSolicitudItem };
