// El catalogo que completa los nombres al pedir: junta lo que es lo mismo, no
// inventa parecidos y no le muestra a una empresa lo que pide la otra.

const test = require("node:test");
const assert = require("node:assert/strict");
const { abrirEscenario } = require("./apoyo/escenario");

const pedir = (servicio, actor, ...nombres) =>
  servicio.createSolicitud(actor, {
    items: nombres.map((nombre) =>
      typeof nombre === "string" ? { nombre_item: nombre, cantidad: 1 } : { cantidad: 1, ...nombre }
    ),
  });

test("lo mismo escrito distinto se guarda con el nombre de siempre", async (t) => {
  const { jefe, servicio } = await abrirEscenario(t);
  await pedir(servicio, jefe, "Papel higiénico");
  const { items } = await pedir(
    servicio,
    jefe,
    "PAPEL  HIGIENICO",
    "papel-higienico jumbo",
    "FILTRO DE ACEITE PQS 12V"
  );
  assert.deepEqual(
    items.map((item) => item.nombre_item),
    ["Papel higiénico", "Papel-higienico jumbo", "Filtro de aceite PQS 12V"]
  );
  const agregado = await servicio.createSolicitudItem(jefe, (await pedir(servicio, jefe, "Lima")).id, {
    nombre_item: "papel higienico",
    cantidad: 2,
  });
  assert.equal(agregado.item.nombre_item, "Papel higiénico");
});

test("sugiere lo del equipo primero, lo de la empresa despues y nada de la otra", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const empresas = require("../services/empresasService");
  const propia = empresas.getEmpresaByEquipoId(jefe.equipo_id);
  const equipos = await require("../db/database").all("SELECT id FROM equipos ORDER BY id");
  const vecino = equipos.find(
    ({ id }) => Number(id) !== Number(jefe.equipo_id) && empresas.getEmpresaByEquipoId(id) === propia
  );
  const ajeno = equipos.find(({ id }) => empresas.getEmpresaByEquipoId(id) !== propia);
  assert.ok(vecino && ajeno, "el escenario necesita equipos de las dos empresas");

  await pedir(servicio, jefe, { nombre_item: "Guantes de nitrilo", unidad_medida: "pares" });
  for (let i = 0; i < 3; i += 1) {
    await servicio.createSolicitud(admin, {
      equipo_id: vecino.id,
      items: [{ nombre_item: "Lima redonda", cantidad: 1, codigo_referencia: "L-7" }],
    });
  }
  await servicio.createSolicitud(admin, {
    equipo_id: ajeno.id,
    items: [{ nombre_item: "Cosa de la otra empresa", cantidad: 1 }],
  });

  const lista = await servicio.listProductosFrecuentes(jefe, { empresa: "FOREST_SAINT", equipo_id: ajeno.id });
  assert.deepEqual(lista.map((p) => [p.nombre, p.veces]), [["Guantes de nitrilo", 1], ["Lima redonda", 0]]);
  assert.equal(lista[0].unidad_medida, "pares");
  assert.equal(lista[1].codigo_referencia, null, "el numero de parte de otro equipo no se adivina");
});

test("un error de tecleo no se sugiere, y dos medidas distintas si", async (t) => {
  const { jefe, servicio } = await abrirEscenario(t);
  for (let i = 0; i < 4; i += 1) {
    await pedir(servicio, jefe, "Guantes de nitrilo", "Cadena 18 pulgadas");
  }
  await pedir(servicio, jefe, "Guantes de nitirlo", "Cadena 20 pulgadas");
  const nombres = (await servicio.listProductosFrecuentes(jefe)).map((p) => p.nombre).sort();
  assert.deepEqual(nombres, ["Cadena 18 pulgadas", "Cadena 20 pulgadas", "Guantes de nitrilo"]);
});

test("pedir con el nombre que puso un admin no parte el producto en dos", async (t) => {
  const { admin, jefe, servicio } = await abrirEscenario(t);
  const nombres = require("../services/productoAliasService");
  await pedir(servicio, jefe, "Confort");
  await nombres.setNombrePersonalizado(admin, { clave: "confort", nombre: "Papel higiénico jumbo" });
  await pedir(servicio, jefe, "Papel higiénico jumbo");

  const [producto, ...otros] = await servicio.listProductosFrecuentes(jefe);
  assert.equal(otros.length, 0);
  assert.equal(producto.nombre, "Papel higiénico jumbo");
  assert.equal(producto.veces, 2);
  assert.deepEqual(producto.variantes, ["confort"], "quien escriba confort lo encuentra");
});

test("completa y encuentra aunque este mal escrito, pero no confunde medidas", async () => {
  const { buscarProductos, loQueFalta, productoIgual, quisoDecir } = await import(
    "../../frontend/js/compartido/coincidencias.js"
  );
  const productos = [
    { nombre: "Papel higiénico", variantes: ["confort"] },
    { nombre: "Guantes de nitrilo" },
    { nombre: "Aceite hidráulico 68" },
    { nombre: "Aceite de cadena" },
    { nombre: "Cadena 18 pulgadas" },
    { nombre: "Cadena 20 pulgadas" },
    { nombre: 'Manguera hidráulica 1/2"' },
  ];
  const nombres = (texto) => buscarProductos(productos, texto).map((p) => p.nombre);
  assert.deepEqual(nombres("guan"), ["Guantes de nitrilo"]);
  assert.deepEqual(nombres("guante de nitirlo"), ["Guantes de nitrilo"]);
  assert.deepEqual(nombres("confor"), ["Papel higiénico"]);
  assert.deepEqual(nombres("cadena"), ["Cadena 18 pulgadas", "Cadena 20 pulgadas", "Aceite de cadena"]);
  assert.deepEqual(nombres("cadena 22"), []);
  assert.deepEqual(nombres("nitrilo guantes"), ["Guantes de nitrilo"]);
  assert.deepEqual(nombres("  "), []);

  assert.equal(loQueFalta(productos, "papel HIG"), "iénico");
  assert.equal(loQueFalta(productos, "p"), "");
  assert.equal(loQueFalta(productos, "zzz"), "");

  assert.equal(productoIgual(productos, "PAPEL-HIGIENICO")?.nombre, "Papel higiénico");
  assert.equal(productoIgual(productos, "Confort")?.nombre, "Papel higiénico");
  assert.equal(productoIgual(productos, "papel"), null);

  assert.equal(quisoDecir(productos, "papel hig")?.nombre, "Papel higiénico");
  assert.equal(quisoDecir(productos, "aceite"), null, "puede ser mas de uno: no pregunta");
  assert.equal(quisoDecir(productos, "cadena 22"), null, "otra medida es otro producto");
  assert.equal(quisoDecir(productos, "Papel higiénico"), null);
});

test("las unidades escritas a la rapida quedan completas", async () => {
  const { unidadPara } = await import("../../frontend/js/compartido/unidades.js");
  assert.equal(unidadPara(3, "und"), "unidades");
  assert.equal(unidadPara(1, "Lts"), "litro");
  assert.equal(unidadPara(2, "talla 42"), "talla 42");
});
