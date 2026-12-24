// Lo que en la zona de prueba no existe: archivos, correo, PostgreSQL, IA.
const { HttpError } = require("http-error-del-portal");

class NoDisponible {
  constructor() {
    throw new HttpError(400, "Esto no está disponible en la zona de prueba.");
  }
}
module.exports = Object.assign(NoDisponible, {
  Workbook: NoDisponible,
  Pool: NoDisponible,
  config() {},
  readFileSync() {
    throw new Error("sin archivos");
  },
  existsSync: () => false,
  isIP: () => 0,
  setVapidDetails() {},
  POWERBI_POR_EMPRESA: {},
});
