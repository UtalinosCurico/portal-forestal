// El catalogo de productos: lo que la empresa ya ha pedido, con un solo nombre
// para cada cosa.
//
// Quien pide desde faena escribe el mismo producto a mano todas las semanas, con
// un guante puesto y mala señal. Con esto el portal le completa el nombre, y al
// guardar lo deja escrito como siempre: "PAPEL HIGIENICO" y "papel higienico"
// quedan como "Papel higiénico" y los reportes no se llenan de variantes.

const { isGlobalRole } = require("../../middleware/roles");
const { SOLICITUD_STATUS } = require("../../config/solicitudFlow");
const { consultar, crearParametros } = require("../../db/consulta");
const { getChileDayBounds } = require("../../utils/dateTime");
const {
  buildProductoKey,
  ordenarNombre,
  pickNombreVisible,
  sonCasiIguales,
} = require("../../utils/productoKey");
const empresasService = require("../empresasService");
const { buildResolver } = require("../productoAliasService");
const { getActorRole, normalizeFilters } = require("./reglas");

const MESES_DE_HISTORIAL = 12;
const MAX_VARIANTES = 1500;
const MAX_PRODUCTOS = 400;
// Un nombre pedido una o dos veces, casi igual a otro que se pide mucho mas, es
// un error de tecleo: no se sugiere, para que no se siga copiando.
const POCAS_VECES = 2;
const MUCHO_MAS = 3;

function haceMeses(meses) {
  const fecha = new Date();
  fecha.setUTCMonth(fecha.getUTCMonth() - meses);
  return getChileDayBounds(fecha.toISOString().slice(0, 10)).startUtcSql;
}

function sumar(conteos, valor, veces) {
  const limpio = String(valor || "").trim();
  if (limpio) {
    conteos.set(limpio, (conteos.get(limpio) || 0) + veces);
  }
}

const deMasAMenos = (conteos) =>
  [...conteos].sort(([, a], [, b]) => b - a).map(([valor]) => valor);

/** Todo lo pedido en la empresa, junto por producto. Nunca cruza a la otra. */
async function leerProductos({ equipoId = null, empresa = null }) {
  const parametros = crearParametros();
  const delEquipo = equipoId
    ? `SUM(CASE WHEN s.equipo_id = ${parametros.agregar(equipoId)} THEN 1 ELSE 0 END)`
    : "COUNT(*)";
  const condiciones = [
    `s.created_at >= ${parametros.agregar(haceMeses(MESES_DE_HISTORIAL))}`,
    `s.estado <> ${parametros.agregar(SOLICITUD_STATUS.RECHAZADO)}`,
  ];
  // El equipo define la empresa, diga lo que diga quien pregunta.
  const deLaEmpresa = equipoId ? empresasService.getEmpresaByEquipoId(equipoId) : empresa;
  if (deLaEmpresa) {
    const equipos = empresasService.getEquipoIdsByEmpresa(deLaEmpresa);
    condiciones.push(equipos.length ? `s.equipo_id IN (${parametros.lista(equipos)})` : "1 = 0");
  } else if (equipoId) {
    condiciones.push(`s.equipo_id = ${parametros.agregar(equipoId)}`);
  }

  const [rows, alias] = await Promise.all([
    consultar(
      `SELECT si.nombre_item, si.unidad_medida, si.codigo_referencia,
              COUNT(*) AS veces, ${delEquipo} AS veces_equipo
       FROM solicitud_items si
       INNER JOIN solicitudes s ON s.id = si.solicitud_id
       WHERE ${condiciones.join(" AND ")}
       GROUP BY si.nombre_item, si.unidad_medida, si.codigo_referencia
       ORDER BY COUNT(*) DESC, si.nombre_item ASC
       LIMIT ${MAX_VARIANTES}`,
      parametros.valores
    ),
    buildResolver(),
  ]);

  const productos = new Map();
  for (const row of rows) {
    const propia = buildProductoKey(row.nombre_item);
    const clave = alias.resolver(propia);
    if (!clave) {
      continue;
    }
    const veces = Number(row.veces);
    const vecesEquipo = Number(row.veces_equipo);
    const producto = productos.get(clave) || {
      clave,
      veces: 0,
      vecesEquipo: 0,
      claves: new Set(),
      nombres: [],
      unidades: new Map(),
      codigos: new Map(),
    };
    producto.veces += veces;
    producto.vecesEquipo += vecesEquipo;
    producto.claves.add(propia);
    producto.nombres.push({ nombre: row.nombre_item, conteo: veces });
    // Lo que anota el propio equipo pesa mas que lo que anotan los demas.
    sumar(producto.unidades, row.unidad_medida, veces + vecesEquipo * 100);
    if (vecesEquipo) {
      sumar(producto.codigos, row.codigo_referencia, vecesEquipo);
    }
    productos.set(clave, producto);
  }

  for (const producto of productos.values()) {
    producto.nombre =
      alias.nombrePersonalizadoDe(producto.clave) ||
      alias.nombreDe(producto.clave) ||
      ordenarNombre(pickNombreVisible(producto.nombres));
    alias.variantesDe(producto.clave).forEach((variante) => producto.claves.add(variante));
    producto.claves.delete(buildProductoKey(producto.nombre));
  }
  return [...productos.values()];
}

