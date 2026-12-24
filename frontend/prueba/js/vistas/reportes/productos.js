// Productos: uno por uno, cuanto se pide y si va subiendo o bajando. Al abrir
// uno se ve su evolucion, que equipo lo pide, cuanto tener y cada pedido.

import { esperarPausa, pintar } from "../../compartido/dom.js";
import { barrasHtml } from "../../compartido/graficos.js";
import { icono } from "../../compartido/iconos.js";
import { consulta, contar, escapar, normalizar, numero } from "../../compartido/texto.js";
import { cantidadConUnidad, unidadPara } from "../../compartido/unidades.js";
import { apiRequest } from "../../nucleo/api.js";
import { mostrarError } from "../../nucleo/mensajes.js";
import { CONFIANZA, evolucionHtml, nivelDe, vacioHtml } from "./comun.js";
import { cambioDeProducto } from "./hallazgos.js";
import { abrirRenombrar, abrirUnificar } from "./nombrar.js";

const ORDEN = {
  veces: { nombre: "Más pedidos", valor: (p) => p.total_solicitudes },
  total: { nombre: "Mayor cantidad", valor: (p) => p.total_unidades },
  proximo: { nombre: "Más se va a necesitar", valor: (p) => Number(p.proyeccion?.valor || 0) },
  revisar: { nombre: "Con cantidades raras", valor: (p) => p.atipicos },
  nombre: { nombre: "Por nombre" },
};

function ordenar(productos, orden) {
  const { valor } = ORDEN[orden];
  return [...productos].sort((a, b) =>
    valor ? valor(b) - valor(a) : normalizar(a.nombre).localeCompare(normalizar(b.nombre))
  );
}

/** Encuentra tambien por como lo escribio alguien, no solo por su nombre final. */
const calza = ({ nombre, variantes }, buscado) =>
  [nombre, ...variantes.map((variante) => variante.nombre)].some((texto) =>
    normalizar(texto).includes(buscado)
  );

// ── La fila ──────────────────────────────────────────────────────────────────

/** Litros y unidades no se suman: se muestra cada parte. */
function totalHtml({ unidad_en_conflicto: mezcla, desglose_unidades: partes, total_unidades: total, unidad }) {
  return mezcla
    ? partes
        .map((parte) => `<b>${numero(parte.total)}</b> ${escapar(parte.unidad ? unidadPara(parte.total, parte.unidad) : "sin unidad")}`)
        .join(" + ")
    : `<b>${numero(total)}</b> ${escapar(unidadPara(total, unidad))}`;
}

function proximoHtml(producto) {
  if (!producto.proyeccion) {
    return "<small>Falta historial</small>";
  }
  if (!(producto.proyeccion.valor > 0)) {
    return "<small>Nada por ahora</small>";
  }
  const { corto, tono, texto } = CONFIANZA[nivelDe(producto)];
  return `<b>${numero(producto.proyeccion.valor)}</b>
    <small title="${texto}"><i class="punto" data-tono="${tono}"></i>${corto}</small>`;
}

/** Frente a los mismos dias de antes. Con muy pocos pedidos no se dice nada. */
function cambioHtml(cambio) {
  if (!cambio) {
    return "<small>–</small>";
  }
  if (cambio.nuevo) {
    return "<small>No se pedía</small>";
  }
  const { porcentaje } = cambio;
  if (Math.abs(porcentaje) < 10) {
    return "Parecido";
  }
  return `${icono(porcentaje > 0 ? "arriba" : "abajo", 14)}${numero(Math.abs(porcentaje))}% ${porcentaje > 0 ? "más" : "menos"}`;
}

function filaHtml(producto, titulos, anterior) {
  const { clave, nombre, escrito_de_formas: formas, atipicos } = producto;
  const celda = (titulo, contenido, clase = "") =>
    `<span class="rep-celda ${clase}"><em>${titulo}</em><span>${contenido}</span></span>`;
  return `
    <details data-clave="${escapar(clave)}">
      <summary>
        <span class="rep-fila">
          <span class="rep-nombre"><strong>${escapar(nombre)}</strong>${
            formas > 1 ? `<small>Agrupa ${formas} formas de escribirlo</small>` : ""
          }${atipicos ? '<small class="estado" data-tono="pendiente">Cantidad rara</small>' : ""}</span>
          ${celda(titulos.total, totalHtml(producto), "es-total")}
          ${celda(titulos.veces, numero(producto.total_solicitudes))}
          ${celda(titulos.cambio, cambioHtml(cambioDeProducto(producto, anterior)), "es-cambio")}
          ${celda(titulos.proximo, proximoHtml(producto), "es-proximo")}
          ${icono("abajo", 18)}
        </span>
      </summary>
      <div class="rep-ficha"></div>
    </details>`;
}

// ── La ficha ─────────────────────────────────────────────────────────────────

