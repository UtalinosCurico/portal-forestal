// Lo justo de Express para que las rutas del portal corran en el navegador.

function comparar(ruta, camino, exacta) {
  const partes = ruta.split("/").filter(Boolean);
  const reales = camino.split("/").filter(Boolean);
  if (reales.length < partes.length || (exacta && reales.length !== partes.length)) {
    return null;
  }
  const params = {};
  for (const [i, parte] of partes.entries()) {
    if (parte.startsWith(":")) {
      params[parte.slice(1)] = decodeURIComponent(reales[i]);
    } else if (parte !== reales[i]) {
      return null;
    }
  }
  return { params, resto: `/${reales.slice(partes.length).join("/")}` };
}

function Router() {
  const capas = [];

  function atender(req, res, salida) {
    const camino = req.path;
    const base = req.baseUrl;
    let i = 0;
    const siguiente = (error) => {
      req.path = camino;
      req.baseUrl = base;
      const capa = capas[i];
      i += 1;
      if (!capa) {
        salida(error);
        return;
      }
      const calza = comparar(capa.ruta, camino, Boolean(capa.metodo));
      const esDeError = capa.accion.length === 4;
      if (!calza || (capa.metodo && capa.metodo !== req.method) || esDeError !== Boolean(error)) {
        siguiente(error);
        return;
      }
      if (capa.metodo) {
        req.params = calza.params;
      } else {
        req.path = calza.resto;
        req.baseUrl = base + (capa.ruta === "/" ? "" : capa.ruta);
      }
      try {
        const args = error ? [error, req, res, siguiente] : [req, res, siguiente];
        Promise.resolve(capa.accion(...args)).catch(siguiente);
      } catch (fallo) {
        siguiente(fallo);
      }
    };
    siguiente();
  }

  const agregar = (metodo, args) => {
    const ruta = typeof args[0] === "string" ? args.shift() : "/";
    for (const accion of args.flat()) {
      capas.push({ metodo, ruta, accion });
    }
    return atender;
  };
  atender.use = (...args) => agregar(null, args);
  for (const metodo of ["get", "post", "put", "patch", "delete"]) {
    atender[metodo] = (...args) => agregar(metodo.toUpperCase(), args);
  }
  return atender;
}

module.exports = Object.assign(() => Router(), { Router });
