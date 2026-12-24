// Datos inventados para la zona de prueba. Lo llama armar.js.
// Uso: SQLITE_PATH=<archivo> node sembrar.js <carpeta del portal nuevo>

const path = require("node:path");
const portal = path.resolve(process.argv[2]);
const { all, run } = require(path.join(portal, "backend/database/db"));
const { initDatabase } = require(path.join(portal, "backend/database/init"));

// Generador con semilla: las dos bases quedan identicas.
let semilla = 20261222;
function azar() {
  semilla = (semilla * 1664525 + 1013904223) % 4294967296;
  return semilla / 4294967296;
}
const elegir = (lista) => lista[Math.floor(azar() * lista.length)];
const entre = (a, b) => a + Math.floor(azar() * (b - a + 1));

const AHORA = Date.now();
const hace = (dias, horas = 0) => new Date(AHORA - dias * 86400000 - horas * 3600000);

const PERSONAS = [
  // [id, nombre, correo, rol, equipo]
  [101, "Rodrigo Salas", "rodrigo.salas@demo.cl", "JEFE_FAENA", 1],
  [102, "Marcelo Fuentes", "marcelo.fuentes@demo.cl", "MECANICO", 1],
  [103, "Iván Contreras", "ivan.contreras@demo.cl", "OPERADOR", 1],
  [104, "Patricio Lagos", "patricio.lagos@demo.cl", "JEFE_FAENA", 2],
  [105, "Héctor Muñoz", "hector.munoz@demo.cl", "MECANICO", 2],
  [106, "Claudia Peña", "claudia.pena@demo.cl", "SUPERVISOR", 4],
  [107, "Sergio Araya", "sergio.araya@demo.cl", "JEFE_FAENA", 3],
  [108, "Nicolás Vera", "nicolas.vera@demo.cl", "OPERADOR", 3],
];

const PRODUCTOS = [
  ["Guantes de nitrilo", "pares", "", [10, 40]],
  ["Cadena motosierra 3/8 72 eslabones", "unidad", "72LPX", [2, 10]],
  ["Aceite hidráulico 68", "balde 19 L", "HID-68", [1, 6]],
  ["Aceite de cadena", "bidón 20 L", "", [1, 5]],
  ["Filtro de combustible", "unidad", "FS-19732", [1, 4]],
  ["Filtro de aire primario", "unidad", "P-827653", [1, 3]],
  ["Manguera hidráulica 1/2\"", "metros", "MH-12", [2, 12]],
  ["Papel higiénico", "rollos", "", [6, 24]],
  ["Toalla de papel", "rollos", "", [2, 12]],
  ["Zapatos de seguridad", "talla 42", "", [1, 2]],
  ["Casco forestal con visor", "unidad", "", [1, 4]],
  ["Antiparras claras", "unidad", "", [2, 12]],
  ["Chaleco reflectante", "talla L", "", [2, 8]],
  ["Grasa multipropósito", "cartuchos", "EP-2", [4, 24]],
  ["Espada para cabezal", "unidad", "752-HD", [1, 3]],
  ["Piñón de cadena", "unidad", "PC-404", [1, 4]],
  ["Dientes de volteador", "unidad", "", [4, 18]],
  ["Batería 12V 150Ah", "unidad", "", [1, 2]],
  ["Extintor PQS 10 kg", "unidad", "", [1, 2]],
  ["Lima redonda 7/32", "unidad", "", [2, 12]],
  ["Bloqueador solar FPS 50", "unidad", "", [2, 10]],
  ["Cinta reflectante", "rollos", "", [1, 5]],
  ["Refrigerante", "bidón 5 L", "", [1, 4]],
  ["Perno grado 8 3/4 x 4", "unidad", "", [4, 20]],
];

const DETALLES = [
  "", "", "", "", "Para el turno de noche", "Urgente, se rompió ayer", "Mismo modelo que la vez anterior",
  "Retira don Marcelo en Base", "Si no hay, traer alternativa", "Cambio de temporada",
];
const COMENTARIOS = [
  "", "", "", "Necesario para partir el lunes.", "Enviar con el camión de combustible.",
  "Coordinar con bodega antes de despachar.", "Reposición mensual de la faena.",
];

function historial(estado) {
  const pasos = ["SOLICITUD_CREADA"];
  if (["EN_REVISION", "APROBADO", "EN_DESPACHO", "ENTREGADO"].includes(estado)) pasos.push("PENDIENTE>EN_REVISION");
  if (["EN_DESPACHO", "ENTREGADO"].includes(estado)) pasos.push("EN_REVISION>EN_DESPACHO");
  if (estado === "ENTREGADO") pasos.push("EN_DESPACHO>ENTREGADO");
  if (estado === "RECHAZADO") pasos.push("PENDIENTE>RECHAZADO");
  return pasos;
}

