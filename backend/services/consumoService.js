// Reporte de consumo por producto. Responde la pregunta operativa de fondo:
// "cuanto papel higienico se pidio y cuanto conviene tener en stock".
//
// Se apoya en listSolicitudesForExport para heredar el filtrado por rol: un
// JEFE_FAENA solo puede agregar lo de su equipo, sin logica de permisos nueva.
//
// El orden de calculo importa: primero se detectan los pedidos anormales a
// nivel de linea -donde hay suficientes datos para saber que es normal- y
// recien despues se suma por periodo. Si se hiciera al reves, un pedido con un
// cero de mas se llevaria el stock sugerido para arriba y nadie lo notaria.

const solicitudesService = require("./solicitudesService");
const productoAliasService = require("./productoAliasService");
const {
  buildProductoKey,
  normalizeUnidad,
  pickNombreVisible,
  detectarPosiblesDuplicados,
} = require("../utils/productoKey");
const estadistica = require("../utils/estadistica");
const periodos = require("../utils/periodos");
const analisis = require("../utils/analisis");
const simulacion = require("../utils/simulacion");
const panorama = require("../utils/panorama");

// Una solicitud rechazada no representa consumo real, no debe inflar el stock.
const ESTADOS_EXCLUIDOS = new Set(["RECHAZADO"]);

/**
 * Recorre las solicitudes y arma, por producto, la lista de pedidos
 * individuales. Es la materia prima de todo lo demas.
 */
function recolectarPedidos(solicitudes, alias, agrupacion) {
  const productos = new Map();
  const periodosVistos = new Map();
  const equiposVistos = new Set();

  // Insumos del analisis profundo: cuantas solicitudes hace cada equipo (para
  // medir desproporcion, no volumen bruto) y que productos van juntos en una
  // misma solicitud.
  const solicitudesPorEquipo = {};
  const clavesPorSolicitud = [];
  const solicitudesConsideradasCrudas = [];

  let totalUnidades = 0;
  let solicitudesConsideradas = 0;

  for (const solicitud of solicitudes) {
    if (ESTADOS_EXCLUIDOS.has(String(solicitud.estado || "").toUpperCase())) {
      continue;
    }

    const periodo = periodos.periodoDe(solicitud.created_at, agrupacion);
    const equipo = solicitud.equipo || "Sin equipo";
    if (periodo) {
      periodosVistos.set(periodo.clave, periodo);
    }
    equiposVistos.add(equipo);
    solicitudesConsideradas += 1;
    solicitudesPorEquipo[equipo] = (solicitudesPorEquipo[equipo] || 0) + 1;
    solicitudesConsideradasCrudas.push(solicitud);

    const clavesDeEstaSolicitud = [];

    // Solicitudes antiguas guardaban un solo repuesto en la propia solicitud,
    // antes de que existiera la tabla de items. Hay que contarlas igual.
    const items = solicitud.items?.length
      ? solicitud.items
      : solicitud.repuesto
        ? [{ nombre_item: solicitud.repuesto, cantidad: solicitud.cantidad || 0 }]
        : [];

    for (const item of items) {
      const nombreCrudo = String(item.nombre_item || "").trim();
      const claveOriginal = buildProductoKey(nombreCrudo);
      if (!claveOriginal) {
        continue;
      }

      // Si alguien declaro que este nombre es el mismo producto que otro, se
      // suma alla. Es la unica forma de agrupar lo que la normalizacion
      // automatica no puede saber por su cuenta.
      const clave = alias.resolver(claveOriginal);
      const cantidad = Number(item.cantidad) || 0;
      totalUnidades += cantidad;
      clavesDeEstaSolicitud.push(clave);

      if (!productos.has(clave)) {
        productos.set(clave, {
          clave,
          variantes: new Map(),
          unidades: new Map(),
          cantidadPorUnidad: new Map(),
          sinUnidad: 0,
          solicitudes: new Set(),
          pedidos: [],
        });
      }

      const registro = productos.get(clave);
      registro.solicitudes.add(solicitud.id);
      registro.variantes.set(nombreCrudo, (registro.variantes.get(nombreCrudo) || 0) + 1);

      const unidad = normalizeUnidad(item.unidad_medida);
      if (unidad) {
        registro.unidades.set(unidad, (registro.unidades.get(unidad) || 0) + 1);
        // Ademas de cuantas veces se uso cada unidad, cuanto se pidio en cada
        // una. Sin esto no hay forma de mostrar el desglose cuando un producto
        // quedo con litros y unidades mezclados.
        registro.cantidadPorUnidad.set(
          unidad,
          (registro.cantidadPorUnidad.get(unidad) || 0) + cantidad
        );
      } else {
        registro.sinUnidad += cantidad;
      }

      registro.pedidos.push({
        solicitud_id: solicitud.id,
        cantidad,
        equipo,
        solicitante:
          solicitud.solicitante_name || solicitud.solicitante_nombre || solicitud.solicitante || "-",
        fecha: solicitud.created_at,
        fecha_corta: periodos.fechaCorta(solicitud.created_at),
        periodo: periodo?.clave || "",
        nombre_escrito: nombreCrudo,
        unidad: unidad || "",
      });
    }

    if (clavesDeEstaSolicitud.length) {
      clavesPorSolicitud.push(clavesDeEstaSolicitud);
    }
  }

  return {
    productos,
    periodosVistos,
    equiposVistos,
    totalUnidades,
    solicitudesConsideradas,
    solicitudesPorEquipo,
    clavesPorSolicitud,
    solicitudesConsideradasCrudas,
  };
}

