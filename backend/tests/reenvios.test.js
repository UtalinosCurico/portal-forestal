// Con mala señal un mensaje puede llegar sin que el telefono se entere, y la cola
// lo manda de nuevo. El servidor reconoce esa repeticion y no la escribe dos veces.

const test = require("node:test");
const assert = require("node:assert/strict");
const { abrirEscenario } = require("./apoyo/escenario");

const FOTO = "data:image/png;base64,AAAA";

async function dosSolicitudes(t) {
  const escenario = await abrirEscenario(t);
  const { jefe, servicio } = escenario;
  const pedir = (nombre_item) =>
    servicio.createSolicitud(jefe, { items: [{ nombre_item, cantidad: 1 }] });
  const { id } = await pedir("Guantes");
  const { id: otra } = await pedir("Aceite");
  const ya = (datos, { actor = jefe, solicitud = id } = {}) =>
    servicio.yaHabiaLlegado(actor, solicitud, datos);
  return { ...escenario, id, otra, ya };
}

test("reconoce un mensaje que ya habia llegado", async (t) => {
  const { admin, jefe, servicio, id, otra, ya } = await dosSolicitudes(t);
  const mensaje = "¿Llegaron los guantes?";
  assert.equal(await ya({ mensaje }), false);

  await servicio.createSolicitudMessage(jefe, id, { mensaje: ` ${mensaje} ` });
  assert.equal(await ya({ mensaje }), true);
  assert.equal(await ya({ mensaje: "¿Llegaron?" }), false);
  assert.equal(await ya({ mensaje, imagen_data: FOTO }), false, "este trae una foto");
  assert.equal(await ya({ mensaje }, { actor: admin }), false, "lo escribio otra persona");
  assert.equal(await ya({ mensaje }, { solicitud: otra }), false, "es de otra solicitud");

  await servicio.createSolicitudMessage(jefe, id, { imagen_data: FOTO, imagen_nombre: "a.png" });
  assert.equal(await ya({ imagen_data: FOTO }), true);
});

test("reconoce una nota de seguimiento, entera", async (t) => {
  const { jefe, servicio, id, ya } = await dosSolicitudes(t);
  await servicio.addSolicitudProcessComment(jefe, id, { comentario: "Proveedor: llega mañana" });
  assert.equal(await ya({ comentario: "Proveedor: llega mañana" }), true);
  assert.equal(await ya({ comentario: "llega mañana" }), false);
});

test("lo escrito hace dias no cuenta como repeticion", async (t) => {
  const { jefe, servicio, consultar, id, ya } = await dosSolicitudes(t);
  await servicio.createSolicitudMessage(jefe, id, { mensaje: "Falta" });
  await consultar("UPDATE solicitud_mensajes SET created_at = $1", [
    new Date(Date.now() - 2 * 86_400_000).toISOString(),
  ]);
  assert.equal(await ya({ mensaje: "Falta" }), false);
});

test("no le dice nada a quien no puede ver la solicitud", async (t) => {
  const { jefeAjeno, ya } = await dosSolicitudes(t);
  await assert.rejects(ya({ mensaje: "Hola" }, { actor: jefeAjeno }), { statusCode: 403 });
});
