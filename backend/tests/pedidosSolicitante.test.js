const test = require("node:test");
const assert = require("node:assert/strict");
const ExcelJS = require("exceljs");
const {
  hojaPedidosDetalle,
  hojaPorSolicitanteMes,
} = require("../services/consumoExcelService");

const pedidos = [
  { producto: "Guantes de cuero", mes_clave: "2026-01", mes: "Enero 2026", fecha_corta: "05-01-2026", cantidad: 10, unidad: "par", solicitante: "Ana", equipo: "Equipo 1", solicitud_id: 1, nombre_escrito: "guantes" },
  { producto: "Guantes de cuero", mes_clave: "2026-01", mes: "Enero 2026", fecha_corta: "20-01-2026", cantidad: 5, unidad: "par", solicitante: "Ana", equipo: "Equipo 1", solicitud_id: 2, nombre_escrito: "guante" },
  { producto: "Guantes de cuero", mes_clave: "2026-03", mes: "Marzo 2026", fecha_corta: "02-03-2026", cantidad: 4, unidad: "par", solicitante: "Luis", equipo: "Equipo 2", solicitud_id: 3, nombre_escrito: "guantes cuero" },
  { producto: "Aceite", mes_clave: "2026-03", mes: "Marzo 2026", fecha_corta: "03-03-2026", cantidad: 20, unidad: "lt", solicitante: "Ana", equipo: "Equipo 1", solicitud_id: 4, nombre_escrito: "aceite" },
];

test("detalle: una fila por pedido con solicitante y mes", () => {
  const libro = new ExcelJS.Workbook();
  hojaPedidosDetalle(libro, pedidos);
  const s = libro.getWorksheet("Pedidos (detalle)");
  assert.equal(s.getCell(4, 3).value, "Guantes de cuero");
  assert.equal(s.getCell(4, 6).value, "Ana");
  assert.equal(s.getCell(7, 4).value, 20);
  assert.equal(s.actualRowCount, 3 + pedidos.length);
});

test("tabla cruzada suma por producto, solicitante y mes", () => {
  const libro = new ExcelJS.Workbook();
  hojaPorSolicitanteMes(libro, pedidos);
  const s = libro.getWorksheet("Por solicitante y mes");
  const enc = s.getRow(3).values.slice(1);
  assert.deepEqual(enc, ["Producto", "Solicitante", "Enero 2026", "Marzo 2026", "Total"]);
  const filas = [4, 5, 6].map((r) => s.getRow(r).values.slice(1));
  assert.deepEqual(filas, [
    ["Aceite", "Ana", 0, 20, 20],
    ["Guantes de cuero", "Ana", 15, 0, 15],
    ["Guantes de cuero", "Luis", 0, 4, 4],
  ]);
});

test("sin pedidos no se cae", () => {
  const libro = new ExcelJS.Workbook();
  hojaPedidosDetalle(libro, []);
  hojaPorSolicitanteMes(libro, []);
  assert.ok(libro.getWorksheet("Por solicitante y mes"));
});
