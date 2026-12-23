// Las reglas de la pantalla de Solicitudes que no dependen del navegador: que
// puede hacer cada rol, como se nombra lo pedido y como se suma lo que falta.

const test = require("node:test");
const assert = require("node:assert/strict");

const CARPETA = "../../frontend/js/vistas/solicitudes";
const solicitud = (estado, estados = ["POR_GESTIONAR", "POR_GESTIONAR"]) => ({
  estado,
  items: estados.map((estado_item, indice) => ({ id: indice + 1, estado_item })),
});

test("cada rol ve solo lo que puede hacer", async () => {
  const { permisosSobre } = await import(`${CARPETA}/permisos.js`);

  const pendiente = solicitud("PENDIENTE");
  assert.equal(permisosSobre(pendiente, "ADMIN").gestionar, true);
  assert.equal(permisosSobre(pendiente, "OPERADOR").gestionar, false);
  assert.equal(permisosSobre(pendiente, "OPERADOR").agregarProductos, true);
  assert.equal(permisosSobre(pendiente, "OPERADOR").editarComentario, true);
  assert.equal(permisosSobre(pendiente, "MECANICO").anotar, false);
  assert.equal(permisosSobre(pendiente, "JEFE_FAENA").anotar, true);

  // El ultimo producto no se quita: para eso se elimina la solicitud.
  assert.equal(permisosSobre(solicitud("PENDIENTE", ["POR_GESTIONAR"]), "ADMIN").quitarProductos, false);

  const enGestion = solicitud("EN_REVISION");
  assert.equal(permisosSobre(enGestion, "ADMIN").agregarProductos, false);
  assert.equal(permisosSobre(enGestion, "OPERADOR").editarComentario, false);
  assert.equal(permisosSobre(enGestion, "OPERADOR").editarProductos, true);

  const entregada = solicitud("ENTREGADO", ["ENTREGADO"]);
  assert.equal(permisosSobre(entregada, "OPERADOR").editarProductos, false);
  assert.equal(permisosSobre(entregada, "SUPERVISOR").editarProductos, true);
});

test("el boton principal es el paso que sigue para esa persona", async () => {
  const { pasoSiguiente } = await import(`${CARPETA}/permisos.js`);
  const paso = (estado, rol) => pasoSiguiente(solicitud(estado), rol)?.estado ?? null;

  assert.equal(paso("PENDIENTE", "ADMIN"), "EN_REVISION");
  assert.equal(paso("EN_REVISION", "SUPERVISOR"), "EN_DESPACHO");
  assert.equal(paso("EN_DESPACHO", "ADMIN"), "ENTREGADO");
  assert.equal(paso("ENTREGADO", "ADMIN"), null);
  assert.equal(paso("RECHAZADO", "ADMIN"), null);
  // Faena solo confirma lo que llego.
  assert.equal(paso("PENDIENTE", "JEFE_FAENA"), null);
  assert.equal(paso("EN_DESPACHO", "OPERADOR"), "ENTREGADO");
});

test("se pregunta antes de un cambio que arrastra a los productos", async () => {
  const { preguntaAntesDe } = await import(`${CARPETA}/permisos.js`);

  assert.equal(preguntaAntesDe(solicitud("PENDIENTE"), "EN_REVISION", "ADMIN"), null);
  const despacho = preguntaAntesDe(
    solicitud("EN_REVISION", ["POR_GESTIONAR", "GESTIONADO", "ENVIADO", "NO_APLICA"]),
    "EN_DESPACHO",
    "ADMIN"
  );
  assert.match(despacho.mensaje, /^2 productos pasan a enviado\. Uno todavía está por gestionar\.$/);
  assert.equal(preguntaAntesDe(solicitud("EN_REVISION", ["ENVIADO"]), "EN_DESPACHO", "ADMIN"), null);
  assert.equal(preguntaAntesDe(solicitud("PENDIENTE"), "RECHAZADO", "ADMIN").peligro, true);
  assert.equal(preguntaAntesDe(solicitud("EN_DESPACHO"), "EN_REVISION", "ADMIN").peligro, true);
  assert.match(
    preguntaAntesDe(solicitud("EN_DESPACHO", ["ENVIADO"]), "ENTREGADO", "OPERADOR").mensaje,
    /avísalo en Mensajes/
  );
});

test("la cantidad y la unidad se leen bien", async () => {
  const { partirResumen } = await import(`${CARPETA}/textos.js`);
  const { cantidadConUnidad, unidadPara } = await import("../../frontend/js/compartido/unidades.js");

  assert.equal(unidadPara(1, "caja"), "caja");
  assert.equal(unidadPara(3, "caja"), "cajas");
  assert.equal(unidadPara(1, "cajas"), "caja");
  assert.equal(unidadPara(2, "bidón 5 L"), "bidones 5 L");
  assert.equal(unidadPara(1, "bidones"), "bidón");
  assert.equal(unidadPara(2, "talla 42"), "talla 42");
  // Como llegan de los reportes: abreviadas y sin tildes.
  assert.equal(unidadPara(5, "mt"), "metros");
  assert.equal(unidadPara(1, "mt"), "metro");
  assert.equal(unidadPara(1, "bidon 5 l"), "bidón 5 L");
  assert.equal(unidadPara(3, "balde 19 l"), "baldes 19 L");
  assert.equal(unidadPara(2, ""), "");
  assert.equal(cantidadConUnidad(2, "talla 42"), "2 × talla 42");
  assert.equal(cantidadConUnidad(1200, "unidad"), "1.200 unidades");
  assert.deepEqual(partirResumen({ resumen_items: "Lima 7/32 y 5 productos más" }), ["Lima 7/32", "y 5 más"]);
  assert.deepEqual(partirResumen({ resumen_items: "Lima 7/32" }), ["Lima 7/32", ""]);
});

test("un aviso se lee sin codigos internos", async () => {
  const { detalleDeAviso } = await import("../../frontend/js/compartido/humanizar.js");
  const leer = (tipo, mensaje) => detalleDeAviso({ tipo, mensaje });
  assert.equal(
    leer(
      "SOLICITUD_ITEM",
      "Equipo: Maule Norte 3 | Item: #177 Cadena 3/8 | Acción: Atraso: lleva 9 días sin movimiento | Estado: POR_GESTIONAR"
    ),
    "Cadena 3/8 · lleva 9 días sin movimiento · Por gestionar"
  );
  assert.equal(
    leer("SOLICITUD_ESTADO", "Equipo: Base | Repuesto: Guantes y 2 más | Estado: ENTREGADO"),
    "Guantes y 2 más · Entregada"
  );
  assert.equal(
    leer("SOLICITUD_ITEM", "Equipo: Base | 8 cambios en los productos de esta solicitud"),
    "8 cambios en los productos de esta solicitud"
  );
  assert.equal(leer("SOLICITUD_NUEVA", null), "");
});

test("una lista pegada se convierte en productos", async () => {
  const { leerLista } = await import(`${CARPETA}/textos.js`);
  const leer = (texto) =>
    leerLista(texto).map(({ cantidad, unidad_medida: unidad, nombre_item: nombre }) =>
      [cantidad, unidad, nombre].filter(Boolean).join("|")
    );

  assert.deepEqual(leer("2 guantes\n\n3 cajas de clavos\naceite 2T x4\nCinta aislante"), [
    "2|guantes",
    "3|cajas|clavos",
    "4|aceite 2T",
    "1|Cinta aislante",
  ]);
  assert.deepEqual(leer("  \n "), []);
});

