// Dos personas trabajando al mismo tiempo sobre la misma solicitud, y lo que
// pasa cuando algo falla a mitad de camino.

const test = require("node:test");
const assert = require("node:assert/strict");
const { abrirEscenario } = require("./apoyo/escenario");

const crear = (servicio, jefe, cuantos) =>
  servicio.createSolicitud(jefe, {
    items: Array.from({ length: cuantos }, (_, i) => ({ nombre_item: `Producto ${i + 1}`, cantidad: 1 })),
  });

test("marcar todos los productos a la vez deja bien el estado general", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const solicitud = await crear(servicio, jefe, 6);
  await Promise.all(
    solicitud.items.map(({ id }) =>
      servicio.updateSolicitudItem(admin, solicitud.id, id, { estado_item: "ENVIADO" })
    )
  );
  const detalle = await servicio.getSolicitudDetail(admin, solicitud.id);
  assert.ok(detalle.items.every((item) => item.estado_item === "ENVIADO"));
  assert.equal(detalle.estado, "EN_DESPACHO");
  assert.equal(detalle.dispatched_by, admin.id);
});

test("quitar los dos ultimos productos a la vez no deja la solicitud vacia", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const solicitud = await crear(servicio, jefe, 2);
  const resultados = await Promise.allSettled(
    solicitud.items.map(({ id }) => servicio.deleteSolicitudItem(jefe, solicitud.id, id))
  );
  assert.deepEqual(resultados.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
  assert.equal(resultados.find(({ reason }) => reason).reason.statusCode, 409);
  assert.equal((await servicio.getSolicitudDetail(admin, solicitud.id)).items.length, 1);
});

test("el mismo pedido enviado dos veces a la vez se guarda una", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const pedido = { client_request_id: "abc-1", items: [{ nombre_item: "Cadena", cantidad: 1 }] };
  const [una, otra] = await Promise.all([
    servicio.createSolicitud(jefe, pedido),
    servicio.createSolicitud(jefe, pedido),
  ]);
  assert.equal(una.id, otra.id);
  const producto = { client_request_id: "abc-2", nombre_item: "Lima", cantidad: 1 };
  await Promise.all([
    servicio.createSolicitudItem(jefe, una.id, producto),
    servicio.createSolicitudItem(jefe, una.id, producto),
  ]);
  assert.equal((await servicio.getSolicitudDetail(admin, una.id)).items.length, 2);
});

test("confirmar que llego conserva quien despacho", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const { id } = await crear(servicio, jefe, 1);
  const despachada = await servicio.updateSolicitud(admin, id, { estado: "EN_DESPACHO" });
  await servicio.updateSolicitud(jefe, id, { estado: "ENTREGADO" });
  const final = await servicio.getSolicitudDetail(admin, id);
  assert.equal(final.dispatched_by, admin.id);
  assert.equal(String(final.dispatched_at), String(despachada.dispatched_at));
  assert.equal(final.received_by, jefe.id);
});

test("si falla un aviso, el cambio queda guardado y no se informa un error", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const { id } = await crear(servicio, jefe, 1);
  const avisos = require("../services/notificacionesService");
  t.mock.method(console, "error", () => {});
  t.mock.method(avisos, "createSolicitudStatusNotification", async () => {
    throw new Error("sin conexion");
  });
  const cambiada = await servicio.updateSolicitud(admin, id, { estado: "EN_DESPACHO" });
  assert.equal(cambiada.estado, "EN_DESPACHO");
});

test("cambiar el equipo acepta que venga tambien su nombre", async (t) => {
  const { admin, jefe, jefeAjeno, servicio } = await abrirEscenario(t);
  const { id } = await crear(servicio, jefe, 1);
  const movida = await servicio.updateSolicitud(admin, id, {
    equipo_id: jefeAjeno.equipo_id,
    equipo: "Otro nombre",
  });
  assert.equal(movida.equipo_id, jefeAjeno.equipo_id);
});

test("eliminar una solicitud se lleva sus avisos", async (t) => {
  const { admin, jefe, servicio, consultar } = await abrirEscenario(t);
  const { id } = await crear(servicio, jefe, 1);
  const avisos = () => consultar("SELECT id FROM notificaciones WHERE referencia_id = $1", [id]);
  assert.ok((await avisos()).length > 0);
  await servicio.deleteSolicitud(admin, id);
  assert.equal((await avisos()).length, 0);
});

test("los avisos dicen el estado en castellano, tambien en PostgreSQL", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const { id } = await crear(servicio, jefe, 1);
  await servicio.updateSolicitud(admin, id, { estado: "EN_DESPACHO" });
  const { listNotificaciones, markAsRead } = require("../services/notificacionesService");
  const [aviso] = await listNotificaciones(jefe, { soloNoLeidas: 1 });
  assert.match(aviso.mensaje, /Estado: En despacho/);
  await markAsRead(jefe, aviso.id);
  assert.equal((await listNotificaciones(jefe, { soloNoLeidas: 1 })).length, 0);
});
