// Un aviso para todos, sobre cualquier pantalla del portal, que se quita solo.
// Vive en index.html (#aviso-temporal) con su fecha de término en data-hasta.

const CLAVE = "fmn_aviso_cerrado";

export function mostrarAvisoTemporal() {
  const aviso = document.getElementById("aviso-temporal");
  const falta = Date.parse(aviso?.dataset.hasta) - Date.now();
  if (!(falta > 0)) {
    return;
  }
  try {
    if (localStorage.getItem(CLAVE) === aviso.dataset.id) {
      return;
    }
  } catch {
    // Sin almacenamiento no se recuerda que lo cerro: se muestra igual.
  }

  const ocultar = () => aviso.classList.add("hidden");
  aviso.classList.remove("hidden");
  aviso.querySelector("button").addEventListener("click", () => {
    ocultar();
    try {
      localStorage.setItem(CLAVE, aviso.dataset.id);
    } catch {
      // Volvera a salir al abrir el portal, hasta que venza.
    }
  });
  // Tambien a quien deja el portal abierto.
  setTimeout(ocultar, falta);
}
