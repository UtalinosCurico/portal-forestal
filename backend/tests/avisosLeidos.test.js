// Marcar avisos como leidos de una vez, sin una peticion por cada uno.

const test = require("node:test");
const assert = require("node:assert/strict");
const { abrirEscenario } = require("./apoyo/escenario");

test("marca los avisos indicados, o todos los que ve la persona", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const avisos = require("../services/notificacionesService");
  for (const nombre of ["Guantes", "Aceite", "Cadena"]) {
    await servicio.createSolicitud(jefe, { items: [{ nombre_item: nombre, cantidad: 1 }] });
  }
  const sinLeer = async (actor) => avisos.listNotificaciones(actor, { soloNoLeidas: 1 });
  const [primero] = await sinLeer(admin);
  assert.equal((await sinLeer(admin)).length, 3);

  // Quien no ve un aviso tampoco puede marcarlo.
  assert.deepEqual(await avisos.markManyAsRead(jefe, { ids: [primero.id] }), { leidas: 0 });
  assert.deepEqual(await avisos.markManyAsRead(admin, { ids: [primero.id] }), { leidas: 1 });
  assert.equal((await sinLeer(admin)).length, 2);
  assert.deepEqual(await avisos.markManyAsRead(admin), { leidas: 2 });
  assert.equal((await sinLeer(admin)).length, 0);
});
