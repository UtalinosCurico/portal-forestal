// Novedades: lo que cambio en el portal. Las publica administracion.

import { confirmar } from "../compartido/dialogo.js";
import { etiquetaTiempo } from "../compartido/fechas.js";
import { icono } from "../compartido/iconos.js";
import { escapar } from "../compartido/texto.js";
import { cerrarVentana, crearVentana } from "../compartido/ventanas.js";
import { apiRequest } from "../nucleo/api.js";
import { esAdmin } from "../nucleo/estado.js";
import { intentar, intentarCon, mostrarMensaje } from "../nucleo/mensajes.js";

const TIPOS = { feature: "Función nueva", mejora: "Mejora", fix: "Corrección" };

/** Las lineas que parten con guion se muestran como lista. */
function textoHtml(texto) {
  const lineas = String(texto ?? "").split("\n").filter((linea) => linea.trim());
  const esPunto = (linea) => /^\s*[-•]\s+/.test(linea);
  if (!lineas.some(esPunto)) {
    return `<p>${escapar(texto)}</p>`;
  }
  const parrafos = lineas.filter((linea) => !esPunto(linea));
  const puntos = lineas.filter(esPunto).map((linea) => linea.replace(/^\s*[-•]\s+/, ""));
  return `
    ${parrafos.map((linea) => `<p>${escapar(linea)}</p>`).join("")}
    <ul>${puntos.map((punto) => `<li>${icono("visto", 18)}<span>${escapar(punto)}</span></li>`).join("")}</ul>`;
}

function novedadHtml(novedad) {
  // Las que vienen con el portal tienen un nombre como identificador: solo se
  // pueden borrar las publicadas a mano.
  const seBorra = esAdmin() && /^\d+$/.test(String(novedad.id));
  return `
    <article>
      <h3>${escapar(novedad.titulo)}</h3>
      ${textoHtml(novedad.descripcion)}
      <footer>
        <span>${TIPOS[novedad.tipo] || TIPOS.mejora} · ${etiquetaTiempo(novedad.created_at)}</span>
        ${seBorra ? `<button type="button" class="boton suave peligro chico" data-borrar="${novedad.id}">Eliminar</button>` : ""}
      </footer>
    </article>`;
}

export async function abrirNovedades() {
  const ventana = crearVentana({
    titulo: "Novedades",
    clase: "ventana-lateral",
    cuerpo: '<div class="publicaciones" aria-live="polite"><div class="cargando"><i></i><i></i></div></div>',
    pie: esAdmin() ? '<button type="button" class="boton" data-publicar>Publicar una novedad</button>' : "",
  });
  const lista = ventana.querySelector(".publicaciones");

  const cargar = () =>
    intentar(async () => {
      const { data } = await apiRequest("/api/novedades");
      lista.innerHTML = data?.length
        ? data.map(novedadHtml).join("")
        : `<div class="vacio">${icono("megafono", 28)}<h3>Nada nuevo por ahora</h3></div>`;
    });

  ventana.addEventListener("click", async ({ target }) => {
    const borrar = target.closest("[data-borrar]");
    if (borrar) {
      const seguro = await confirmar({
        titulo: "¿Eliminar esta novedad?",
        mensaje: "Deja de verse para todos.",
        aceptar: "Eliminar",
        peligro: true,
      });
      if (seguro) {
        await intentarCon(borrar, () =>
          apiRequest(`/api/novedades/${borrar.dataset.borrar}`, { method: "DELETE" })
        );
        cargar();
      }
    } else if (target.closest("[data-publicar]")) {
      publicar(cargar);
    }
  });
  await cargar();
}

function publicar(alPublicar) {
  const ventana = crearVentana({
    titulo: "Publicar una novedad",
    bajada: "La verán todos los que usan el portal.",
    clase: "ventana-angosta",
    foco: "input[name=titulo]",
    cuerpo: `
      <form class="formulario" id="form-novedad">
        <label class="campo"><span>Tipo</span>
          <select name="tipo">${Object.entries(TIPOS).map(([valor, texto]) => `<option value="${valor}">${texto}</option>`).join("")}</select>
        </label>
        <label class="campo"><span>Título</span><input name="titulo" maxlength="120" required /></label>
        <label class="campo"><span>Qué cambió</span><textarea name="descripcion" maxlength="1000" rows="4" required></textarea><small>Para una lista, empieza cada línea con un guion.</small></label>
      </form>`,
    pie: `<button type="button" class="boton suave" data-cerrar>Cancelar</button>
          <button type="submit" class="boton" form="form-novedad">Publicar</button>`,
  });
  ventana.querySelector("form").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const datos = Object.fromEntries(new FormData(evento.target));
    const listo = await intentarCon(ventana.querySelector('[type="submit"]'), () =>
      apiRequest("/api/novedades", { method: "POST", body: datos })
    );
    if (listo) {
      cerrarVentana(ventana);
      mostrarMensaje("Novedad publicada");
      alPublicar();
    }
  });
}
