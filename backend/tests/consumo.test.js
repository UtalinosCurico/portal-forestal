// El reporte de consumo se usa para decidir cuanto pedir. Se saltaba las semanas
// en que no se pidio nada: un equipo que pide semana por medio parecia pedir
// todas, y lo tipico salia al doble.

const test = require("node:test");
const assert = require("node:assert/strict");
const { abrirEscenario } = require("./apoyo/escenario");

async function pedirEl({ jefe, servicio, consultar }, fecha, cantidad) {
  const { id } = await servicio.createSolicitud(jefe, {
    items: [{ nombre_item: "Guantes de cuero", cantidad, unidad_medida: "par" }],
  });
  await consultar("UPDATE solicitudes SET created_at = $1, updated_at = $1 WHERE id = $2", [fecha, id]);
  return id;
}

test("las semanas sin pedidos cuentan como cero", async (t) => {
  const escenario = await abrirEscenario(t);
  const { getConsumo } = require("../services/consumoService");
  await pedirEl(escenario, "2026-01-05 15:00:00", 10);
  await pedirEl(escenario, "2026-01-19 15:00:00", 10);

  const { periodo, productos, serie_general: serie } = await getConsumo(escenario.admin, {
    fechaDesde: "2026-01-01",
    fechaHasta: "2026-02-01",
    agrupacion: "semana",
  });
  assert.deepEqual(periodo.etiquetas, ["5 - 11 ene", "12 - 18 ene", "19 - 25 ene", "26 ene - 1 feb"]);
  assert.deepEqual(serie, [10, 0, 10, 0]);
  assert.deepEqual(productos[0].serie, [10, 0, 10, 0]);
  assert.equal(productos[0].tipico, 5);
  assert.equal(periodo.incompleto, null);
});

test("los meses sin pedidos tampoco se saltan, y el que sigue abierto se marca", async (t) => {
  const escenario = await abrirEscenario(t);
  const { getConsumo } = require("../services/consumoService");
  await pedirEl(escenario, "2026-01-05 15:00:00", 4);
  await pedirEl(escenario, "2026-04-02 15:00:00", 6);

  const { periodo, serie_general: serie } = await getConsumo(escenario.admin, {
    fechaDesde: "2026-01-01",
    fechaHasta: "2026-04-15",
    agrupacion: "mes",
  });
  assert.deepEqual(periodo.claves, ["2026-01", "2026-02", "2026-03", "2026-04"]);
  assert.deepEqual(serie, [4, 0, 0, 6]);
  assert.equal(periodo.incompleto, "2026-04");
});

test("un pedido de la noche queda en su dia de Chile", async (t) => {
  const escenario = await abrirEscenario(t);
  const { getConsumo, getPedidosDeProducto } = require("../services/consumoService");
  // Domingo 11 a las 22:00 en Chile: en la base ya es lunes 12.
  await pedirEl(escenario, "2026-01-12 01:00:00", 3);

  const filtros = { fechaDesde: "2026-01-05", fechaHasta: "2026-01-11", agrupacion: "semana" };
  const { periodo } = await getConsumo(escenario.admin, filtros);
  assert.deepEqual(periodo.etiquetas, ["5 - 11 ene"]);

  const { pedidos } = await getPedidosDeProducto(escenario.admin, { clave: "guantes de cuero" });
  assert.equal(pedidos[0].fecha_corta, "11 ene");
});

test("cada pedido de un producto, del mas nuevo al mas antiguo", async (t) => {
  const escenario = await abrirEscenario(t);
  const { getPedidosDeProducto, getPedidosDetalle } = require("../services/consumoService");
  // Miercoles, martes, lunes y domingo: por el nombre del dia saldrian en otro orden.
  await pedirEl(escenario, "2026-01-07 15:00:00", 1);
  await pedirEl(escenario, "2026-02-03 15:00:00", 2);
  await pedirEl(escenario, "2026-03-02 15:00:00", 3);
  await pedirEl(escenario, "2026-04-05 15:00:00", 4);

  const { pedidos } = await getPedidosDeProducto(escenario.admin, { clave: "guantes de cuero" });
  assert.deepEqual(pedidos.map(({ cantidad }) => cantidad), [4, 3, 2, 1]);
  const detalle = await getPedidosDetalle(escenario.admin, {});
  assert.deepEqual(detalle.map(({ cantidad }) => cantidad), [1, 2, 3, 4]);
});

test("con un año de pedidos se ven las temporadas", async (t) => {
  const escenario = await abrirEscenario(t);
  const { getConsumo } = require("../services/consumoService");
  for (let mes = 1; mes <= 12; mes += 1) {
    await pedirEl(escenario, `2025-${String(mes).padStart(2, "0")}-15 15:00:00`, mes === 7 ? 30 : mes);
  }
  const { analisis } = await getConsumo(escenario.admin, { fechaHasta: "2025-12-31" });
  assert.equal(analisis.estacionalidad.disponible, true);
  assert.equal(analisis.estacionalidad.mes_peak.mes, "julio");
  assert.equal(analisis.estacionalidad.mes_mas_bajo.mes, "enero");
});

test("sin pedidos no hay periodos ni error", async (t) => {
  const escenario = await abrirEscenario(t);
  const { getConsumo } = require("../services/consumoService");
  const { periodo, productos } = await getConsumo(escenario.admin, {
    fechaDesde: "2020-01-01",
    fechaHasta: "2020-02-01",
    agrupacion: "semana",
  });
  assert.deepEqual([periodo.claves, periodo.incompleto, productos], [[], null, []]);
});
