// Un campo que se completa solo: la palabra aparece en gris mientras se escribe
// y debajo salen las opciones. Nunca cambia lo escrito sin que la persona elija.

import { icono } from "./iconos.js";
import { escapar } from "./texto.js";

let cuantos = 0;

/**
 * `opciones(texto)` devuelve [{ valor, nota }]; `falta(texto)` lo que sigue en
 * gris; `alElegir(opcion)` recibe la elegida, con el campo ya escrito. Con
 * `alEntrar` las opciones salen apenas se toca el campo.
 */
export function hacerPredictivo(campo, { opciones, falta = () => "", alElegir = () => {}, alEntrar = false, senal }) {
  const id = `sugerencias-${(cuantos += 1)}`;
  const caja = document.createElement("div");
  caja.className = "predictivo";
  campo.replaceWith(caja);
  caja.innerHTML = `<div class="predictivo-gris" aria-hidden="true"><span></span><b></b></div>
    <ul class="predictivo-lista hidden" id="${id}" role="listbox" aria-label="Sugerencias"></ul>`;
  caja.prepend(campo);
  const [antes, resto] = caja.querySelectorAll(".predictivo-gris > *");
  const lista = caja.querySelector("ul");
  Object.entries({
    role: "combobox",
    "aria-autocomplete": "both",
    "aria-controls": id,
    "aria-expanded": "false",
    autocomplete: "off",
    autocorrect: "off",
    autocapitalize: "sentences",
  }).forEach(([nombre, valor]) => campo.setAttribute(nombre, valor));

  let vistas = [];
  let marcada = -1;

  function marcar(indice) {
    marcada = indice;
    [...lista.children].forEach((fila, i) => fila.setAttribute("aria-selected", String(i === indice)));
    if (indice >= 0) {
      campo.setAttribute("aria-activedescendant", lista.children[indice].id);
    } else {
      campo.removeAttribute("aria-activedescendant");
    }
  }

  function cerrar() {
    vistas = [];
    lista.classList.add("hidden");
    campo.setAttribute("aria-expanded", "false");
    antes.textContent = "";
    resto.textContent = "";
    marcar(-1);
  }

  function ofrecer() {
    const texto = campo.value;
    vistas = opciones(texto).filter(({ valor }) => valor !== texto);
    lista.innerHTML = vistas
      .map(
        ({ valor, nota }, i) =>
          `<li id="${id}-${i}" role="option" aria-selected="false" data-indice="${i}">${icono("mas", 15)}<span>${escapar(valor)}</span>${nota ? `<small>${escapar(nota)}</small>` : ""}</li>`
      )
      .join("");
    lista.classList.toggle("hidden", !vistas.length);
    campo.setAttribute("aria-expanded", String(vistas.length > 0));
    // Si lo escrito no cabe, el campo se corre y el gris quedaria desalineado.
    const cabe = campo.scrollWidth <= campo.clientWidth;
    const sigue = cabe && campo.selectionStart === texto.length ? falta(texto) : "";
    antes.textContent = sigue ? texto : "";
    resto.textContent = sigue;
    marcar(-1);
  }

  function elegir(opcion) {
    campo.value = opcion.valor;
    cerrar();
    alElegir(opcion);
  }

  const escuchar = (tipo, accion) => campo.addEventListener(tipo, accion, { signal: senal });
  escuchar("input", ofrecer);
  if (alEntrar) {
    escuchar("focus", ofrecer);
  }
  escuchar("blur", cerrar);
  escuchar("keydown", (evento) => {
    const abierta = vistas.length > 0;
    if (abierta && (evento.key === "ArrowDown" || evento.key === "ArrowUp")) {
      evento.preventDefault();
      const paso = evento.key === "ArrowDown" ? 1 : -1;
      marcar(((marcada + 1 + paso + vistas.length + 1) % (vistas.length + 1)) - 1);
    } else if (evento.key === "Enter" && marcada >= 0) {
      evento.preventDefault();
      evento.stopPropagation();
      elegir(vistas[marcada]);
    } else if (evento.key === "Tab" && !evento.shiftKey && resto.textContent) {
      evento.preventDefault();
      const completo = campo.value + resto.textContent;
      elegir(vistas.find(({ valor }) => valor.endsWith(resto.textContent)) || { valor: completo });
    } else if (evento.key === "Escape" && abierta) {
      // Cierra las sugerencias, no la ventana que las contiene.
      evento.preventDefault();
      evento.stopPropagation();
      cerrar();
    }
  });
  // mousedown y no click: hay que ganarle al blur, que cierra la lista.
  lista.addEventListener("mousedown", (evento) => evento.preventDefault(), { signal: senal });
  lista.addEventListener(
    "click",
    (evento) => {
      const fila = evento.target.closest("[data-indice]");
      if (fila) {
        elegir(vistas[Number(fila.dataset.indice)]);
      }
    },
    { signal: senal }
  );
}