function sumarPorPeriodo(pedidos, claves) {
  const totales = {};
  for (const clave of claves) {
    totales[clave] = 0;
  }
  for (const pedido of pedidos) {
    if (pedido.periodo in totales) {
      totales[pedido.periodo] += pedido.cantidad;
    }
  }
  return totales;
}

function sumarPorEquipo(pedidos) {
  const totales = {};
  for (const pedido of pedidos) {
    totales[pedido.equipo] = (totales[pedido.equipo] || 0) + pedido.cantidad;
  }
  return totales;
}

async function getConsumo(actor, filters = {}) {
  const [solicitudes, alias] = await Promise.all([
    solicitudesService.listSolicitudesForExport(actor, filters),
    productoAliasService.buildResolver(),
  ]);
  return calcularConsumo(solicitudes, alias, filters);
}

/** Cuantas solicitudes y cuanto de cada producto hubo en un conjunto. */
function contarPedidos({ productos, solicitudesConsideradas, solicitudesPorEquipo }) {
  return {
    solicitudes: solicitudesConsideradas,
    por_equipo: solicitudesPorEquipo,
    productos: Object.fromEntries(
      [...productos].map(([clave, { pedidos, solicitudes }]) => [
        clave,
        {
          unidades: pedidos.reduce((suma, { cantidad }) => suma + cantidad, 0),
          veces: solicitudes.size,
        },
      ])
    ),
  };
}

/**
 * Los mismos dias, justo antes. Si el portal recien empezaba a usarse no se
 * compara: todo pareceria haber subido.
 */
async function traerAnterior(actor, filters, alias) {
  const antes = panorama.periodoAnterior(filters);
  if (!antes) {
    return { disponible: false };
  }
  const { dias, ...rango } = antes;
  const [solicitudes, previas] = await Promise.all([
    solicitudesService.listSolicitudesForExport(actor, { ...filters, ...rango }),
    solicitudesService.listSolicitudes(actor, {
      ...filters,
      fechaDesde: "",
      fechaHasta: rango.fechaDesde,
      limit: 1,
    }),
  ]);
  return {
    disponible: previas.total > 0,
    dias,
    ...contarPedidos(recolectarPedidos(solicitudes, alias, "mes")),
  };
}

/** Lo que ve la pantalla de Reportes: el consumo y ademas su lectura simple. */
async function getReporte(actor, filters = {}) {
  const [solicitudes, alias] = await Promise.all([
    solicitudesService.listSolicitudesForExport(actor, filters),
    productoAliasService.buildResolver(),
  ]);
  const anterior = await traerAnterior(actor, filters, alias);
  const consumo = calcularConsumo(solicitudes, alias, filters);
  const { agrupacion, claves } = consumo.periodo;
  const { productos, solicitudesConsideradasCrudas: consideradas } = recolectarPedidos(
    solicitudes,
    alias,
    agrupacion
  );
  const filas = new Map(consumo.productos.map((fila) => [fila.clave, fila]));

  const porPeriodo = Object.fromEntries(claves.map((clave) => [clave, 0]));
  for (const { created_at: fecha } of consideradas) {
    const clave = periodos.periodoDe(fecha, agrupacion)?.clave;
    if (clave in porPeriodo) {
      porPeriodo[clave] += 1;
    }
  }

  return {
    ...consumo,
    panorama: {
      anterior,
      // Se cuentan solicitudes y no unidades: pares, rollos y litros no se suman.
      serie_solicitudes: claves.map((clave) => porPeriodo[clave]),
      entregas: panorama.medirEntregas(consideradas),
      equipos: panorama.resumirEquipos(consideradas, productos, filas, anterior.por_equipo),
    },
  };
}

