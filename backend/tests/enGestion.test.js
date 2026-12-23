// Tomar una solicitud ("En gestión") tiene que durar aunque ningun producto haya
// avanzado todavia. Antes volvia sola a pendiente con cualquier edicion.

const test = require("node:test");
const assert = require("node:assert/strict");
const { abrirEscenario } = require("./apoyo/escenario");

async function solicitudTomada(t) {
  const escenario = await abrirEscenario(t);
  const { admin, jefe, servicio } = escenario;
  const { id, items } = await servicio.createSolicitud(jefe, {
    items: [
      { nombre_item: "Guantes", cantidad: 2 },
      { nombre_item: "Aceite", cantidad: 1 },
    ],
  });
  await servicio.updateSolicitud(admin, id, { estado: "EN_REVISION" });
  const estado = async () => (await servicio.getSolicitudDetail(admin, id)).estado;
  return { ...escenario, id, items, estado };
}

test("editar un producto no devuelve la solicitud a pendiente", async (t) => {
  const { admin, servicio, id, items, estado } = await solicitudTomada(t);
  await servicio.updateSolicitudItem(admin, id, items[0].id, {
    comentario_gestion: "Cotizando",
    encargado_id: admin.id,
  });
  assert.equal(await estado(), "EN_REVISION");
  await servicio.updateSolicitudItem(admin, id, items[0].id, { estado_item: "NO_APLICA" });
  assert.equal(await estado(), "EN_REVISION");
});

test("deshacer el unico avance si la devuelve", async (t) => {
  const { admin, servicio, id, items, estado } = await solicitudTomada(t);
  const [guantes] = items;
  await servicio.updateSolicitudItem(admin, id, guantes.id, { estado_item: "GESTIONADO" });
  await servicio.updateSolicitudItem(admin, id, guantes.id, { estado_item: "POR_GESTIONAR" });
  assert.equal(await estado(), "PENDIENTE");
});

test("la revision de consistencia no la toca", async (t) => {
  const { admin, id, estado } = await solicitudTomada(t);
  const { repairSolicitudConsistency } = require("../services/consistencyService");
  const { repaired } = await repairSolicitudConsistency(admin);
  assert.equal(repaired, 0);
  assert.equal(await estado(), "EN_REVISION", `solicitud ${id}`);
});
