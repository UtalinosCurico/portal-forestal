// La lectura simple de Reportes: comparar con antes, cuanto demora y que pide
// cada equipo. Son cifras para tomar decisiones, asi que se comprueban a mano.

const test = require("node:test");
const assert = require("node:assert/strict");
const { abrirEscenario } = require("./apoyo/escenario");
const { diasEntre, medirEntregas, periodoAnterior } = require("../utils/panorama");

test("el período anterior son los mismos días, justo antes", () => {
  assert.deepEqual(periodoAnterior({ fechaDesde: "2026-10-01", fechaHasta: "2026-10-31" }, "2026-12-23"), {
    dias: 31,
    fechaDesde: "2026-08-31",
    fechaHasta: "2026-09-30",
  });
  // "Hasta" en el futuro: solo se compara lo que ya paso.
  assert.equal(periodoAnterior({ fechaDesde: "2026-12-01", fechaHasta: "2026-12-31" }, "2026-12-10").dias, 10);
  assert.equal(periodoAnterior({ fechaDesde: "" }, "2026-12-23"), null);
  assert.equal(periodoAnterior({ fechaDesde: "2027-01-05" }, "2026-12-23"), null);
});

test("la demora se cuenta en días de Chile y no se inventa con pocas entregas", () => {
  // Las 22:00 del domingo en Chile ya son lunes en la base.
  assert.equal(diasEntre("2026-01-12T01:00:00Z", "2026-01-12T15:00:00Z"), 1);
  const entregada = (id, dias) => ({
    id,
    equipo: "A",
    estado: "ENTREGADO",
    created_at: "2026-01-05T15:00:00Z",
    received_at: new Date(Date.parse("2026-01-05T15:00:00Z") + dias * 86_400_000).toISOString(),
  });
  const abierta = { id: 9, equipo: "B", estado: "PENDIENTE", created_at: "2026-01-01T15:00:00Z" };
  const ahora = new Date("2026-01-20T15:00:00Z");
  assert.equal(medirEntregas([entregada(1, 2), entregada(2, 3)], ahora).dias, null);
  assert.deepEqual(medirEntregas([entregada(1, 2), entregada(2, 3), entregada(3, 30), abierta], ahora), {
    entregadas: 3,
    dias: 3,
    sin_entregar: 1,
    mas_antigua: { id: 9, equipo: "B", dias: 19 },
  });
});

test("el reporte compara con antes y separa por equipo", async (t) => {
  const { admin, jefe, jefeAjeno, servicio, consultar } = await abrirEscenario(t);
  const { getReporte } = require("../services/consumoService");
  const pedir = async (quien, fecha, nombre, cantidad, estado = "PENDIENTE") => {
    const { id } = await servicio.createSolicitud(quien, {
      items: [{ nombre_item: nombre, cantidad, unidad_medida: "par" }],
    });
    await consultar("UPDATE solicitudes SET created_at = $1, updated_at = $1, estado = $2 WHERE id = $3", [fecha, estado, id]);
    return id;
  };
  const filtros = { fechaDesde: "2026-02-02", fechaHasta: "2026-02-15", agrupacion: "semana" };

  await pedir(jefe, "2026-01-20 15:00:00", "Guantes de cuero", 5);
  await pedir(jefe, "2026-02-03 15:00:00", "Guantes de cuero", 10);
  await pedir(jefe, "2026-02-10 15:00:00", "Guantes de cuero", 10);
  await pedir(jefeAjeno, "2026-02-11 15:00:00", "Antiparras", 2);
  await pedir(jefeAjeno, "2026-02-11 15:00:00", "Antiparras", 90, "RECHAZADO");

  // El portal partio dentro del periodo anterior: comparar seria enganoso.
  assert.equal((await getReporte(admin, filtros)).panorama.anterior.disponible, false);

  await pedir(jefe, "2025-12-10 15:00:00", "Guantes de cuero", 1);
  const { panorama, productos } = await getReporte(admin, filtros);
  const { anterior, equipos, serie_solicitudes: serie, entregas } = panorama;
  const guantes = productos.find(({ nombre }) => nombre === "Guantes de cuero");

  assert.equal(anterior.disponible, true);
  assert.equal(anterior.dias, 14);
  assert.equal(anterior.solicitudes, 1);
  assert.deepEqual(anterior.productos[guantes.clave], { unidades: 5, veces: 1 });
  assert.equal(guantes.total_unidades, 20);
  assert.deepEqual(serie, [1, 2], "la rechazada no cuenta");
  assert.equal(entregas.sin_entregar, 3);

  assert.equal(equipos.length, 2);
  assert.deepEqual(
    equipos.map(({ solicitudes, participacion, antes }) => [solicitudes, participacion, antes]),
    [[2, 67, 1], [1, 33, 0]]
  );
  assert.deepEqual(equipos[0].productos, [
    { nombre: "Guantes de cuero", unidad: "par", veces: 2, unidades: 20 },
  ]);
  assert.equal((await getReporte(admin, { ...filtros, fechaDesde: "" })).panorama.anterior.disponible, false);
});
