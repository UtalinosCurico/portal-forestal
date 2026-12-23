// Productos: uno por uno, cuanto se pide y cuanto conviene tener. Al abrir uno
// se ve su evolucion, que equipo lo pide y cada pedido.

import { esperarPausa, pintar } from "../../compartido/dom.js";
import { barrasHtml, columnasHtml } from "../../compartido/graficos.js";
import { icono } from "../../compartido/iconos.js";
import { consulta, contar, escapar, normalizar, numero } from "../../compartido/texto.js";
import { unidadPara } from "../../compartido/unidades.js";
import { apiRequest } from "../../nucleo/api.js";
import { mostrarError } from "../../nucleo/mensajes.js";
import { CONFIANZA, evolucionHtml, nivelDe, tendenciaHtml, vacioHtml } from "./comun.js";
import { abrirRenombrar, abrirUnificar } from "./nombrar.js";

const ORDEN = {
  total: { nombre: "Más pedidos", valor: (p) => p.total_unidades },
  veces: { nombre: "Pedidos más seguido", valor: (p) => p.total_solicitudes },
  proximo: { nombre: "Más se estima", valor: (p) => Number(p.proyeccion?.valor || 0) },
  revisar: { nombre: "Con pedidos a revisar", valor: (p) => p.atipicos },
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

const plural = (n, uno, varios) => (n === 1 ? uno : varios);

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
    return "<small>Sin historial</small>";
  }
  const { corto, tono, texto } = CONFIANZA[nivelDe(producto)];
  return `<b>${numero(producto.proyeccion.valor)}</b>
    <small title="${texto}"><i class="punto" data-tono="${tono}"></i>${corto}</small>`;
}

function filaHtml(producto, titulos) {
  const { clave, nombre, escrito_de_formas: formas, regularidad, atipicos } = producto;
  const celda = (titulo, contenido, clase = "") =>
    `<span class="rep-celda ${clase}"><em>${titulo}</em><span>${contenido}</span></span>`;
  return `
    <details data-clave="${escapar(clave)}">
      <summary>
        <span class="rep-fila">
          <span class="rep-nombre"><strong>${escapar(nombre)}</strong>${
            formas > 1 ? `<small>Agrupa ${formas} formas de escribirlo</small>` : ""
          }</span>
          ${celda(titulos.total, totalHtml(producto), "es-total")}
          ${celda("Típico", numero(producto.tipico))}
          ${celda(titulos.stock, `${numero(producto.sugerido_min)} a <b>${numero(producto.sugerido_max)}</b>`)}
          ${celda(titulos.proximo, proximoHtml(producto), "es-proximo")}
          <span class="rep-celda es-texto"><em>${titulos.comportamiento}</em><span>${escapar(regularidad?.etiqueta || "")}
            <small>${tendenciaHtml(producto.tendencia)}</small>
            ${atipicos ? `<small class="estado" data-tono="pendiente">${numero(atipicos)} a revisar</small>` : ""}</span></span>
          ${icono("abajo", 18)}
        </span>
      </summary>
      <div class="rep-ficha"></div>
    </details>`;
}

// ── La ficha ─────────────────────────────────────────────────────────────────

