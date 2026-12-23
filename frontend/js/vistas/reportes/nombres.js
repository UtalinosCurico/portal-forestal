// Nombres: cada persona escribe el producto a mano. Aca se juntan los que son el
// mismo, para que se cuenten una sola vez.

import { confirmar } from "../../compartido/dialogo.js";
import { mostrar, pintar } from "../../compartido/dom.js";
import { escapar } from "../../compartido/texto.js";
import { apiRequest } from "../../nucleo/api.js";
import { intentar, intentarCon, mostrarMensaje } from "../../nucleo/mensajes.js";
import { panelHtml, vacioHtml } from "./comun.js";
import { abrirUnificar } from "./nombrar.js";

const MOTIVO = {
  abreviatura: "Uno parece la forma corta del otro",
  "escritura similar": "Se escriben casi igual",
};

export function crearNombres({ caja, senal, recargar }) {
  let datos = null;
  caja.innerHTML = '<div data-parecidos></div><div data-unificados class="hidden"></div>';
  const cajaUnificados = caja.querySelector("[data-unificados]");

  function pintarParecidos() {
    const parejas = datos.posibles_duplicados;
    pintar(
      caja.querySelector("[data-parecidos]"),
      panelHtml({
        titulo: "¿Son el mismo producto?",
        bajada: "Se escriben parecido y hoy se cuentan por separado. Si los unificas, se suman; se puede deshacer.",
        lado: '<button type="button" class="boton suave" data-elegir>Unificar otros dos</button>',
        cuerpo: parejas.length
          ? `<ul class="rep-parejas">${parejas
              .map(
                ({ nombres: [uno, otro], motivo }, i) => `
                  <li><span><strong>${escapar(uno)}</strong> y <strong>${escapar(otro)}</strong>
                      <small>${escapar(MOTIVO[motivo] || motivo)}</small></span>
                    <button type="button" class="boton suave chico" data-pareja="${i}">Son el mismo</button></li>`
              )
              .join("")}</ul>`
          : vacioHtml("visto", "Nada por revisar", "No hay nombres parecidos sin unificar."),
      })
    );
  }

  async function traerUnificados() {
    const { data } = await apiRequest("/api/reportes/alias", { signal: senal });
    mostrar(cajaUnificados, Boolean(data?.length));
    pintar(
      cajaUnificados,
      panelHtml({
        titulo: "Ya unificados",
        cuerpo: `<ul class="rep-parejas">${(data || [])
          .map(
            (alias) => `
              <li><span><strong>${escapar(alias.nombre_canonico || alias.clave_canonica)}</strong>
                  <small>También cuenta “${escapar(alias.clave_variante)}”${
                    alias.creado_por_nombre ? ` · ${escapar(alias.creado_por_nombre)}` : ""
                  }</small></span>
                <button type="button" class="boton fantasma chico" data-deshacer="${alias.id}">Deshacer</button></li>`
          )
          .join("")}</ul>`,
      })
    );
  }

  const alGuardar = () => Promise.all([recargar(), traerUnificados()]);

  caja.addEventListener("click", async (evento) => {
    const boton = evento.target.closest("button");
    if (!boton || !datos) {
      return;
    }
    if ("elegir" in boton.dataset) {
      abrirUnificar({ productos: datos.productos, alGuardar });
    } else if (boton.dataset.pareja) {
      const { claves } = datos.posibles_duplicados[Number(boton.dataset.pareja)];
      abrirUnificar({ productos: datos.productos, claves, alGuardar });
    } else if (boton.dataset.deshacer) {
      const seguro = await confirmar({
        titulo: "¿Deshacer esta unificación?",
        mensaje: "Los dos productos volverán a contarse por separado.",
        aceptar: "Deshacer",
      });
      if (seguro) {
        intentarCon(boton, async () => {
          await apiRequest(`/api/reportes/alias/${boton.dataset.deshacer}`, { method: "DELETE" });
          mostrarMensaje("Se cuentan por separado otra vez");
          await alGuardar();
        });
      }
    }
  });

  return {
    pintar(nuevos) {
      const esPrimera = !datos;
      datos = nuevos;
      pintarParecidos();
      if (esPrimera) {
        intentar(traerUnificados);
      }
    },
  };
}
