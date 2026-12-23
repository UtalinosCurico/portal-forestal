// El buscador general llego a produccion con dos fallas: no encontraba
// "hidraulico" si alguien habia escrito "hidráulico", y tenia una consulta para
// cada base. Ahora usa el mismo filtro que la lista de solicitudes.

const test = require("node:test");
const assert = require("node:assert/strict");
const { abrirEscenario } = require("./apoyo/escenario");

async function preparar(t) {
  const escenario = await abrirEscenario(t);
  const { servicio, jefe } = escenario;
  const { searchAll } = require("../services/searchService");
  const pedir = (...nombres) =>
    servicio.createSolicitud(jefe, {
      items: nombres.map((nombre) => ({ nombre_item: nombre, cantidad: 1 })),
    });
  const ids = (resultado) => resultado.solicitudes.map((fila) => fila.id);
  return { ...escenario, searchAll, pedir, ids };
}

test("encuentra sin tildes, por producto que no es el primero y por numero", async (t) => {
  const { admin, searchAll, pedir, ids } = await preparar(t);
  const aceite = await pedir("Guantes de nitrilo", "Aceite hidráulico 68");
  const cadena = await pedir("Cadena de motosierra");

  assert.deepEqual(ids(await searchAll(admin, { q: "hidraulico" })), [aceite.id]);
  assert.deepEqual(ids(await searchAll(admin, { q: "ACEITE HIDRÁULICO" })), [aceite.id]);
  assert.deepEqual(ids(await searchAll(admin, { q: `#${cadena.id}` })), [cadena.id]);
  assert.equal(ids(await searchAll(admin, { q: String(cadena.id) }))[0], cadena.id);

  const [fila] = (await searchAll(admin, { q: "cadena" })).solicitudes;
  assert.equal(fila.estado, "PENDIENTE");
  assert.match(fila.producto, /Cadena/);
  assert.ok(fila.equipo && fila.solicitante);
});

test("faena no ve lo de otros equipos ni la lista de personas", async (t) => {
  const { jefe, jefeAjeno, admin, searchAll, pedir, ids } = await preparar(t);
  const { id } = await pedir("Aceite hidráulico");

  const propia = await searchAll(jefe, { q: "aceite" });
  assert.deepEqual(ids(propia), [id]);
  assert.deepEqual(propia.usuarios, []);
  assert.deepEqual(ids(await searchAll(jefeAjeno, { q: "aceite" })), []);
  assert.deepEqual(ids(await searchAll(jefeAjeno, { q: `#${id}` })), []);

  const { usuarios } = await searchAll(admin, { q: "jefe de faena" });
  assert.ok(usuarios.some((persona) => persona.id === jefe.id));
  assert.ok(usuarios.every((persona) => !("password_hash" in persona)));
});

test("con una empresa elegida no aparece nada de la otra", async (t) => {
  const { admin, jefe, searchAll, pedir, ids } = await preparar(t);
  const empresas = require("../services/empresasService");
  const { id } = await pedir("Aceite hidráulico");
  const propia = empresas.getEmpresaByEquipoId(jefe.equipo_id);
  const otra = (await empresas.listEmpresas()).find((empresa) => empresa.id !== propia).id;

  assert.deepEqual(ids(await searchAll(admin, { q: "aceite", empresa: propia })), [id]);
  const ajeno = await searchAll(admin, { q: "aceite", empresa: otra });
  assert.deepEqual(ids(ajeno), []);
  const personas = (await searchAll(admin, { q: "jefe de faena", empresa: otra })).usuarios;
  assert.ok(!personas.some((persona) => persona.id === jefe.id));
});

test("con una sola letra pide mas, sin caerse", async (t) => {
  const { admin, searchAll } = await preparar(t);
  await assert.rejects(searchAll(admin, { q: "a" }), { statusCode: 400 });
  assert.deepEqual((await searchAll(admin, { q: "%%" })).solicitudes, []);
});