function calcularConsumo(solicitudes, alias, filters) {
  const agrupacion = periodos.normalizarAgrupacion(filters.agrupacion);

  const {
    productos,
    periodosVistos,
    equiposVistos,
    totalUnidades,
    solicitudesConsideradas,
    solicitudesPorEquipo,
    clavesPorSolicitud,
    solicitudesConsideradasCrudas,
  } = recolectarPedidos(solicitudes, alias, agrupacion);

  // El ultimo periodo casi siempre esta a medias: si se pide "este mes", el mes
  // en curso lleva pocos dias. Contarlo como un periodo completo hace que
  // siempre parezca una caida. Se muestra en el grafico pero no se usa para
  // calcular stock ni tendencia.
  const hasta = periodos.finDelDia(filters.fechaHasta);
  const corte = hasta && hasta < new Date() ? hasta : new Date();
  const enPeriodos = periodos.completar(periodosVistos.values(), agrupacion, corte);
  const clavesPeriodo = enPeriodos.map(({ clave }) => clave);
  const ultimo = enPeriodos.at(-1);
  const periodoIncompleto = ultimo?.fin > corte ? ultimo.clave : null;

  const clavesCompletas = clavesPeriodo.filter((c) => c !== periodoIncompleto);

  const atipicosGlobales = [];

  const filas = [...productos.values()]
    .map((registro) => {
      const variantes = [...registro.variantes.entries()]
        .map(([nombre, conteo]) => ({ nombre, conteo }))
        .sort((a, b) => b.conteo - a.conteo);

      const unidadMasUsada = [...registro.unidades.entries()].sort((a, b) => b[1] - a[1])[0];

      // Un mismo producto puede haber quedado con unidades distintas: 100
      // "unidades" de agua potable y 60 "litros" de agua. Sumarlos da 160 de
      // nada. Se detecta y se muestra el desglose en vez de esconderlo bajo la
      // unidad mas frecuente, que era lo que pasaba antes.
      const desgloseUnidades = [...registro.cantidadPorUnidad.entries()]
        .map(([unidad, total]) => ({ unidad, total, pedidos: registro.unidades.get(unidad) || 0 }))
        .sort((a, b) => b.total - a.total);

      // Las lineas sin unidad escrita no son un conflicto: son datos sin
      // etiquetar. El conflicto real es tener dos unidades distintas de verdad.
      const unidadEnConflicto = desgloseUnidades.length > 1;

      if (registro.sinUnidad > 0) {
        desgloseUnidades.push({ unidad: "", total: registro.sinUnidad, pedidos: 0, sin_unidad: true });
      }

      // 1. Pedidos anormalmente altos, mirando las lineas individuales.
      const atipicos = estadistica.detectarAtipicos(registro.pedidos);
      const idsAtipicos = new Set(
        atipicos.map((a) => `${a.solicitud_id}|${a.nombre_escrito}|${a.cantidad}`)
      );

      // 2. El stock se calcula ignorandolos: son justamente lo que no hay que
      //    tener en bodega todos los meses.
      const pedidosNormales = registro.pedidos.filter(
        (p) => !idsAtipicos.has(`${p.solicitud_id}|${p.nombre_escrito}|${p.cantidad}`)
      );

      const porPeriodo = sumarPorPeriodo(registro.pedidos, clavesPeriodo);
      const porPeriodoNormal = sumarPorPeriodo(pedidosNormales, clavesPeriodo);

      const totalUnidadesProducto = registro.pedidos.reduce((acc, p) => acc + p.cantidad, 0);
      const unidadesAtipicas = atipicos.reduce((acc, a) => acc + a.cantidad, 0);

      // Un producto que recien empezo a pedirse en junio no tiene "consumo cero"
      // en mayo: simplemente no existia. Contar esos meses hundiria la mediana
      // y haria parecer que el consumo se disparo. Se cuenta desde su primer
      // periodo con movimiento.
      const primeraConConsumo = clavesPeriodo.find((c) => (porPeriodo[c] || 0) > 0);
      const desdeQueExiste = primeraConConsumo
        ? clavesPeriodo.slice(clavesPeriodo.indexOf(primeraConConsumo))
        : clavesPeriodo;

      // Un periodo con un pedido atipico no es un periodo de consumo cero: es
      // un periodo del que no sabemos el consumo real. Se descarta entero, en
      // vez de contarlo como 0, que hundiria la mediana y la tendencia.
      const periodosConAtipico = new Set(atipicos.map((a) => a.periodo));
      const clavesConfiables = desdeQueExiste.filter(
        (c) => clavesCompletas.includes(c) && !periodosConAtipico.has(c)
      );
      const serieConfiable = (clavesConfiables.length ? clavesConfiables : clavesPeriodo).map(
        (c) => porPeriodoNormal[c]
      );

      const stock = estadistica.sugerirStock(serieConfiable);
      const tendencia = estadistica.calcularTendencia(serieConfiable);

      // Cuanto se va a pedir el proximo periodo, con su nivel de confianza.
      const proyeccion = estadistica.proyectarProximo(serieConfiable);

      // Precedencia del nombre visible: el renombre manual manda, despues el
      // elegido al unificar, y al final el automatico (la escritura mas comun).
      const nombrePersonalizado = alias.nombrePersonalizadoDe(registro.clave);
      const nombreElegido = alias.nombreDe(registro.clave);
      const unificadosAMano = alias.variantesDe(registro.clave);
      const nombre =
        nombrePersonalizado || nombreElegido || pickNombreVisible(variantes) || registro.clave;

      for (const atipico of atipicos) {
        atipicosGlobales.push({ ...atipico, producto: nombre, clave: registro.clave });
      }

      return {
        clave: registro.clave,
        nombre,
        // Distingue el nombre automatico de uno puesto a mano: la vista usa
        // esto para ofrecer "Quitar renombre" en vez de "Renombrar".
        nombre_personalizado: Boolean(nombrePersonalizado),
        variantes,
        escrito_de_formas: variantes.length,
        unidad: unidadMasUsada ? unidadMasUsada[0] : "",

        // Cuando hay mas de una unidad, el total de arriba es una suma de peras
        // con manzanas. Se marca para que la vista lo advierta y para que el
        // calculo de reposicion se niegue a dar una politica sobre datos que no
        // se pueden sumar.
        unidad_en_conflicto: unidadEnConflicto,
        desglose_unidades: desgloseUnidades,

        total_unidades: totalUnidadesProducto,
        total_solicitudes: registro.solicitudes.size,

        // Serie alineada a periodo.claves. Como arreglo y no como objeto: en la
        // vista semanal la mayoria de los valores son 0, y repetir la clave en
        // cada uno multiplicaba por diez el peso de la respuesta.
        serie: clavesPeriodo.map((c) => porPeriodo[c] || 0),
        por_equipo: sumarPorEquipo(registro.pedidos),

        // Cuanto conviene mantener de este producto, por simulacion Monte
        // Carlo sobre las semanas realmente observadas. Solo en vista semanal:
        // el modelo razona en semanas, y correrlo sobre meses daria un numero
        // que no significa lo que dice.
        //
        // No se simula si el producto mezcla unidades: una demanda que suma
        // litros con unidades no se puede proyectar, y dar un numero igual
        // seria peor que no darlo.
        simulacion:
          agrupacion === "semana" && !unidadEnConflicto
            ? simulacion.simularNivelAMantener({
                demandaSemanal: clavesPeriodo.map((c) => porPeriodo[c] || 0),
                // Iteraciones mas bajas que el maximo: con muchos productos en
                // una sola respuesta, 4000 ya da un percentil estable y el
                // reporte no se hace lento.
                iteraciones: 4000,
              })
            : null,

        // Estadistica robusta: la mediana no se mueve por un pedido raro.
        tipico: stock.tipico,
        sugerido_min: stock.minimo,
        sugerido_max: stock.maximo,
        regularidad: stock.regularidad,
        periodos_con_consumo: stock.periodos_con_consumo,
        tendencia,
        proyeccion,

        // Solo el conteo: el detalle de cada pedido anomalo viaja una vez en la
        // lista global, no repetido dentro de cada producto.
        atipicos: atipicos.length,
        unidades_atipicas: unidadesAtipicas,

        // Uso interno del calculo general, no se envia al navegador.
        __porPeriodoNormal: porPeriodoNormal,
      };
    })
    .sort((a, b) => b.total_unidades - a.total_unidades);

  // El grafico muestra el consumo real -incluidos los atipicos, porque se
  // pidieron de verdad- pero la tendencia se lee sobre los datos limpios.
  const serieGeneral = clavesPeriodo.map((_, i) =>
    filas.reduce((acc, f) => acc + (f.serie[i] || 0), 0)
  );
  const serieGeneralNormal = clavesPeriodo.map((clave) =>
    filas.reduce((acc, f) => acc + (f.__porPeriodoNormal[clave] || 0), 0)
  );

  const indicesCompletos = clavesPeriodo
    .map((c, i) => (c === periodoIncompleto ? -1 : i))
    .filter((i) => i >= 0);

  // Campo de trabajo interno: no tiene por que viajar al navegador.
  for (const fila of filas) {
    delete fila.__porPeriodoNormal;
  }

  return {
    periodo: {
      desde: filters.fechaDesde || null,
      hasta: filters.fechaHasta || null,
      agrupacion,
      claves: clavesPeriodo,
      etiquetas: enPeriodos.map(({ etiqueta }) => etiqueta),
      // Se avisa cual esta a medias para que el grafico lo marque y nadie lea
      // una caida donde solo faltan dias por transcurrir.
      incompleto: periodoIncompleto,
      etiqueta_incompleto: periodoIncompleto ? ultimo.etiqueta : null,
    },
    totales: {
      productos_distintos: filas.length,
      unidades: totalUnidades,
      solicitudes: solicitudesConsideradas,
      periodos: clavesPeriodo.length,
      pedidos_atipicos: atipicosGlobales.length,
    },
    // Serie general alineada a periodo.claves, mas su media movil para dibujar
    // la tendencia de fondo sin el ruido de los altibajos.
    // De que estan hechas las unidades del total y de la proyeccion. Sin esto,
    // "proxima semana ~193" es un numero sin significado: suma pares con
    // rollos con litros, que no se pueden sumar entre si. Se entrega el
    // desglose para poder decirlo en pantalla en vez de esconderlo.
    unidades_globales: (() => {
      const porUnidad = new Map();
      for (const fila of filas) {
        for (const parte of fila.desglose_unidades || []) {
          const clave = parte.unidad || "";
          porUnidad.set(clave, (porUnidad.get(clave) || 0) + parte.total);
        }
      }
      const partes = [...porUnidad.entries()]
        .map(([unidad, total]) => ({ unidad, total }))
        .sort((a, b) => b.total - a.total);
      const conNombre = partes.filter((x) => x.unidad);
      return {
        partes,
        mezcladas: conNombre.length > 1,
        unidad_dominante: conNombre[0]?.unidad || "",
      };
    })(),

    serie_general: serieGeneral,
    media_movil: estadistica.mediaMovil(serieGeneral, agrupacion === "semana" ? 4 : 3),
    tendencia_general: estadistica.calcularTendencia(
      indicesCompletos.map((i) => serieGeneralNormal[i])
    ),
    proyeccion_general: estadistica.proyectarProximo(
      indicesCompletos.map((i) => serieGeneralNormal[i]),
      agrupacion === "semana" ? 4 : 3
    ),
    equipos: [...equiposVistos].sort(),
    productos: filas,

    // Analisis que no se ve mirando la tabla producto por producto.
    analisis: {
      equipos: analisis.compararEquipos(filas, solicitudesPorEquipo),
      estacionalidad: analisis.calcularEstacionalidad(solicitudesConsideradasCrudas),
      asociados: analisis.detectarProductosAsociados(
        clavesPorSolicitud,
        new Map(filas.map((f) => [f.clave, f.nombre]))
      ),

      // Clasificacion ABC: responde "para donde se estan yendo las cosas", que
      // es lo que le preguntan a la secretaria. Se entregan los dos criterios
      // porque miden cosas distintas y ninguno es "el correcto": por cantidad
      // es lo intuitivo pero mezcla unidades, y por frecuencia es comparable
      // entre productos porque cuenta veces y no unidades.
      abc: analisis.clasificarABC(filas, { criterio: "cantidad" }),
      abc_por_frecuencia: analisis.clasificarABC(filas, { criterio: "frecuencia" }),
    },
    // Pedidos que se salen de lo normal. No se borran: se muestran para que
    // alguien confirme si fue un error de tipeo o un consumo real.
    atipicos: atipicosGlobales
      .sort((a, b) => (b.veces_lo_tipico || 0) - (a.veces_lo_tipico || 0))
      .slice(0, 30),
    // Candidatos a ser el mismo producto escrito distinto. Nunca se unen solos.
    posibles_duplicados: detectarPosiblesDuplicados(filas.map((f) => f.clave)).map(
      (sugerencia) => ({
        ...sugerencia,
        nombres: sugerencia.claves.map(
          (clave) => filas.find((f) => f.clave === clave)?.nombre || clave
        ),
      })
    ),
  };
}