/** Una sola recomendacion: la simulacion si alcanza el historial; si no, el rango. */
function mantenerHtml({ simulacion, sugerido_min: minimo, sugerido_max: maximo, unidad }, porSemana) {
  const titulo = "<h3>Cuánto conviene tener en bodega</h3>";
  if (!simulacion?.disponible) {
    return maximo > 0
      ? `<section>${titulo}<p>Entre ${numero(minimo)} y <b>${escapar(cantidadConUnidad(maximo, unidad))}</b> para ${
          porSemana ? "una semana" : "un mes"
        }. Hay poco historial: úsalo como referencia.</p></section>`
      : "";
  }
  const { detalle, semanas_atipicas: raras = [], nivel_a_mantener: nivel, nivel_servicio: servicio } = simulacion;
  const { minimo: rapido, probable, maximo: lento } = detalle.lead_time_dias;
  return `
    <section>${titulo}
      <p><b class="rep-grande">${escapar(cantidadConUnidad(nivel, unidad))}</b></p>
      <p>Con eso alcanza en ${numero(Math.round(servicio * 100))} de cada 100 semanas.</p>
      ${
        raras.length
          ? `<p class="rep-nota">No cuenta ${contar(raras.length, "semana")} con una cantidad rara (${raras
              .map(({ cantidad }) => numero(cantidad))
              .join("; ")}).</p>`
          : ""
      }
      <details class="rep-metodo"><summary>Cómo se calculó</summary>
        <p>Se miraron ${numero(detalle.semanas_observadas)} semanas. En promedio se piden ${numero(detalle.demanda_media_semanal)}
          por semana, y se supuso que una compra demora de ${rapido} a ${lento} días en llegar, casi siempre ${probable}.
          Con esos datos se probaron ${numero(detalle.iteraciones)} semanas posibles.</p>
      </details>
    </section>`;
}

/** Lo que casi siempre se pide en la misma solicitud. */
function juntosHtml({ nombre }, asociados) {
  const suyos = (asociados?.pares || []).filter(({ producto }) => producto === nombre).slice(0, 3);
  return suyos.length
    ? `<section><h3>Se suele pedir junto con</h3><ul class="rep-juntos">${suyos
        .map(
          ({ se_pide_con: otro, confianza }) =>
            `<li><strong>${escapar(otro)}</strong><span>${numero(confianza)} de cada 100 veces</span></li>`
        )
        .join("")}</ul></section>`
    : "";
}

function fichaHtml(producto, { periodo, analisis }, porSemana) {
  const { por_equipo: porEquipo, variantes, periodos_con_consumo: conConsumo } = producto;
  const equipos = Object.entries(porEquipo || {})
    .map(([nombre, valor]) => ({ nombre, valor }))
    .sort((a, b) => b.valor - a.valor);
  return `
    <div>
      <section><h3>Cuánto se ha pedido</h3>${evolucionHtml(producto.serie, periodo)}
        ${conConsumo <= 1 ? '<p class="rep-nota">Casi no hay historial: toma estas cifras solo como referencia.</p>' : ""}</section>
      ${
        variantes.length > 1
          ? `<section><h3>Cómo lo escribieron</h3><p>${variantes
              .map(({ nombre, conteo }) => `${escapar(nombre)} (${numero(conteo)})`)
              .join(" · ")}</p></section>`
          : ""
      }
    </div>
    <div>
      <section><h3>Por equipo</h3>${barrasHtml(equipos)}</section>
      ${mantenerHtml(producto, porSemana)}
      ${juntosHtml(producto, analisis?.asociados)}
    </div>
    <div class="rep-pedidos"></div>
    <div class="fila-botones">
      <button type="button" class="boton suave" data-pedidos>${icono("solicitudes", 18)}Ver cada pedido</button>
      <button type="button" class="boton fantasma" data-renombrar>Cambiar nombre</button>
      <button type="button" class="boton fantasma" data-unificar>Unificar con otro</button>
    </div>`;
}

