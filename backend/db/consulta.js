// Una sola forma de consultar la base, corra donde corra.
//
// El portal usa SQLite en local y PostgreSQL en produccion. Mientras cada
// consulta estuvo escrita dos veces, lo que solo fallaba en PostgreSQL se
// descubria en produccion (columnas acentuadas, tablas que no existen alla).
// Aca la consulta se escribe una vez, con los marcadores de PostgreSQL ($1, $2),
// y lo poco que cambia entre motores vive en `dialecto`.

const { all, run } = require("./database");
const { getPgPool, getUserStoreState } = require("../services/userStore");

// Las del castellano y ninguna mas: en SQLite cada letra es una funcion dentro
// de otra, y con demasiadas la consulta deja de compilar.
const CON_TILDE = "áéíóúüñ";
const SIN_TILDE = "aeiouun";

function usaPostgres() {
  return Boolean(getUserStoreState().persistent);
}

/** SQLite entiende "?1" con el mismo significado que "$1" en PostgreSQL. */
function marcadoresSqlite(sql) {
  return sql.replace(/\$(\d+)/g, "?$1");
}

/**
 * Ejecuta una consulta y devuelve sus filas. Para recibir algo de un INSERT se
 * usa RETURNING, que entienden los dos motores.
 *
 * `cliente` es el que entrega `enTransaccion`: todo lo que tenga que quedar
 * dentro de esa transaccion lo recibe. En SQLite hay una sola conexion, asi que
 * se ignora.
 */
async function consultar(sql, params = [], cliente = null) {
  if (usaPostgres()) {
    const { rows } = await (cliente || getPgPool()).query(sql, params);
    return rows;
  }
  return all(marcadoresSqlite(sql), params);
}

// En SQLite todos usan la misma conexion: sin esta fila, dos guardados a la vez
// abririan una transaccion dentro de otra y el segundo fallaria.
let turnoSqlite = Promise.resolve();

function transaccionSqlite(trabajo) {
  const turno = turnoSqlite.then(async () => {
    await run("BEGIN IMMEDIATE TRANSACTION");
    try {
      const resultado = await trabajo(null);
      await run("COMMIT");
      return resultado;
    } catch (error) {
      await run("ROLLBACK");
      throw error;
    }
  });
  turnoSqlite = turno.catch(() => {});
  return turno;
}

async function transaccionPostgres(trabajo) {
  const cliente = await getPgPool().connect();
  let roto = null;
  try {
    await cliente.query("BEGIN");
    const resultado = await trabajo(cliente);
    await cliente.query("COMMIT");
    return resultado;
  } catch (error) {
    // Si se corto la conexion tampoco se puede deshacer: importa el error
    // original, y esa conexion no se vuelve a usar.
    await cliente.query("ROLLBACK").catch((fallo) => {
      roto = fallo;
    });
    throw error;
  } finally {
    cliente.release(roto);
  }
}

/** Todo o nada: `trabajo(cliente)` se guarda completo, o no se guarda. */
function enTransaccion(trabajo) {
  return usaPostgres() ? transaccionPostgres(trabajo) : transaccionSqlite(trabajo);
}

// SQLite solo pasa a minusculas las letras sin tilde, asi que hay que sacarle
// tambien las mayusculas acentuadas.
function sinTildesSqlite(columna) {
  let expresion = `COALESCE(${columna}, '')`;
  for (let i = 0; i < CON_TILDE.length; i += 1) {
    const letra = CON_TILDE[i];
    for (const variante of [letra, letra.toUpperCase()]) {
      expresion = `REPLACE(${expresion}, '${variante}', '${SIN_TILDE[i]}')`;
    }
  }
  return `LOWER(${expresion})`;
}

const dialecto = {
  /** Texto en minusculas y sin tildes, para buscar "hidraulico" y encontrar "hidráulico". */
  sinTildes(columna) {
    return usaPostgres()
      ? `TRANSLATE(LOWER(COALESCE(${columna}, '')), '${CON_TILDE}', '${SIN_TILDE}')`
      : sinTildesSqlite(columna);
  },

  /** Dias completos transcurridos desde una fecha, nunca negativos. */
  diasDesde(expresion) {
    return usaPostgres()
      ? `GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - ${expresion})) / 86400))::int`
      : `MAX(0, CAST(julianday('now') - julianday(${expresion}) AS INTEGER))`;
  },

  /**
   * Al final de un SELECT, hace esperar a los demas que quieran cambiar esa
   * fila. En SQLite no hace falta: las transacciones van de a una.
   */
  reservar() {
    return usaPostgres() ? "FOR UPDATE" : "";
  },

  /** Si una fecha es de hace menos de tantos minutos. */
  haceMenosDe(columna, minutos) {
    const cuantos = Number(minutos);
    return usaPostgres()
      ? `${columna} >= NOW() - INTERVAL '${cuantos} minutes'`
      : `${columna} >= datetime('now', '-${cuantos} minutes')`;
  },

  /** Verdadero si la columna booleana esta marcada (SQLite guarda 0 y 1). */
  esVerdadero(columna) {
    return usaPostgres() ? `COALESCE(${columna}, FALSE) = TRUE` : `COALESCE(${columna}, 0) = 1`;
  },
};

/** El mismo arreglo que hace la base, para comparar lo que escribio la persona. */
function textoBuscable(valor) {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Junta los parametros de una consulta y devuelve el marcador de cada uno. */
function crearParametros() {
  const valores = [];
  return {
    valores,
    agregar(valor) {
      valores.push(valor);
      return `$${valores.length}`;
    },
    /** "$4, $5, $6" para un IN (...). */
    lista(items) {
      return items.map((item) => this.agregar(item)).join(", ");
    },
  };
}

module.exports = {
  consultar,
  crearParametros,
  dialecto,
  enTransaccion,
  textoBuscable,
  usaPostgres,
};
