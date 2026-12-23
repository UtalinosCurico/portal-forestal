// Resumen: que pedir para el periodo que viene, en que se va el consumo y que
// pedidos conviene revisar.

import { sacarTexto } from "../../compartido/dispositivo.js";
import { pintar } from "../../compartido/dom.js";
import { barrasHtml, cifrasHtml } from "../../compartido/graficos.js";
import { icono } from "../../compartido/iconos.js";
import { contar, escapar, numero } from "../../compartido/texto.js";
import { cantidadConUnidad, unidadPara } from "../../compartido/unidades.js";
import { intentarCon, mostrarMensaje } from "../../nucleo/mensajes.js";
import {
  CONFIANZA,
  enlaceProducto,
  evolucionHtml,
  faltanDatosHtml,
  nivelDe,
  panelHtml,
  tendenciaHtml,
} from "./comun.js";

const A_LA_VISTA = 12;
const LOS_QUE_MAS = 7;

const porPedir = (productos) =>
  productos
    .filter(({ proyeccion }) => Number(proyeccion?.valor) > 0)
    .sort((a, b) => b.proyeccion.valor - a.proyeccion.valor);

export function crearResumen({ caja, porSemana }) {
  let datos = null;
  const desplegados = new Set();
  const proximo = () => (porSemana() ? "la próxima semana" : "el próximo mes");

  // ── Lo que se va a necesitar ───────────────────────────────────────────────

  function grupoHtml(nivel, productos) {
    const { nombre, texto, tono } = CONFIANZA[nivel];
    const suyos = productos.filter((producto) => nivelDe(producto) === nivel);
    const visibles = desplegados.has(nivel) ? suyos : suyos.slice(0, A_LA_VISTA);
    const quedan = suyos.length - visibles.length;
    if (!suyos.length) {
      return "";
    }
    return `
      <section class="rep-grupo">
        <h3><i class="punto" data-tono="${tono}"></i>${nombre}</h3>
        <p>${texto}</p>
        <ul>${visibles
          .map(
            ({ nombre: producto, unidad, proyeccion: { valor } }) => `
              <li><a href="${enlaceProducto(producto)}">${escapar(producto)}</a>
                <b>${numero(valor)}</b><small>${escapar(unidadPara(valor, unidad))}</small></li>`
          )
          .join("")}</ul>
        ${quedan ? `<button type="button" class="boton fantasma chico" data-desplegar="${nivel}">Ver ${contar(quedan, "más", "más")}</button>` : ""}
      </section>`;
  }

  function necesidadHtml() {
    const productos = porPedir(datos.productos);
    if (!productos.length) {
      return panelHtml({
        titulo: `Para ${proximo()}`,
        cuerpo: faltanDatosHtml(`Falta historial para estimar lo de ${proximo()}.`),
      });
    }
    return panelHtml({
      titulo: `Para ${proximo()}`,
      bajada: "Estimado según lo que se ha pedido. No es un pedido automático: revísalo antes de comprar.",
      lado: `<button type="button" class="boton suave" data-accion="copiar">${icono("enviar", 18)}Copiar lista</button>`,
      cuerpo: Object.keys(CONFIANZA)
        .map((nivel) => grupoHtml(nivel, productos))
        .join(""),
    });
  }

  function listaComoTexto() {
    const productos = porPedir(datos.productos);
    const partes = Object.entries(CONFIANZA).map(([nivel, { nombre }]) => {
      const suyos = productos.filter((producto) => nivelDe(producto) === nivel);
      return suyos.length
        ? `${nombre}\n${suyos
            .map((producto) => `- ${producto.nombre}: ${cantidadConUnidad(producto.proyeccion.valor, producto.unidad)}`)
            .join("\n")}`
        : "";
    });
    return [`Para ${proximo()} (estimado)`, ...partes.filter(Boolean)].join("\n\n");
  }

  // ── Consumo ────────────────────────────────────────────────────────────────

  function cifras() {
    const { totales, tendencia_general: tendencia } = datos;
    return cifrasHtml([
      { nombre: "Unidades pedidas", valor: totales.unidades, detalle: tendenciaHtml(tendencia) },
      { nombre: "Productos distintos", valor: totales.productos_distintos },
      { nombre: "Solicitudes", valor: totales.solicitudes },
      { nombre: `Por pedir ${proximo()}`, valor: porPedir(datos.productos).length },
      {
        nombre: totales.pedidos_atipicos === 1 ? "Pedido a revisar" : "Pedidos a revisar",
        valor: totales.pedidos_atipicos,
        accion: totales.pedidos_atipicos ? "revisar" : "",
      },
    ]);
  }

  function consumoHtml() {
    const { periodo } = datos;
    const abierto = periodo.incompleto
      ? ` “${escapar(periodo.etiqueta_incompleto)}” aún no termina: no cuenta para la tendencia ni el stock.`
      : "";
    return panelHtml({
      titulo: `Consumo por ${porSemana() ? "semana" : "mes"}`,
      cuerpo: `${evolucionHtml(datos.serie_general, periodo, { media: datos.media_movil })}
        <p class="rep-nota">La línea es el promedio de ${porSemana() ? "las últimas 4 semanas" : "los últimos 3 meses"}.${abierto}</p>`,
    });
  }

  function losQueMasHtml() {
    return panelHtml({
      titulo: "Lo que más se pide",
      lado: '<a class="boton fantasma chico" href="#/reportes/productos">Ver todos</a>',
      cuerpo: barrasHtml(
        datos.productos.slice(0, LOS_QUE_MAS).map(({ nombre, total_unidades: total, unidad, unidad_en_conflicto: mezcla }) => ({
          nombre,
          valor: total,
          texto: `${numero(total)} <small>${mezcla ? "" : escapar(unidadPara(total, unidad))}</small>`,
        }))
      ),
    });
  }

  function atipicosHtml() {
    if (!datos.atipicos.length) {
      return "";
    }
    return panelHtml({
      id: "rep-atipicos",
      titulo: "Pedidos fuera de lo normal",
      bajada: "Muy por encima de lo habitual para ese producto. Puede ser un error al escribir o un consumo puntual; no cuentan para el stock sugerido.",
      cuerpo: `<ul class="rep-atipicos">${datos.atipicos
        .map(
          (pedido) => `
            <li><a href="#/solicitudes/${pedido.solicitud_id}">
              <span><strong>${escapar(pedido.producto)}</strong>
                <small>#${pedido.solicitud_id} · ${escapar(pedido.equipo)} · ${escapar(pedido.fecha_corta)}</small></span>
              <span><b>${numero(pedido.cantidad)}</b>
                <small>lo normal es ${numero(pedido.valor_tipico)}${pedido.veces_lo_tipico ? ` (${numero(pedido.veces_lo_tipico)} veces más)` : ""}</small></span>
              ${icono("derecha", 18)}
            </a></li>`
        )
        .join("")}</ul>`,
    });
  }

  function todo() {
    if (!datos.productos.length) {
      return `<section class="panel"><div class="vacio">${icono("reportes", 28)}<h2>Sin pedidos en este período</h2>
        <p>Elige uno más largo, u otro equipo.</p></div></section>`;
    }
    return `
      <div class="cifras">${cifras()}</div>
      ${necesidadHtml()}
      <div class="rep-dos">${consumoHtml()}${losQueMasHtml()}</div>
      ${atipicosHtml()}`;
  }

  caja.addEventListener("click", (evento) => {
    const boton = evento.target.closest("button");
    if (!boton) {
      return;
    }
    if (boton.dataset.desplegar) {
      desplegados.add(boton.dataset.desplegar);
      pintar(caja, todo());
    } else if (boton.dataset.accion === "revisar") {
      caja.querySelector("#rep-atipicos")?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (boton.dataset.accion === "copiar") {
      intentarCon(boton, async () => {
        if ((await sacarTexto(listaComoTexto())) === "copiado") {
          mostrarMensaje("Lista copiada");
        }
      });
    }
  });

  return {
    pintar(nuevos) {
      datos = nuevos;
      pintar(caja, todo());
    },
  };
}
