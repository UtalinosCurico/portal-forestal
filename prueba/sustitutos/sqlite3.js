// La base vive en la memoria del navegador: ver servidor.js.
const actual = { base: null };

const valor = (v) => {
  if (v === undefined) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  return v instanceof Date ? v.getTime() : v;
};

function filas(sql, params) {
  const consulta = actual.base.prepare(sql);
  try {
    consulta.bind(params.map(valor));
    const salida = [];
    while (consulta.step()) {
      salida.push(consulta.getAsObject());
    }
    return salida;
  } finally {
    consulta.free();
  }
}

function responder(trabajo, listo) {
  let resultado;
  try {
    resultado = trabajo();
  } catch (error) {
    // El portal reconoce los repetidos por este codigo.
    if (/constraint failed/i.test(error.message)) {
      error.code = "SQLITE_CONSTRAINT";
    }
    queueMicrotask(() => listo.call({}, error));
    return;
  }
  queueMicrotask(() => listo.call(resultado.contexto || {}, null, resultado.datos));
}

class Database {
  run(sql, params, listo) {
    responder(() => {
      filas(sql, params);
      const [{ id }] = filas("SELECT last_insert_rowid() AS id", []);
      return { contexto: { lastID: id, changes: actual.base.getRowsModified() } };
    }, listo);
  }

  get(sql, params, listo) {
    responder(() => ({ datos: filas(sql, params)[0] }), listo);
  }

  all(sql, params, listo) {
    responder(() => ({ datos: filas(sql, params) }), listo);
  }
}

module.exports = { verbose: () => ({ Database }), actual };
