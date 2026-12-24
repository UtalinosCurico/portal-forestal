// La pantalla de ingreso. No nombra a ninguna empresa: quien la abre todavia no
// ha dicho de cual es, y no tienen por que saber una de la otra.

import { mostrar, porId } from "../compartido/dom.js";
import { icono } from "../compartido/iconos.js";
import { estado } from "./estado.js";
import { ingresar } from "./sesion.js";

export function mostrarAcceso(aviso = "") {
  document.documentElement.dataset.sesion = "fuera";
  const caja = porId("acceso-aviso");
  caja.textContent = aviso;
  mostrar(caja, Boolean(aviso));
  mostrar(porId("acceso-error"), false);
  porId("acceso-clave").value = "";
  porId("acceso-recordar").checked = estado.recordar;
}

function verClave(visible) {
  const boton = porId("acceso-ver-clave");
  porId("acceso-clave").type = visible ? "text" : "password";
  boton.innerHTML = icono(visible ? "ojoCerrado" : "ojo", 20);
  boton.setAttribute("aria-label", visible ? "Ocultar la contraseña" : "Mostrar la contraseña");
  boton.setAttribute("aria-pressed", String(visible));
}

export function prepararAcceso(alEntrar) {
  const formulario = porId("acceso-form");
  const boton = formulario.querySelector('[type="submit"]');
  const error = porId("acceso-error");
  const clave = porId("acceso-clave");

  verClave(false);
  porId("acceso-ver-clave").addEventListener("click", () => {
    verClave(clave.type === "password");
    clave.focus();
  });

  formulario.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (boton.disabled) {
      return;
    }
    mostrar(error, false);
    boton.disabled = true;
    boton.textContent = "Ingresando…";
    try {
      await ingresar({
        email: porId("acceso-correo").value.trim().toLowerCase(),
        password: clave.value,
        recordar: porId("acceso-recordar").checked,
      });
      verClave(false);
      clave.value = "";
      await alEntrar();
    } catch (fallo) {
      error.textContent = fallo.message;
      mostrar(error, true);
      clave.focus();
    } finally {
      boton.disabled = false;
      boton.textContent = "Ingresar";
    }
  });
}
