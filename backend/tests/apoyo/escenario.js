// Un portal recien instalado para cada prueba, con su base vacia.
//
// Por defecto usa SQLite en una carpeta temporal. Con PRUEBA_PG_URL las mismas
// pruebas corren sobre PostgreSQL, cada una en su propio esquema:
//
//   PRUEBA_PG_URL=postgres://usuario@127.0.0.1:5432/pruebas npm test
//
// Asi lo que solo falla en PostgreSQL se ve antes de publicarlo. Nunca apuntar
// PRUEBA_PG_URL a la base de produccion.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { olvidarModulos } = require("./olvidarModulos");

const VARIABLES_PG = [
  "DATABASE_URL",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
  "OPERATIONAL_DATABASE_URL",
];

async function prepararPostgres() {
  const { Client } = require("pg");
  const esquema = `prueba_${process.pid}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const cliente = new Client({ connectionString: process.env.PRUEBA_PG_URL });
  await cliente.connect();
  await cliente.query(`CREATE SCHEMA ${esquema}`);

  const url = new URL(process.env.PRUEBA_PG_URL);
  // En UTC, como la base publicada: las fechas sin zona se leen igual que alla.
  url.searchParams.set("options", `-c search_path=${esquema} -c timezone=UTC`);
  process.env.DATABASE_URL = url.toString();
  process.env.PGSSLMODE = "disable";

  return async () => {
    await cliente.query(`DROP SCHEMA ${esquema} CASCADE`);
    await cliente.end();
  };
}

async function abrirEscenario(t) {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "portal-prueba-"));
  process.env.SQLITE_PATH = path.join(carpeta, "prueba.db");
  for (const variable of VARIABLES_PG) {
    delete process.env[variable];
  }
  const borrarEsquema = process.env.PRUEBA_PG_URL ? await prepararPostgres() : null;

  olvidarModulos();
  const { initDatabase } = require("../../database/init");
  const { initUserStore, getPgPool, listUsers } = require("../../services/userStore");
  const { initOperationalStore } = require("../../services/operationalPgStore");
  await initDatabase();
  await initUserStore();
  await initOperationalStore();

  t.after(async () => {
    await getPgPool()?.end();
    await borrarEsquema?.();
    fs.rmSync(carpeta, { recursive: true, force: true });
  });

  const servicio = require("../../services/solicitudesService");
  const { consultar } = require("../../db/consulta");
  const usuarios = await listUsers({ estado: "activos" });
  const admin = usuarios.find((usuario) => usuario.rol === "ADMIN");
  const jefe = usuarios.find((usuario) => usuario.rol === "JEFE_FAENA");
  // El mismo jefe, como si trabajara en otro equipo.
  const equipos = await require("../../db/database").all("SELECT id FROM equipos ORDER BY id");
  const otroEquipo = equipos.find((equipo) => equipo.id !== jefe.equipo_id).id;

  return { admin, jefe, jefeAjeno: { ...jefe, equipo_id: otroEquipo }, servicio, consultar };
}

module.exports = { abrirEscenario };
