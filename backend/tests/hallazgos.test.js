// Las frases de "Lo importante" en Reportes: que digan lo que dicen los numeros
// y que callen cuando no hay con que afirmarlo.

const test = require("node:test");
const assert = require("node:assert/strict");

const cargar = () => {
  globalThis.window ??= { matchMedia: () => ({ matches: false, addEventListener() {} }) };
  return import("../../frontend/js/vistas/reportes/hallazgos.js");
};

const producto = (nombre, total, veces) => ({
  clave: nombre.toLowerCase(),
  nombre,
  unidad: "par",
  total_unidades: total,
  total_solicitudes: veces,
});
const equipo = (nombre, solicitudes, dias) => ({
  equipo: nombre,
  solicitudes,
  dias,
  productos: [{ nombre: "Guantes" }],
});
const base = (cambios = {}) => ({
  totales: { solicitudes: 30 },
  productos: [producto("Guantes", 90, 9), producto("Lima", 4, 3), producto("Casco", 3, 1)],
  atipicos: [],
  panorama: {
    anterior: {
      disponible: true,
      dias: 31,
      solicitudes: 20,
      productos: {
        guantes: { unidades: 45, veces: 5 },
        lima: { unidades: 20, veces: 6 },
        casco: { unidades: 1, veces: 1 },
      },
    },
    entregas: { dias: 4, sin_entregar: 2, mas_antigua: { id: 7, equipo: "Norte", dias: 12 } },
    equipos: [equipo("Norte", 20, 4), equipo("Sur", 10, 9)],
  },
  ...cambios,
});
const titulos = (lista) => lista.map(({ titulo }) => titulo);

test("dice qué cambió, quién espera y qué falta", async () => {
  const { hallazgos } = await cargar();
  const lista = hallazgos(base());
  assert.deepEqual(titulos(lista), [
    "Se pidió 50% más que antes",
    "2 solicitudes sin entregar",
    "Sur espera más que el resto",
    "Subió Guantes",
    "Bajó Lima",
    "Norte es quien más pide",
  ]);
  assert.equal(lista[0].texto, "30 solicitudes; en los 31 días anteriores fueron 20.");
  assert.equal(lista[1].enlace, "#/solicitudes/7");
  assert.match(lista[3].texto, /90 pares, 100% más que antes \(45\)/);
});

test("sin período anterior no compara", async () => {
  const { hallazgos, cambioDeProducto } = await cargar();
  const datos = base();
  datos.panorama.anterior = { disponible: false };
  assert.deepEqual(titulos(hallazgos(datos)), [
    "2 solicitudes sin entregar",
    "Sur espera más que el resto",
    "Norte es quien más pide",
  ]);
  assert.equal(cambioDeProducto(datos.productos[0], datos.panorama.anterior), null);
});

test("con uno o dos pedidos no se habla de alzas, y lo que no se pedía se marca", async () => {
  const { cambioDeProducto } = await cargar();
  const { anterior } = base().panorama;
  assert.equal(cambioDeProducto(producto("Casco", 3, 1), anterior), null);
  assert.deepEqual(cambioDeProducto(producto("Botas", 3, 1), anterior), { nuevo: true });
  assert.equal(cambioDeProducto({ ...producto("Guantes", 90, 9), unidad_en_conflicto: true }, anterior), null);
});