/**
 * Cada pedido individual de un producto: fecha, cantidad, equipo, quien lo
 * pidio y el numero de la solicitud para ir a verla. Es el detalle que pide
 * la secretaria al abrir un producto puntual -"cuando se pidio, para quien"-
 * y por eso queda en un endpoint aparte: cargarlo siempre en getConsumo
 * repetiria esta lista dentro de cada uno de los productos del periodo.
 */
async function getPedidosDeProducto(actor, filters = {}) {
  const claveBuscada = buildProductoKey(filters.clave);
  if (!claveBuscada) {
    throw new Error("Falta indicar el producto");
  }

  const [solicitudes, alias] = await Promise.all([
    solicitudesService.listSolicitudesForExport(actor, filters),
    productoAliasService.buildResolver(),
  ]);

  const { productos } = recolectarPedidos(
    solicitudes,
    alias,
    periodos.normalizarAgrupacion(filters.agrupacion)
  );

  const registro = productos.get(claveBuscada);
  if (!registro) {
    return { producto: null, pedidos: [] };
  }

  const atipicos = estadistica.detectarAtipicos(registro.pedidos);
  const idsAtipicos = new Set(
    atipicos.map((a) => `${a.solicitud_id}|${a.nombre_escrito}|${a.cantidad}`)
  );

  const nombre =
    alias.nombrePersonalizadoDe(claveBuscada) ||
    alias.nombreDe(claveBuscada) ||
    pickNombreVisible(
      [...registro.variantes.entries()].map(([nombre_, conteo]) => ({ nombre: nombre_, conteo }))
    ) ||
    claveBuscada;

  const pedidos = [...registro.pedidos]
    .sort((a, b) => periodos.instante(b.fecha) - periodos.instante(a.fecha))
    .map((p) => ({
      solicitud_id: p.solicitud_id,
      fecha: p.fecha,
      fecha_corta: p.fecha_corta,
      cantidad: p.cantidad,
      equipo: p.equipo,
      solicitante: p.solicitante,
      nombre_escrito: p.nombre_escrito,
      atipico: idsAtipicos.has(`${p.solicitud_id}|${p.nombre_escrito}|${p.cantidad}`),
    }));

  return {
    producto: { clave: claveBuscada, nombre },
    total_pedidos: pedidos.length,
    pedidos,
  };
}