const pedidosHtml = ({ pedidos }) => `
  <h3>${contar(pedidos.length, "pedido")}</h3>
  <div class="tabla-caja"><table class="tabla">
    <thead><tr><th>Fecha</th><th class="num">Cantidad</th><th>Equipo</th><th>Lo pidió</th><th>Solicitud</th></tr></thead>
    <tbody>${pedidos
      .map(
        (pedido) => `
          <tr><td>${escapar(pedido.fecha_corta)}</td>
            <td class="num"><b>${numero(pedido.cantidad)}</b>${
              pedido.atipico ? ' <span class="estado" data-tono="pendiente">cantidad rara</span>' : ""
            }</td>
            <td>${escapar(pedido.equipo)}</td><td>${escapar(pedido.solicitante)}</td>
            <td><a href="#/solicitudes/${pedido.solicitud_id}">#${pedido.solicitud_id}</a></td></tr>`
      )
      .join("")}</tbody></table></div>`;

// ── La pestaña ───────────────────────────────────────────────────────────────

export function crearProductos({ caja, senal, porSemana, filtros, recargar }) {
  let datos = null;
  let buscado = "";
  let orden = "veces";
  let abrirUnico = false;

  caja.innerHTML = `
    <section class="panel">
      <header class="encabezado">
        <label class="buscador">${icono("buscar", 18)}<span class="sr-only">Buscar producto</span>
          <input type="search" placeholder="Buscar producto" autocomplete="off" /></label>
        <label class="sr-only" for="rep-orden">Ordenar</label>
        <select id="rep-orden">${Object.entries(ORDEN)
          .map(([id, { nombre }]) => `<option value="${id}">${nombre}</option>`)
          .join("")}</select>
      </header>
      <div class="rep-lista"></div>
    </section>`;
  const lista = caja.querySelector(".rep-lista");
  const buscador = caja.querySelector("input");
  const productoDe = (elemento) =>
    datos.productos.find(({ clave }) => clave === elemento.closest("[data-clave]").dataset.clave);

  const titulos = () => ({
    total: "Cuánto se pidió",
    veces: "Veces",
    cambio: "Frente a antes",
    proximo: porSemana() ? "Próxima semana" : "Próximo mes",
  });

  function pintarLista() {
    const texto = normalizar(buscado);
    const visibles = ordenar(
      texto ? datos.productos.filter((producto) => calza(producto, texto)) : datos.productos,
      orden
    );
    if (!visibles.length) {
      pintar(
        lista,
        texto
          ? vacioHtml("buscar", `Nada con “${buscado}”`, "Prueba con una parte del nombre, o con un período más largo.")
          : vacioHtml("reportes", "Sin pedidos en este período", "Elige uno más largo, u otro equipo.")
      );
      return;
    }
    const nombres = titulos();
    pintar(
      lista,
      `<div class="rep-fila es-cabeza" aria-hidden="true"><span>Producto</span>${Object.values(nombres)
        .map((nombre) => `<span>${nombre}</span>`)
        .join("")}<i></i></div>${visibles.map((producto) => filaHtml(producto, nombres, datos.panorama.anterior)).join("")}`
    );
    if (abrirUnico) {
      abrirUnico = false;
      const exacto = visibles.find(({ nombre }) => normalizar(nombre) === texto) || visibles[0];
      lista.querySelector(`[data-clave="${CSS.escape(exacto.clave)}"]`).open = true;
    }
  }

  async function traerPedidos(boton) {
    const destino = boton.closest(".rep-ficha").querySelector(".rep-pedidos");
    boton.disabled = true;
    try {
      const { clave } = productoDe(boton);
      const { data } = await apiRequest(`/api/reportes/consumo/detalle${consulta({ clave, ...filtros() })}`, {
        signal: senal,
      });
      pintar(destino, pedidosHtml(data));
      boton.remove();
    } catch (error) {
      boton.disabled = false;
      mostrarError(error);
    }
  }

  // La ficha se arma recien al abrirla: con 80 productos serian 80 graficos.
  lista.addEventListener(
    "toggle",
    (evento) => {
      const ficha = evento.target.querySelector(":scope > .rep-ficha");
      if (evento.target.open && ficha && !ficha.childElementCount) {
        ficha.innerHTML = fichaHtml(productoDe(ficha), datos, porSemana());
      }
    },
    true
  );
  lista.addEventListener("click", (evento) => {
    const boton = evento.target.closest("button");
    if (!boton) {
      return;
    }
    // Al volver, se busca por el nombre nuevo para no perder de vista el producto.
    const alGuardar = async (nombre) => {
      if (nombre && buscado) {
        buscador.value = nombre;
        buscado = nombre;
      }
      await recargar();
    };
    if ("pedidos" in boton.dataset) {
      traerPedidos(boton);
    } else if ("renombrar" in boton.dataset) {
      abrirRenombrar(productoDe(boton), alGuardar);
    } else if ("unificar" in boton.dataset) {
      abrirUnificar({ productos: datos.productos, claves: [productoDe(boton).clave], alGuardar });
    }
  });
  buscador.addEventListener(
    "input",
    esperarPausa(() => {
      buscado = buscador.value.trim();
      if (datos) {
        pintarLista();
      }
    }, 120)
  );
  caja.querySelector("select").addEventListener("change", (evento) => {
    orden = evento.target.value;
    pintarLista();
  });

  return {
    pintar(nuevos) {
      datos = nuevos;
      pintarLista();
    },
    /** Llega desde el resumen o desde una solicitud: busca y lo deja abierto. */
    buscar(texto) {
      buscado = texto;
      buscador.value = texto;
      abrirUnico = true;
    },
  };
}
