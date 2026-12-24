// Buscar en todo el portal: por numero, producto, persona o equipo.

import { esperarPausa, pintar } from "../compartido/dom.js";
import { pildoraSolicitud } from "../compartido/estados.js";
import { icono } from "../compartido/iconos.js";
import { escapar } from "../compartido/texto.js";
import { crearVentana, hayVentanas } from "../compartido/ventanas.js";
import { apiRequest } from "./api.js";
import { estado } from "./estado.js";
import { puedeVer } from "./navegacion.js";

function solicitudHtml(fila) {
  return `
    <a class="resultado" href="#/solicitudes/${fila.id}">
      <span><strong>${escapar(fila.producto)}</strong>
      <small>#${fila.id} · ${escapar([fila.equipo, fila.solicitante].filter(Boolean).join(" · "))}</small></span>
      ${pildoraSolicitud(fila.estado)}
    </a>`;
}

function usuarioHtml(fila) {
  return `
    <a class="resultado" href="#/usuarios?buscar=${encodeURIComponent(fila.titulo || "")}">
      <span><strong>${escapar(fila.titulo)}</strong><small>${escapar(fila.descripcion.replace(" | ", " · "))}</small></span>
    </a>`;
}

export function abrirBuscador(texto = "") {
  const ventana = crearVentana({
    titulo: "Buscar",
    clase: "ventana-buscador",
    foco: "input",
    cuerpo: `
      <label class="buscador">
        ${icono("buscar", 20)}
        <span class="sr-only">Buscar</span>
        <input type="search" placeholder="Número, producto, persona o equipo" autocomplete="off" enterkeyhint="search" />
      </label>
      <div class="resultados" aria-live="polite"></div>`,
  });
  const campo = ventana.querySelector("input");
  const caja = ventana.querySelector(".resultados");
  let control = null;

  const buscar = async () => {
    const texto = campo.value.trim();
    control?.abort();
    if (texto.replace("#", "").length < 2 && !/^#?\d+$/.test(texto)) {
      pintar(caja, "");
      return;
    }
    control = new AbortController();
    try {
      const { data } = await apiRequest(
        `/api/search?q=${encodeURIComponent(texto)}&limit=8`,
        { signal: control.signal }
      );
      const solicitudes = data?.solicitudes || [];
      const usuarios = puedeVer("usuarios") ? data?.usuarios || [] : [];
      pintar(
        caja,
        solicitudes.length || usuarios.length
          ? `${solicitudes.length ? `<h3>Solicitudes</h3>${solicitudes.map(solicitudHtml).join("")}` : ""}
             ${usuarios.length ? `<h3>Personas</h3>${usuarios.map(usuarioHtml).join("")}` : ""}`
          : `<p class="resultados-vacio">Nada con “${escapar(texto)}”. Prueba con otra palabra.</p>`
      );
    } catch (error) {
      if (!error.cancelado) {
        pintar(caja, `<p class="resultados-vacio">${escapar(error.message)}</p>`);
      }
    }
  };

  const conPausa = esperarPausa(buscar, 220);
  campo.addEventListener("input", conPausa);
  campo.addEventListener("keydown", (evento) => {
    if (evento.key === "Enter") {
      evento.preventDefault();
      caja.querySelector(".resultado")?.click();
    } else if (evento.key === "ArrowDown") {
      evento.preventDefault();
      caja.querySelector(".resultado")?.focus();
    }
  });
  caja.addEventListener("keydown", (evento) => {
    const mover = { ArrowDown: 1, ArrowUp: -1 }[evento.key];
    if (mover) {
      evento.preventDefault();
      const filas = [...caja.querySelectorAll(".resultado")];
      const destino = filas[filas.indexOf(document.activeElement) + mover];
      (destino || campo).focus();
    }
  });
  if (texto) {
    campo.value = texto;
    buscar();
  }
  // Aca si conviene el teclado de inmediato: se abrio para escribir.
  campo.focus();
}

export function atajoBuscador() {
  document.addEventListener("keydown", (evento) => {
    const escribiendo = evento.target.closest?.("input, textarea, select, [contenteditable]");
    const atajo =
      ((evento.ctrlKey || evento.metaKey) && evento.key.toLowerCase() === "k") ||
      (evento.key === "/" && !escribiendo);
    if (atajo && estado.user && !hayVentanas()) {
      evento.preventDefault();
      abrirBuscador();
    }
  });
}
