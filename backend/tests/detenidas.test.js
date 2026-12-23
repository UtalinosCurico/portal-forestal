// El recordatorio de lo que nadie ha tomado: uno por solicitud y por dia.

const test = require("node:test");
const assert = require("node:assert/strict");
const { abrirEscenario } = require("./apoyo/escenario");

test("una solicitud detenida se avisa una vez al dia y dice lo que pasa", async (t) => {
  const { admin, jefe, servicio, consultar } = await abrirEscenario(t);
  const avisos = require("../services/notificacionesService");
  const { notifyStaleItems } = require("../services/staleSolicitudesJob");

  const pedir = (...nombres) =>
    servicio.createSolicitud(jefe, {
      items: nombres.map((nombre_item) => ({ nombre_item, cantidad: 1 })),
    });
  // Cada una con la fecha de sus productos, como si nadie las hubiera tocado.
  const envejecer = async ({ id }, fecha) => {
    for (const tabla of ["solicitudes WHERE id", "solicitud_items WHERE solicitud_id"]) {
      const [nombre, columna] = tabla.split(" WHERE ");
      await consultar(`UPDATE ${nombre} SET created_at = $1, updated_at = $1 WHERE ${columna} = $2`, [fecha, id]);
    }
  };
  const hace = (dias) =>
    new Date(Date.now() - (dias * 24 + 1) * 3600 * 1000).toISOString().slice(0, 19).replace("T", " ");

  const detenida = await pedir("Guantes", "Aceite", "Cadena");
  await envejecer(detenida, hace(9));
  const archivada = await pedir("Pernos");
  await servicio.archivarSolicitud(admin, archivada.id, true);
  await envejecer(archivada, hace(9));
  const reciente = await pedir("Lima");
  await envejecer(reciente, hace(2));
  await avisos.markManyAsRead(admin);

  assert.deepEqual(await notifyStaleItems(), { notified: 1, skipped: false });
  const [aviso, ...otros] = await avisos.listNotificaciones(admin, { soloNoLeidas: 1 });
  assert.equal(otros.length, 0);
  assert.equal(aviso.titulo, "Solicitud detenida");
  assert.equal(Number(aviso.referencia_id), detenida.id);
  assert.match(aviso.mensaje, /^Equipo: .+ \| Repuesto: Guantes y 2 más \| Lleva 9 días sin movimiento$/);

  // Otro arranque del servidor el mismo dia no repite nada, aunque ya se leyera.
  await avisos.markManyAsRead(admin);
  assert.deepEqual(await notifyStaleItems(), { notified: 0, skipped: false });
  assert.equal((await avisos.listNotificaciones(admin, { soloNoLeidas: 1 })).length, 0);

  // Al dia siguiente, si sigue igual, se recuerda de nuevo.
  await consultar("UPDATE notificaciones SET created_at = $1 WHERE tipo = 'SOLICITUD_DETENIDA'", [hace(1)]);
  assert.deepEqual(await notifyStaleItems(), { notified: 1, skipped: false });

  // La faena no recibe el recordatorio: es trabajo de la oficina.
  const enFaena = await avisos.listNotificaciones(jefe, { soloNoLeidas: 1 });
  assert.equal(enFaena.filter(({ tipo }) => tipo === "SOLICITUD_DETENIDA").length, 0);
});