(async () => {
  await initDatabase();
  const c = {
    async query(sql, params = []) {
      const limpios = params.map((v) => (v instanceof Date ? v.toISOString().slice(0, 19).replace("T", " ") : v));
      const listo = sql
        .replaceAll("usuarios_auth", "usuarios")
        .replace(/\bTRUE\b/g, "1")
        .replace(/\bFALSE\b/g, "0")
        .replace(/\$(\d+)/g, "?$1");
      return { rows: await all(listo, limpios.map((v) => (typeof v === "boolean" ? Number(v) : v))) };
    },
  };
  // Las cuentas que crea el portal al partir no van: aca nadie ingresa con clave.
  for (const tabla of ["solicitud_mensajes", "solicitud_items", "solicitud_historial", "solicitudes", "notificaciones", "envios_stock", "usuarios"]) {
    await run(`DELETE FROM ${tabla}`);
  }
  await run("DELETE FROM sqlite_sequence");
  await run("INSERT INTO usuarios (id, nombre, email, password_hash, rol, activo) VALUES (1, 'Administración', 'administracion@demo.cl', '-', 'ADMIN', 1)");
  const admin = { id: 1, password_hash: "-" };
  for (const [id, nombre, correo, rol, equipo] of PERSONAS) {
    await c.query(
      "INSERT INTO usuarios_auth (id, nombre, email, password_hash, rol, equipo_id, activo) VALUES ($1,$2,$3,$4,$5,$6,TRUE)",
      [id, nombre, correo, admin.password_hash, rol, equipo]
    );
  }

  // Plan: [equipo, estado, dias desde la creacion, dias sin movimiento, n productos]
  const plan = [];
  for (let i = 0; i < 64; i += 1) {
    const d = 95 - i;
    plan.push([elegir([1, 1, 2, 2, 2, 3, 4]), azar() < 0.06 ? "RECHAZADO" : "ENTREGADO", d, Math.max(1, d - entre(2, 6)), entre(1, 4)]);
  }
  const activas = [
    [2, "EN_REVISION", 19, 12, 3], [1, "PENDIENTE", 13, 13, 2], [3, "EN_REVISION", 12, 9, 2], [1, "EN_DESPACHO", 11, 8, 4],
    [2, "PENDIENTE", 9, 9, 1], [4, "EN_REVISION", 8, 4, 2], [1, "EN_REVISION", 7, 5, 6], [3, "PENDIENTE", 6, 6, 1],
    [2, "EN_DESPACHO", 6, 2, 2], [1, "APROBADO", 5, 3, 3], [2, "EN_REVISION", 5, 1, 2], [3, "EN_DESPACHO", 4, 1, 3],
    [1, "PENDIENTE", 4, 4, 1], [2, "PENDIENTE", 3, 3, 12], [4, "PENDIENTE", 3, 3, 1], [1, "EN_DESPACHO", 3, 0, 2],
    [2, "EN_REVISION", 2, 0, 3], [1, "PENDIENTE", 2, 2, 2], [3, "PENDIENTE", 1, 1, 2], [2, "PENDIENTE", 1, 1, 1],
    [1, "PENDIENTE", 1, 1, 3], [2, "PENDIENTE", 0, 0, 2], [1, "PENDIENTE", 0, 0, 1], [1, "PENDIENTE", 0, 0, 4],
  ];
  plan.push(...activas);

  const jefePorEquipo = { 1: [101, 102, 103], 2: [104, 105], 3: [107, 108], 4: [106] };
  const nombreEquipo = { 1: "Maule Norte 2", 2: "Maule Norte 3", 3: "Forest Saint", 4: "Base" };
  const nombrePersona = Object.fromEntries(PERSONAS.map(([id, n]) => [id, n]));

  for (const [equipo, estado, dias, quieta, n] of plan) {
    const quien = elegir(jefePorEquipo[equipo]);
    const creada = hace(dias, entre(0, 7));
    const movida = hace(quieta, quieta === 0 ? 0.4 : entre(0, 5));
    const elegidos = [];
    while (elegidos.length < n) {
      const p = elegir(PRODUCTOS);
      if (!elegidos.includes(p)) elegidos.push(p);
    }
    const items = elegidos.map((p, idx) => {
      let st = "POR_GESTIONAR";
      if (estado === "ENTREGADO") st = "ENTREGADO";
      else if (estado === "EN_DESPACHO") st = idx === 0 && n > 2 ? "ENTREGADO" : "ENVIADO";
      else if (estado === "EN_REVISION") st = idx % 3 === 0 ? "GESTIONADO" : idx % 3 === 1 ? "POR_GESTIONAR" : "ENVIADO";
      return { p, cantidad: entre(p[3][0], p[3][1]), st, detalle: elegir(DETALLES) };
    });
    const resumen = items.length === 1 ? items[0].p[0] : `${items[0].p[0]} y ${items.length - 1} más`;
    const total = items.reduce((s, it) => s + it.cantidad, 0);
    const { rows: [s] } = await c.query(
      `INSERT INTO solicitudes (solicitante_id, equipo, equipo_id, repuesto, cantidad, comentario, estado, reviewed_at, reviewed_by, dispatched_at, dispatched_by, received_at, received_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [quien, nombreEquipo[equipo], equipo, resumen, total, elegir(COMENTARIOS) || null, estado,
        estado === "PENDIENTE" ? null : movida, estado === "PENDIENTE" ? null : admin.id,
        ["EN_DESPACHO", "ENTREGADO"].includes(estado) ? movida : null, ["EN_DESPACHO", "ENTREGADO"].includes(estado) ? admin.id : null,
        estado === "ENTREGADO" ? movida : null, estado === "ENTREGADO" ? quien : null, creada, movida]
    );
    for (const it of items) {
      await c.query(
        `INSERT INTO solicitud_items (solicitud_id, nombre_item, cantidad, unidad_medida, codigo_referencia, usuario_final, comentario, estado_item, comentario_gestion, encargado_id, enviado_por_id, recepcionado_por_id, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [s.id, it.p[0], it.cantidad, it.p[1] || null, it.p[2] || null, azar() < 0.2 ? elegir(["Cuadrilla 2", "Procesador 4", "Volteador 1"]) : null,
          it.detalle || null, it.st, it.st === "GESTIONADO" ? "Cotizado, llega el jueves a bodega." : null,
          it.st === "POR_GESTIONAR" ? null : 106, ["ENVIADO", "ENTREGADO"].includes(it.st) ? 106 : null,
          it.st === "ENTREGADO" ? quien : null, creada, movida]
      );
    }
    const pasos = historial(estado);
    for (let k = 0; k < pasos.length; k += 1) {
      const t = new Date(creada.getTime() + ((movida.getTime() - creada.getTime()) * k) / Math.max(1, pasos.length - 1));
      const [de, a] = pasos[k].includes(">") ? pasos[k].split(">") : [null, "PENDIENTE"];
      await c.query(
        "INSERT INTO solicitud_historial (solicitud_id, accion, estado_anterior, estado_nuevo, detalle, actor_id, actor_name, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
        [s.id, k === 0 ? "SOLICITUD_CREADA" : "ESTADO_ACTUALIZADO", de, a, k === 0 ? `Productos: ${items.length}` : `Estado: ${de} -> ${a}`,
          k === 0 ? quien : admin.id, k === 0 ? nombrePersona[quien] : "Administración", t]
      );
    }
    if (["EN_REVISION", "EN_DESPACHO"].includes(estado)) {
      await c.query("INSERT INTO solicitud_mensajes (solicitud_id, remitente_id, destinatario_id, mensaje, created_at) VALUES ($1,$2,$3,$4,$5)",
        [s.id, quien, admin.id, "¿Se sabe cuándo llega? Estamos con lo justo.", hace(quieta, 3)]);
      await c.query("INSERT INTO solicitud_mensajes (solicitud_id, remitente_id, destinatario_id, mensaje, created_at) VALUES ($1,$2,$3,$4,$5)",
        [s.id, admin.id, quien, "Sale mañana con el camión de la tarde.", hace(quieta, 1)]);
    }
    if (dias <= 4) {
      await c.query("INSERT INTO notificaciones (tipo, titulo, mensaje, rol_destino, equipo_id, referencia_id, leida, created_at) VALUES ('SOLICITUD_NUEVA','Nueva solicitud registrada',$1,'ADMIN',$2,$3,$4,$5)",
        [`Equipo: ${nombreEquipo[equipo]} | Repuesto: ${resumen} | Cantidad: ${total}`, equipo, s.id, dias > 2, creada]);
      if (estado !== "PENDIENTE") {
        await c.query("INSERT INTO notificaciones (tipo, titulo, mensaje, usuario_destino_id, equipo_id, referencia_id, leida, created_at) VALUES ('SOLICITUD_ESTADO',$1,$2,$3,$4,$5,FALSE,$6)",
          [estado === "EN_DESPACHO" ? "Tu solicitud va en camino" : "Tu solicitud está en gestión", `Equipo: ${nombreEquipo[equipo]} | Repuesto: ${resumen}`, quien, equipo, s.id, movida]);
      }
    }
  }
  await run("VACUUM");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
