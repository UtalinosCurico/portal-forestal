// Power BI: el informe de la empresa que se esta viendo, a pantalla completa.

import { icono } from "../compartido/iconos.js";
import { escapar } from "../compartido/texto.js";
import { apiRequest } from "../nucleo/api.js";
import { escuchar } from "../nucleo/eventos.js";

const vacioHtml = (dibujo, titulo, detalle, boton = "") => `
  <div class="vacio">${icono(dibujo, 28)}<h2>${titulo}</h2><p>${escapar(detalle)}</p>${boton}</div>`;

export function montar({ raiz, senal }) {
  const caja = raiz.querySelector("#powerbi-caja");

  async function cargar() {
    try {
      const { powerbi, mensaje } = await apiRequest("/api/powerbi", { signal: senal });
      caja.innerHTML = powerbi?.src
        ? `<iframe src="${escapar(powerbi.src)}" title="${escapar(powerbi.title || "Informe de Power BI")}" allowfullscreen></iframe>`
        : vacioHtml("tendencia", "Todavía no hay informe", mensaje || "");
    } catch (error) {
      if (!error.cancelado) {
        caja.innerHTML = vacioHtml(
          "alerta",
          "No se pudo abrir",
          error.message,
          '<button type="button" class="boton" data-reintentar>Volver a intentar</button>'
        );
      }
    }
  }

  caja.addEventListener("click", (evento) => evento.target.closest("[data-reintentar]") && cargar());
  escuchar("refrescar", cargar, senal);
  cargar();
}
