// Qué comprar: lo que probablemente se va a necesitar, segun lo ya pedido.

import { sacarTexto } from "../../compartido/dispositivo.js";
import { pintar } from "../../compartido/dom.js";
import { icono } from "../../compartido/iconos.js";
import { contar, escapar, numero } from "../../compartido/texto.js";
import { cantidadConUnidad, unidadPara } from "../../compartido/unidades.js";
import { intentarCon, mostrarMensaje } from "../../nucleo/mensajes.js";
import { CONFIANZA, agrupacionHtml, enlaceProducto, faltanDatosHtml, nivelDe, panelHtml } from "./comun.js";

const A_LA_VISTA = 12;

const porPedir = (productos) =>
  productos
    .filter(({ proyeccion }) => Number(proyeccion?.valor) > 0)
    .sort((a, b) => b.proyeccion.valor - a.proyeccion.valor);

export function crearComprar({ caja, porSemana }) {
  let datos = null;
  const desplegados = new Set();
  const proximo = () => (porSemana() ? "la próxima semana" : "el próximo mes");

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

  function todo() {
    const productos = porPedir(datos.productos);
    return panelHtml({
      titulo: `Para ${proximo()}`,
      bajada: "Lo que probablemente se va a necesitar, según lo pedido en este período. Compara con lo que hay en bodega antes de comprar.",
      lado: agrupacionHtml(porSemana(), { semana: "Próxima semana", mes: "Próximo mes" }),
      cuerpo: productos.length
        ? `${Object.keys(CONFIANZA)
            .map((nivel) => grupoHtml(nivel, productos))
            .join("")}
           <div class="fila-botones"><button type="button" class="boton" data-accion="copiar">${icono("enviar", 18)}Copiar lista</button></div>`
        : faltanDatosHtml(`Falta historial para estimar lo de ${proximo()}. Prueba con un período más largo.`),
    });
  }

  caja.addEventListener("click", (evento) => {
    const boton = evento.target.closest("button");
    if (boton?.dataset.desplegar) {
      desplegados.add(boton.dataset.desplegar);
      pintar(caja, todo());
    } else if (boton?.dataset.accion === "copiar") {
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
