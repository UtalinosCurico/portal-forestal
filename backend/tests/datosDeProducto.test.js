// Los datos opcionales de un producto (unidad, numero de parte, para quien) se
// pueden corregir y tambien borrar. Antes un vacio se rechazaba y un numero de
// parte equivocado quedaba para siempre.

const test = require("node:test");
const assert = require("node:assert/strict");
const { abrirEscenario } = require("./apoyo/escenario");

test("un dato opcional mal anotado se puede borrar", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const solicitud = await servicio.createSolicitud(jefe, {
    items: [
      {
        nombre_item: "Guantes",
        cantidad: 2,
        unidad_medida: "par",
        codigo_referencia: "X-1",
        usuario_final: "Cuadrilla 2",
      },
    ],
  });
  const { item } = await servicio.updateSolicitudItem(admin, solicitud.id, solicitud.items[0].id, {
    unidad_medida: "",
    codigo_referencia: " ",
    usuario_final: "",
  });
  assert.equal(item.unidad_medida, null);
  assert.equal(item.codigo_referencia, null);
  assert.equal(item.usuario_final, null);
  const { historial } = await servicio.getSolicitudDetail(admin, solicitud.id);
  assert.match(historial.map((fila) => fila.detalle).join("\n"), /Unidad\/Talla: par → Sin dato/);
});
