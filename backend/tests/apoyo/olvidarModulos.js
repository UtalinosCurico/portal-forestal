// Cada prueba trabaja con su propia base. Los modulos del backend se quedan con
// la conexion que habia cuando se cargaron, asi que antes de cada escenario hay
// que olvidarlos todos. Se hace por carpeta y no con una lista: una lista se
// desactualiza al separar un archivo en dos, y la prueba termina leyendo la base
// de la anterior.

const path = require("node:path");

const BACKEND = path.join(__dirname, "..", "..");
const AJENOS = [`${path.sep}node_modules${path.sep}`, `${path.sep}tests${path.sep}`];

function olvidarModulos() {
  for (const ruta of Object.keys(require.cache)) {
    const esPropio = ruta.startsWith(BACKEND + path.sep);
    if (esPropio && !AJENOS.some((parte) => ruta.includes(parte))) {
      delete require.cache[ruta];
    }
  }
}

module.exports = { olvidarModulos };