/**
 * Todos los pedidos del periodo, uno por fila, con el mes y quien los pidio.
 * Responde "cuantos X se pidieron este anio, por mes y por persona", que el
 * resumen por producto no deja ver. Solo lo usa la exportacion a Excel: en
 * pantalla seria una lista demasiado larga.
 */
async function getPedidosDetalle(actor, filters = {}) {
  const [solicitudes, alias] = await Promise.all([
    solicitudesService.listSolicitudesForExport(actor, filters),
    productoAliasService.buildResolver(),
  ]);

  const { productos } = recolectarPedidos(solicitudes, alias, "mes");

  const pedidos = [];
  for (const [clave, registro] of productos) {
    const nombre =
      alias.nombrePersonalizadoDe(clave) ||
      alias.nombreDe(clave) ||
      pickNombreVisible(
        [...registro.variantes.entries()].map(([nombre_, conteo]) => ({ nombre: nombre_, conteo }))
      ) ||
      clave;

    for (const p of registro.pedidos) {
      const periodo = periodos.periodoDe(p.fecha, "mes");
      pedidos.push({
        producto: nombre,
        clave,
        mes_clave: periodo?.clave || "",
        mes: periodo?.etiqueta || "",
        fecha: p.fecha,
        fecha_corta: p.fecha_corta,
        cantidad: p.cantidad,
        unidad: p.unidad,
        equipo: p.equipo,
        solicitante: p.solicitante,
        solicitud_id: p.solicitud_id,
        nombre_escrito: p.nombre_escrito,
      });
    }
  }

  pedidos.sort((a, b) => periodos.instante(a.fecha) - periodos.instante(b.fecha));
  return pedidos;
}

module.exports = {
  getConsumo,
  getReporte,
  getPedidosDeProducto,
  getPedidosDetalle,
};
