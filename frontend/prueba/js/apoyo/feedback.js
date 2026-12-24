// Ideas y errores: lo que la gente le cuenta a administracion sobre el portal.

import { confirmar } from "../compartido/dialogo.js";
import { etiquetaTiempo } from "../compartido/fechas.js";
import { icono } from "../compartido/iconos.js";
import { escapar } from "../compartido/texto.js";
import { cerrarVentana, crearVentana } from "../compartido/ventanas.js";
import { apiRequest } from "../nucleo/api.js";
import { esAdmin } from "../nucleo/estado.js";
import { intentar, intentarCon, mostrarMensaje } from "../nucleo/mensajes.js";
import { revisarApoyo } from "../nucleo/marco.js";

const FORMULARIO = `
  <form class="formulario" id="form-feedback">
    <div class="segmentado" role="group" aria-label="Qué quieres contar">
      <button type="button" data-tipo="idea" aria-pressed="true">Una idea</button>
      <button type="button" data-tipo="error" aria-pressed="false">Un error</button>
    </div>
    <label class="campo"><span>En pocas palabras</span><input name="titulo" maxlength="120" required /></label>
    <label class="campo"><span>Cuéntanos más</span><textarea name="descripcion" maxlength="1000" rows="5" required></textarea></label>
  </form>`;

export function abrirFeedback() {
  if (esAdmin()) {
    abrirRecibidos();
  } else {
    escribir();
  }
}

function escribir() {
  const ventana = crearVentana({
    titulo: "Ideas y errores",
    bajada: "Lo lee administración.",
    clase: "ventana-angosta",
    foco: "input[name=titulo]",
    cuerpo: FORMULARIO,
    pie: `<button type="button" class="boton suave" data-cerrar>Cancelar</button>
          <button type="submit" class="boton" form="form-feedback">Enviar</button>`,
  });
  const tipos = [...ventana.querySelectorAll("[data-tipo]")];
  tipos.forEach((boton) =>
    boton.addEventListener("click", () =>
      tipos.forEach((otro) => otro.setAttribute("aria-pressed", String(otro === boton)))
    )
  );
  ventana.querySelector("form").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const datos = Object.fromEntries(new FormData(evento.target));
    datos.tipo = ventana.querySelector('[data-tipo][aria-pressed="true"]').dataset.tipo;
    const listo = await intentarCon(ventana.querySelector('[type="submit"]'), () =>
      apiRequest("/api/feedback", { method: "POST", body: datos })
    );
    if (listo) {
      cerrarVentana(ventana);
      mostrarMensaje("Gracias, ya le llegó a administración");
    }
  });
}

const recibidoHtml = (mensaje) => `
  <article class="${mensaje.leido ? "" : "es-nueva"}">
    <h3>${escapar(mensaje.titulo)}</h3>
    <p>${escapar(mensaje.descripcion)}</p>
    <footer>
      <span>${mensaje.tipo === "error" ? "Error" : "Idea"} · ${escapar(mensaje.autor_nombre || "Usuario")} · ${etiquetaTiempo(mensaje.created_at)}</span>
      ${mensaje.leido ? "" : `<button type="button" class="boton suave chico" data-leido="${mensaje.id}">Leído</button>`}
      <button type="button" class="boton suave peligro chico" data-borrar="${mensaje.id}">Eliminar</button>
    </footer>
  </article>`;

async function abrirRecibidos() {
  const ventana = crearVentana({
    titulo: "Ideas y errores",
    clase: "ventana-lateral",
    cuerpo: '<div class="publicaciones" aria-live="polite"><div class="cargando"><i></i><i></i></div></div>',
    pie: '<button type="button" class="boton suave" data-escribir>Escribir uno</button>',
  });
  const lista = ventana.querySelector(".publicaciones");

  const cargar = () =>
    intentar(async () => {
      const { data } = await apiRequest("/api/feedback");
      lista.innerHTML = data?.length
        ? data.map(recibidoHtml).join("")
        : `<div class="vacio">${icono("idea", 28)}<h3>Nadie ha escrito todavía</h3></div>`;
      revisarApoyo();
    });

  ventana.addEventListener("click", async ({ target }) => {
    const leido = target.closest("[data-leido]");
    const borrar = target.closest("[data-borrar]");
    if (leido) {
      await intentarCon(leido, () =>
        apiRequest(`/api/feedback/${leido.dataset.leido}/leido`, { method: "PATCH" })
      );
      cargar();
    } else if (borrar) {
      const seguro = await confirmar({
        titulo: "¿Eliminar este mensaje?",
        mensaje: "No se puede recuperar.",
        aceptar: "Eliminar",
        peligro: true,
      });
      if (seguro) {
        await intentarCon(borrar, () =>
          apiRequest(`/api/feedback/${borrar.dataset.borrar}`, { method: "DELETE" })
        );
        cargar();
      }
    } else if (target.closest("[data-escribir]")) {
      escribir();
    }
  });
  await cargar();
}
