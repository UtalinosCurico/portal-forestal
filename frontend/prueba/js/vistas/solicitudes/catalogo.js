// Los nombres de productos que ya usa la empresa, y el campo que los completa.
// Lo usan el pedido nuevo y la ventana de un producto.

import {
  buscarProductos,
  loQueFalta,
  productoIgual,
  quisoDecir,
} from "../../compartido/coincidencias.js";
import { mostrar, pintar } from "../../compartido/dom.js";
import { hacerPredictivo } from "../../compartido/predictivo.js";
import { escapar, normalizar } from "../../compartido/texto.js";
import { UNIDADES_COMUNES, unidadPara } from "../../compartido/unidades.js";
import { estado } from "../../nucleo/estado.js";
import * as datos from "./datos.js";

const guardados = new Map();

/**
 * Los productos de un equipo y su empresa. Se preguntan una vez por sesion y
 * quedan en el aparato, para completar tambien sin señal.
 */
export function catalogoDe(equipoId) {
  const clave = `prueba_catalogo:${estado.user?.id}:${estado.empresa || ""}:${equipoId || ""}`;
  const deLaSesion = `${estado.epoca}:${clave}`;
  if (!guardados.has(deLaSesion)) {
    const pedido = datos
      .traerFrecuentes(equipoId)
      .then((productos) => {
        localStorage.setItem(clave, JSON.stringify(productos));
        return productos;
      })
      .catch(() => {
        guardados.delete(deLaSesion);
        try {
          return JSON.parse(localStorage.getItem(clave) || "[]");
        } catch {
          return [];
        }
      });
    guardados.set(deLaSesion, pedido);
  }
  return guardados.get(deLaSesion);
}

/** Despues de pedir algo nuevo, la proxima vez se pregunta de nuevo. */
export const olvidarCatalogo = () => guardados.clear();

/**
 * Une los campos de un producto: el nombre se completa, trae su unidad y su
 * numero de parte, y si parece mal escrito pregunta (en `pista`) en vez de
 * cambiarlo. `productos()` entrega el catalogo que haya en ese momento.
 */
export function completarProducto({ campos, pista, productos, alCompletar = () => {}, senal }) {
  const { nombre, unidad, codigo, cantidad } = campos;

  // Lo que puso el portal se puede cambiar solo; lo que escribio la persona, no.
  const poner = (campo, valor) => {
    if (!campo.value.trim() || campo.dataset.puesto) {
      campo.value = valor || "";
      campo.dataset.puesto = valor ? "1" : "";
    }
  };
  for (const campo of [unidad, codigo]) {
    campo.addEventListener("input", () => delete campo.dataset.puesto, { signal: senal });
  }

  function usar(producto) {
    nombre.value = producto.nombre;
    nombre.removeAttribute("aria-invalid");
    poner(unidad, unidadPara(cantidad.value, producto.unidad_medida));
    poner(codigo, producto.codigo_referencia);
    mostrar(pista, false);
    alCompletar(producto);
  }

  hacerPredictivo(nombre, {
    senal,
    opciones: (texto) =>
      buscarProductos(productos(), texto).map((producto) => ({
        valor: producto.nombre,
        nota: producto.unidad_medida,
        producto,
      })),
    falta: (texto) => loQueFalta(productos(), texto),
    alElegir: ({ valor, producto }) => usar(producto || productoIgual(productos(), valor) || { nombre: valor }),
  });

  hacerPredictivo(unidad, {
    senal,
    alEntrar: true,
    opciones: (texto) => {
      const conocidas = productoIgual(productos(), nombre.value)?.unidades || [];
      const todas = [...conocidas, ...UNIDADES_COMUNES].map((una) => unidadPara(cantidad.value, una));
      const escrito = normalizar(texto);
      const calzan = [...new Set(todas)].filter((una) => normalizar(una).startsWith(escrito));
      // Ya hay una escrita: se ofrecen las otras de ese producto, no toda la lista.
      return (calzan.some((una) => normalizar(una) === escrito)
        ? conocidas.map((una) => unidadPara(cantidad.value, una))
        : calzan
      )
        .slice(0, 5)
        .map((valor) => ({ valor }));
    },
    alElegir: () => {
      delete unidad.dataset.puesto;
      alCompletar();
    },
  });

  nombre.addEventListener("input", () => mostrar(pista, false), { signal: senal });
  nombre.addEventListener(
    "change",
    () => {
      const escrito = nombre.value;
      const conocido = productoIgual(productos(), escrito);
      const parecido = conocido ? null : quisoDecir(productos(), escrito);
      // Un momento despues: si la pagina se moviera al salir del campo, el boton
      // que se esta tocando se correria de debajo del dedo.
      setTimeout(() => {
        if (senal?.aborted || nombre.value !== escrito) {
          return;
        }
        if (conocido) {
          usar(conocido);
        } else if (parecido) {
          pintar(
            pista,
            `¿Es <b>${escapar(parecido.nombre)}</b>? <button type="button" data-usar-parecido>Sí, usar ese</button>`
          );
          mostrar(pista, true);
          pista.querySelector("button").onclick = () => usar(parecido);
        }
      }, 220);
    },
    { signal: senal }
  );
}
