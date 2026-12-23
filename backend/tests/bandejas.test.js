// La bandeja y sus contadores salen de la misma definicion. Antes "Urgentes"
// anunciaba 4 y al abrirla habia 14, y filtrar por "Pendientes" dejaba las demas
// en cero: un contador en el que no se puede confiar es peor que no tenerlo.

const test = require("node:test");
const assert = require("node:assert/strict");
const { abrirEscenario } = require("./apoyo/escenario");

const BANDEJAS = ["activas", "pendientes", "gestion", "despacho", "detenidas", "cerradas"];

async function pedir(servicio, actor, ...nombres) {
  return servicio.createSolicitud(actor, {
    items: nombres.map((nombre) => ({ nombre_item: nombre, cantidad: 1 })),
  });
}

async function unaDeCada({ admin, jefe, servicio, consultar }) {
  const pendiente = await pedir(servicio, jefe, "Guantes de nitrilo");
  const gestion = await pedir(servicio, jefe, "Aceite hidráulico 68", "Cadena");
  const aprobada = await pedir(servicio, jefe, "Lima redonda");
  const despacho = await pedir(servicio, jefe, "Filtro de aire");
  const entregada = await pedir(servicio, jefe, "Batería");
  const rechazada = await pedir(servicio, jefe, "Extintor");
  const archivada = await pedir(servicio, jefe, "Casco");
  const detenida = await pedir(servicio, jefe, "Grasa");

  await servicio.updateSolicitudItem(admin, gestion.id, gestion.items[0].id, {
    estado_item: "GESTIONADO",
  });
  await servicio.updateSolicitud(admin, aprobada.id, { estado: "APROBADO" });
  await servicio.updateSolicitud(admin, despacho.id, { estado: "EN_DESPACHO" });
  await servicio.updateSolicitud(admin, entregada.id, { estado: "ENTREGADO" });
  await servicio.updateSolicitud(admin, rechazada.id, { estado: "RECHAZADO" });
  await servicio.archivarSolicitud(admin, archivada.id, true);
  await consultar(
    "UPDATE solicitudes SET updated_at = '2026-01-05 12:00:00', created_at = '2026-01-05 12:00:00' WHERE id = $1",
    [detenida.id]
  );
  return { pendiente, gestion, aprobada, despacho, entregada, rechazada, archivada, detenida };
}

test("cada contador dice exactamente lo que aparece al abrir la bandeja", async (t) => {
  const escenario = await abrirEscenario(t);
  const { admin, servicio } = escenario;
  await unaDeCada(escenario);

  const { bandejas } = await servicio.contarBandejas(admin, {});
  assert.deepEqual(bandejas, {
    activas: 5,
    pendientes: 2,
    gestion: 2,
    despacho: 1,
    detenidas: 1,
    cerradas: 3,
  });

  for (const bandeja of BANDEJAS) {
    const { total, data } = await servicio.listSolicitudes(admin, { bandeja });
    assert.equal(total, bandejas[bandeja], `el contador de ${bandeja} no calza con su lista`);
    assert.equal(data.length, total);
  }
});

test("los contadores no cambian al elegir una bandeja", async (t) => {
  const escenario = await abrirEscenario(t);
  const { admin, servicio } = escenario;
  await unaDeCada(escenario);

  const sinFiltro = await servicio.contarBandejas(admin, {});
  const conFiltro = await servicio.contarBandejas(admin, {
    bandeja: "pendientes",
    estado: "PENDIENTE",
  });
  assert.deepEqual(conFiltro.bandejas, sinFiltro.bandejas);
});

test("una solicitud rechazada o archivada deja de estar activa", async (t) => {
  const escenario = await abrirEscenario(t);
  const { admin, servicio } = escenario;
  const { rechazada, archivada } = await unaDeCada(escenario);

  const ids = async (bandeja) =>
    (await servicio.listSolicitudes(admin, { bandeja })).data.map((solicitud) => solicitud.id);
  const activas = await ids("activas");
  const cerradas = await ids("cerradas");
  for (const { id } of [rechazada, archivada]) {
    assert.ok(!activas.includes(id));
    assert.ok(cerradas.includes(id));
  }
});

