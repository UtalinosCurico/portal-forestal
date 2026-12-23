// Cambiar varios productos de una vez, y mantener de acuerdo el estado general.

const test = require("node:test");
const assert = require("node:assert/strict");
const { abrirEscenario } = require("./apoyo/escenario");

test("marcar varios productos actualiza cada solicitud y se puede deshacer", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const una = await servicio.createSolicitud(jefe, {
    items: [
      { nombre_item: "Aceite", cantidad: 1 },
      { nombre_item: "Guantes", cantidad: 1 },
    ],
  });
  const otra = await servicio.createSolicitud(jefe, {
    items: [{ nombre_item: "Aceite", cantidad: 4 }],
  });
  const ids = [una.items[0].id, otra.items[0].id];

  const resultado = await servicio.cambiarEstadoDeProductos(admin, {
    item_ids: ids,
    estado_item: "GESTIONADO",
  });
  assert.equal(resultado.productos, 2);
  assert.equal(resultado.solicitudes, 2);

  const detalle = await servicio.getSolicitudDetail(admin, una.id);
  assert.equal(detalle.estado, "EN_REVISION");
  assert.deepEqual(detalle.items.map((item) => item.estado_item), ["GESTIONADO", "POR_GESTIONAR"]);
  const evento = detalle.historial.find((fila) => fila.accion === "ITEMS_ACTUALIZADOS");
  assert.equal(evento.detalle, "Gestionado: Aceite");
  assert.equal(evento.actor_name, admin.nombre);

  for (const { id, estado_item: estado } of resultado.anteriores) {
    await servicio.cambiarEstadoDeProductos(admin, { item_ids: [id], estado_item: estado });
  }
  for (const { id } of [una, otra]) {
    assert.equal((await servicio.getSolicitudDetail(admin, id)).estado, "PENDIENTE");
  }
});

test("enviar o entregar en lote deja registrado quien fue, como de a uno", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const solicitud = await servicio.createSolicitud(jefe, {
    items: [{ nombre_item: "Cadena", cantidad: 1 }],
  });
  const [cadena] = solicitud.items;
  await servicio.cambiarEstadoDeProductos(admin, { item_ids: [cadena.id], estado_item: "ENVIADO" });
  await servicio.cambiarEstadoDeProductos(admin, {
    item_ids: [cadena.id],
    estado_item: "ENTREGADO",
  });

  const detalle = await servicio.getSolicitudDetail(admin, solicitud.id);
  assert.equal(detalle.estado, "ENTREGADO");
  assert.equal(detalle.items[0].enviado_por_id, admin.id);
  assert.equal(detalle.items[0].recepcionado_por_id, admin.id);
});

test("en lote no se cambia nada si algo viene mal", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const solicitud = await servicio.createSolicitud(jefe, {
    items: [{ nombre_item: "Guantes", cantidad: 1 }],
  });
  const [guantes] = solicitud.items;
  const cambiar = (actor, itemIds, estado) =>
    servicio.cambiarEstadoDeProductos(actor, { item_ids: itemIds, estado_item: estado });

  await assert.rejects(cambiar(jefe, [guantes.id], "GESTIONADO"), { statusCode: 403 });
  await assert.rejects(cambiar(admin, [], "GESTIONADO"), { statusCode: 400 });
  await assert.rejects(cambiar(admin, [guantes.id], "COMPRADO"), { statusCode: 400 });
  await assert.rejects(cambiar(admin, [guantes.id, 99999], "GESTIONADO"), { statusCode: 404 });

  const detalle = await servicio.getSolicitudDetail(admin, solicitud.id);
  assert.equal(detalle.items[0].estado_item, "POR_GESTIONAR");
});

test("sugiere lo que el equipo pide mas, sin adivinar numeros de parte", async (t) => {
  const { jefe, jefeAjeno, servicio } = await abrirEscenario(t);
  const pedir = (item) => servicio.createSolicitud(jefe, { items: [{ cantidad: 1, ...item }] });
  await pedir({ nombre_item: "Guantes de nitrilo", unidad_medida: "pares" });
  await pedir({ nombre_item: "guantes de nitrilo", unidad_medida: "pares" });
  await pedir({ nombre_item: "Guantes de nitrilo" });
  await pedir({ nombre_item: "Filtro", codigo_referencia: "A-1" });
  await pedir({ nombre_item: "Filtro", codigo_referencia: "B-2" });
  await pedir({ nombre_item: "Cadena", codigo_referencia: "72LPX" });

  const loNecesario = ({ unidades, variantes, ...producto }) => producto;
  assert.deepEqual((await servicio.listProductosFrecuentes(jefe, {})).map(loNecesario), [
    { nombre: "Guantes de nitrilo", unidad_medida: "pares", codigo_referencia: null, veces: 3 },
    { nombre: "Filtro", unidad_medida: null, codigo_referencia: null, veces: 2 },
    { nombre: "Cadena", unidad_medida: null, codigo_referencia: "72LPX", veces: 1 },
  ]);
  const delOtro = await servicio.listProductosFrecuentes(jefeAjeno, {});
  assert.ok(delOtro.every(({ veces }) => veces === 0), "a otro equipo no se le cuentan como suyos");
});

test("reparar la consistencia corrige el estado y deja dicho quien fue", async (t) => {
  const { admin, jefe, servicio, consultar } = await abrirEscenario(t);
  const { repairSolicitudConsistency } = require("../services/consistencyService");
  const solicitud = await servicio.createSolicitud(jefe, {
    items: [{ nombre_item: "Guantes", cantidad: 1 }],
  });
  await consultar("UPDATE solicitud_items SET estado_item = 'ENVIADO' WHERE solicitud_id = $1", [
    solicitud.id,
  ]);

  const resultado = await repairSolicitudConsistency(admin);
  assert.deepEqual(resultado.details, [
    { id: solicitud.id, from: "PENDIENTE", to: "EN_DESPACHO" },
  ]);
  const detalle = await servicio.getSolicitudDetail(admin, solicitud.id);
  assert.equal(detalle.estado, "EN_DESPACHO");
  assert.equal(detalle.historial.at(-1).actor_id, admin.id);
});

test("las pestañas del portal anterior siguen viendo lo que falta gestionar", async (t) => {
  const { admin, jefe, jefeAjeno, servicio } = await abrirEscenario(t);
  const solicitud = await servicio.createSolicitud(jefe, {
    items: ["Guantes", "Lima"].map((nombre) => ({ nombre_item: nombre, cantidad: 2 })),
  });
  await servicio.updateSolicitudItem(admin, solicitud.id, solicitud.items[0].id, {
    estado_item: "GESTIONADO",
  });
  const [lima, ...resto] = await servicio.listPendingItems(admin, {});
  assert.equal(resto.length, 0);
  assert.equal(lima.nombre_item, "Lima");
  assert.equal(lima.solicitante_nombre, jefe.nombre);
  assert.equal((await servicio.listPendingItems(jefeAjeno, {})).length, 0);
});