function mantenerHtml(simulacion) {
  if (!simulacion) {
    return "";
  }
  if (!simulacion.disponible) {
    return `<section><h3>Cuánto conviene mantener</h3><p class="rep-nota">${escapar(simulacion.mensaje || "Faltan datos.")}</p></section>`;
  }
  const { detalle, semanas_atipicas: raras = [] } = simulacion;
  const { minimo, probable, maximo } = detalle.lead_time_dias;
  const { p50, p90, p99 } = detalle.percentiles;
  return `
    <section>
      <h3>Cuánto conviene mantener</h3>
      <p>${escapar(simulacion.frase)}.</p>
      ${
        raras.length
          ? `<p class="rep-nota">Sin contar ${contar(raras.length, "semana")} con pedidos fuera de lo normal (${raras
              .map(({ cantidad }) => numero(cantidad))
              .join("; ")}): ${plural(raras.length, "revísala", "revísalas")} por si fue un error al escribir.</p>`
          : ""
      }
      <details class="rep-metodo"><summary>Cómo se calculó</summary>
        <dl>
          <dt>Consumo medio</dt><dd>${numero(detalle.demanda_media_semanal)} por semana</dd>
          <dt>Semanas usadas</dt><dd>${numero(detalle.semanas_observadas)}</dd>
          <dt>Demora en llegar</dt><dd>${minimo} a ${maximo} días, normalmente ${probable}</dd>
          <dt>Variabilidad</dt><dd>${escapar(detalle.sobredispersion?.interpretacion || "-")}</dd>
          <dt>Método</dt><dd>${escapar(detalle.metodo)}, ${numero(detalle.iteraciones)} iteraciones</dd>
        </dl>
        <p>Con ${numero(p50)} alcanza la mitad de las semanas; con ${numero(p90)}, el 90%; con ${numero(p99)}, el 99%.</p>
        ${columnasHtml(
          detalle.histograma.map(({ desde, hasta, cuenta }) => ({
            etiqueta: numero(desde),
            titulo: `Entre ${numero(desde)} y ${numero(hasta)}`,
            valor: cuenta,
          })),
          { numeros: false }
        )}
        <p class="rep-nota">${escapar(simulacion.advertencia_censura)}</p>
      </details>
    </section>`;
}

function fichaHtml(producto, periodo) {
  const { por_equipo: porEquipo, variantes, periodos_con_consumo: conConsumo } = producto;
  const equipos = Object.entries(porEquipo || {})
    .map(([nombre, valor]) => ({ nombre, valor }))
    .sort((a, b) => b.valor - a.valor);
  return `
    <div>
      <section><h3>Evolución</h3>${evolucionHtml(producto.serie, periodo)}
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
      ${mantenerHtml(producto.simulacion)}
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
              pedido.atipico ? ' <span class="estado" data-tono="pendiente">fuera de lo normal</span>' : ""
            }</td>
            <td>${escapar(pedido.equipo)}</td><td>${escapar(pedido.solicitante)}</td>
            <td><a href="#/solicitudes/${pedido.solicitud_id}">#${pedido.solicitud_id}</a></td></tr>`
      )
      .join("")}</tbody></table></div>`;

// ── La pestaña ───────────────────────────────────────────────────────────────

export function crearProductos({ caja, senal, porSemana, filtros, recargar }) {
  let datos = null;
  let buscado = "";
  let orden = "total";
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
    </section>
    <details class="rep-glosario"><summary>Qué significa cada número</summary>
      <dl>
        <dt>Típico</dt><dd>Lo que se pide en un período normal. Es la mediana, no el promedio: un pedido raro no la mueve.</dd>
        <dt>Stock sugerido</dt><dd>El mínimo cubre un período normal; el máximo, 9 de cada 10. No cuenta los pedidos fuera de lo normal.</dd>
        <dt>Lo que viene</dt><dd>El promedio de los últimos períodos, corregido si hay una tendencia clara.</dd>
        <dt>Comportamiento</dt><dd>Si se pide parejo o a saltos, y si viene subiendo o bajando.</dd>
      </dl>
    </details>`;
  const lista = caja.querySelector(".rep-lista");
  const buscador = caja.querySelector("input");
  const productoDe = (elemento) =>
    datos.productos.find(({ clave }) => clave === elemento.closest("[data-clave]").dataset.clave);

  function titulos() {
    const semana = porSemana();
    return {
      total: "Total",
      tipico: `Típico por ${semana ? "semana" : "mes"}`,
      stock: "Stock sugerido",
      proximo: semana ? "Próxima semana" : "Próximo mes",
      comportamiento: "Comportamiento",
    };
  }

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
        .join("")}<i></i></div>${visibles.map((producto) => filaHtml(producto, nombres)).join("")}`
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
        ficha.innerHTML = fichaHtml(productoDe(ficha), datos.periodo);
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