test("una bandeja que no existe se rechaza en vez de mostrar todo", async (t) => {
  const { admin, servicio } = await abrirEscenario(t);
  await assert.rejects(servicio.listSolicitudes(admin, { bandeja: "otra" }), { statusCode: 400 });
});

test("la busqueda encuentra sin tildes, por varias palabras y por numero", async (t) => {
  const escenario = await abrirEscenario(t);
  const { admin, jefe, servicio } = escenario;
  const { gestion, detenida } = await unaDeCada(escenario);

  const buscar = async (texto) =>
    (await servicio.listSolicitudes(admin, { texto })).data.map((solicitud) => solicitud.id);
  assert.deepEqual(await buscar("hidraulico"), [gestion.id]);
  assert.deepEqual(await buscar("ACEITE HIDRÁULICO"), [gestion.id]);
  assert.deepEqual(await buscar(`cadena ${jefe.nombre.split(" ")[0]}`), [gestion.id]);
  assert.deepEqual(await buscar(`#${detenida.id}`), [detenida.id]);
  assert.deepEqual(await buscar("aceite extintor"), []);
  // El % es un comodin de SQL: escrito por una persona es solo un signo.
  assert.deepEqual(await buscar("%"), []);
});

test("faena solo ve y cuenta lo de su equipo", async (t) => {
  const escenario = await abrirEscenario(t);
  const { jefeAjeno, servicio } = escenario;
  await unaDeCada(escenario);

  const { bandejas } = await servicio.contarBandejas(jefeAjeno, {});
  assert.deepEqual(Object.values(bandejas), BANDEJAS.map(() => 0));
  assert.equal((await servicio.listSolicitudes(jefeAjeno, {})).total, 0);
});

test("la marca cambia cuando algo se mueve, y si no, no", async (t) => {
  const escenario = await abrirEscenario(t);
  const { admin, jefe, servicio } = escenario;
  const { pendiente } = await unaDeCada(escenario);

  const marca = async () => (await servicio.contarBandejas(admin, {})).marca;
  const antes = await marca();
  assert.equal(await marca(), antes);
  await servicio.createSolicitudMessage(jefe, pendiente.id, { mensaje: "¿Cuándo llega?" });
  assert.notEqual(await marca(), antes);
});

test("un equipo no puede archivar la solicitud de otro", async (t) => {
  const { admin, jefe, jefeAjeno, servicio } = await abrirEscenario(t);
  const solicitud = await pedir(servicio, jefe, "Guantes");

  await assert.rejects(servicio.archivarSolicitud(jefeAjeno, solicitud.id, true), {
    statusCode: 403,
  });
  await servicio.archivarSolicitud(admin, solicitud.id, true);
  assert.equal((await servicio.getSolicitudDetail(admin, solicitud.id)).archivado, true);
  await servicio.archivarSolicitud(admin, solicitud.id, false);

  const detalle = await servicio.getSolicitudDetail(admin, solicitud.id);
  assert.equal(detalle.archivado, false);
  assert.deepEqual(detalle.historial.slice(-2).map((evento) => evento.accion), [
    "SOLICITUD_ARCHIVADA",
    "SOLICITUD_RESTAURADA",
  ]);
});

test("el historial se puede leer de lo ultimo a lo primero", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const solicitud = await pedir(servicio, jefe, "Guantes");
  for (const nota of ["primera", "segunda", "tercera"]) {
    await servicio.addSolicitudProcessComment(admin, solicitud.id, { comentario: nota });
  }

  const leer = async (filtros) => servicio.getSolicitudHistory(admin, solicitud.id, filtros);
  const reciente = await leer({ orden: "reciente", limit: 2 });
  assert.match(reciente.data[0].detalle, /tercera/);
  assert.match(reciente.data[1].detalle, /segunda/);
  assert.equal(reciente.meta.total, 4);
  assert.match((await leer({ limit: 2 })).data[1].detalle, /primera/);
});