const pareceMalEscrito = (producto, todos) =>
  producto.veces <= POCAS_VECES &&
  todos.some(
    (otro) =>
      otro.veces >= producto.veces * MUCHO_MAS && sonCasiIguales(producto.clave, otro.clave)
  );

/** Lo que se sugiere al pedir: primero lo del equipo, despues lo del resto de la empresa. */
async function listProductosFrecuentes(actor, filters = {}) {
  const esGlobal = isGlobalRole(getActorRole(actor));
  const equipoId = esGlobal
    ? normalizeFilters(actor, filters).equipoId
    : Number(actor.equipo_id) || null;
  if (!esGlobal && !equipoId) {
    return [];
  }
  const productos = await leerProductos({
    equipoId,
    empresa: empresasService.resolveEmpresaFilter(actor, filters),
  });

  return productos
    .filter((producto) => !pareceMalEscrito(producto, productos))
    .sort((a, b) => b.vecesEquipo - a.vecesEquipo || b.veces - a.veces)
    .slice(0, MAX_PRODUCTOS)
    .map((producto) => {
      const unidades = deMasAMenos(producto.unidades);
      return {
        nombre: producto.nombre,
        unidad_medida: unidades[0] || null,
        unidades: unidades.slice(0, 6),
        // Si el mismo nombre se pidio con varios numeros de parte no se adivina
        // cual es: equivocarse ahi es comprar el repuesto que no sirve.
        codigo_referencia: producto.codigos.size === 1 ? [...producto.codigos.keys()][0] : null,
        // Otras formas de llamarlo que ya se sabe que son lo mismo.
        variantes: [...producto.claves],
        veces: producto.vecesEquipo,
      };
    });
}

/**
 * Deja cada nombre como ya se escribe en la empresa. Solo cambia mayusculas,
 * tildes, espacios y puntuacion: si las palabras son otras, no toca nada.
 */
async function conNombreDeSiempre(items, equipoId) {
  const escritos = new Map();
  for (const { nombres } of await leerProductos({ equipoId })) {
    for (const variante of nombres) {
      const clave = buildProductoKey(variante.nombre);
      escritos.set(clave, [...(escritos.get(clave) || []), variante]);
    }
  }
  return items.map((item) => ({
    ...item,
    nombre_item: ordenarNombre(
      pickNombreVisible(escritos.get(buildProductoKey(item.nombre_item))) || item.nombre_item
    ),
  }));
}

module.exports = { conNombreDeSiempre, listProductosFrecuentes };
