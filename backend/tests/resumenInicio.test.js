// El resumen de Inicio. Una vez se cayo entero en produccion porque sus
// parametros iban en otro orden que sus marcadores: aca se consulta de verdad, y
// con PRUEBA_PG_URL tambien sobre PostgreSQL.

const test = require("node:test");
const assert = require("node:assert/strict");
const { abrirEscenario } = require("./apoyo/escenario");

const pedir = (servicio, actor, nombre) =>
  servicio.createSolicitud(actor, { items: [{ nombre_item: nombre, cantidad: 2 }] });

test("cuenta lo de cada empresa, equipo y fecha", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const resumen = require("../services/dashboardService");
  const empresas = require("../services/empresasService");
  const jefeForest = { ...jefe, equipo_id: empresas.getEquipoIdsByEmpresa("FOREST_SAINT")[0] };

  await pedir(servicio, jefe, "Cadena");
  const aceite = await pedir(servicio, jefe, "Aceite");
  await pedir(servicio, jefeForest, "Lima");
  await servicio.updateSolicitud(admin, aceite.id, { estado: "EN_DESPACHO" });

  const contar = async (actor, filtros) => {
    const { metricas, solicitudes_por_equipo: equipos, solicitudes_ultimos_7_dias: dias } =
      await resumen.getDashboardData(actor, filtros);
    return [
      metricas.solicitudes_pendientes,
      metricas.despachos_pendientes,
      equipos.reduce((suma, { total }) => suma + total, 0),
      dias.reduce((suma, { total }) => suma + total, 0),
    ];
  };
  assert.deepEqual(await contar(admin, { empresa: "MAULE_NORTE" }), [1, 1, 2, 2]);
  assert.deepEqual(await contar(admin, { empresa: "FOREST_SAINT" }), [1, 0, 1, 1]);
  assert.deepEqual(await contar(jefe, {}), [1, 1, 2, 2]);
  assert.deepEqual(await contar(admin, { empresa: "MAULE_NORTE", equipoId: jefe.equipo_id }), [1, 1, 2, 2]);
  assert.deepEqual(
    await contar(admin, { empresa: "MAULE_NORTE", fechaDesde: "2020-01-01", fechaHasta: "2020-01-07" }),
    [0, 0, 0, 0]
  );
  const { solicitudes_enviadas: ultimas } = await resumen.getDashboardData(jefe, {});
  assert.deepEqual(ultimas.map(({ repuesto }) => repuesto), ["Aceite", "Cadena"]);
});

test("lo que necesita accion: pendientes y productos detenidos, sin las archivadas", async (t) => {
  const { admin, jefe, servicio, consultar } = await abrirEscenario(t);
  const { getMyActions } = require("../services/dashboardService");
  const vieja = await pedir(servicio, jefe, "Cadena");
  const archivada = await pedir(servicio, jefe, "Lima");
  await servicio.archivarSolicitud(admin, archivada.id, true);
  for (const tabla of ["solicitudes", "solicitud_items"]) {
    await consultar(`UPDATE ${tabla} SET updated_at = $1`, ["2026-01-01 12:00:00"]);
  }

  const acciones = await getMyActions(admin, { empresa: "MAULE_NORTE" });
  assert.deepEqual(acciones.map(({ tipo }) => tipo).sort(), ["ITEM_ATRASADO", "SOLICITUD_PENDIENTE"]);
  assert.ok(acciones.every((una) => una.solicitud_id === vieja.id && una.prioridad === "alta"));
  assert.equal(acciones[0].solicitante, jefe.nombre);
  assert.deepEqual((await getMyActions(jefe, {})).map(({ tipo }) => tipo), ["ITEM_POR_GESTIONAR"]);
  assert.deepEqual(await getMyActions(admin, { empresa: "FOREST_SAINT" }), []);
});
