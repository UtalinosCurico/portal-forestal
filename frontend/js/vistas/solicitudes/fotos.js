// Deja una foto lista para enviarla con mala señal: menos de 650 KB.

const LIMITE = 650_000;
const LADO_MAXIMO = 1280;
const SIN_TOCAR = ["image/jpeg", "image/png", "image/webp", "image/gif"];

function leer(archivo) {
  return new Promise((listo, fallo) => {
    const lector = new FileReader();
    lector.onload = () => listo(String(lector.result || ""));
    lector.onerror = () => fallo(new Error("No se pudo leer la foto"));
    lector.readAsDataURL(archivo);
  });
}

function abrir(archivo) {
  return new Promise((listo, fallo) => {
    const direccion = URL.createObjectURL(archivo);
    const imagen = new Image();
    imagen.onload = () => {
      URL.revokeObjectURL(direccion);
      listo(imagen);
    };
    imagen.onerror = () => {
      URL.revokeObjectURL(direccion);
      fallo(new Error("No se pudo abrir esa foto. Prueba con otra."));
    };
    imagen.src = direccion;
  });
}

export async function prepararFoto(archivo) {
  if (!archivo.type.startsWith("image/")) {
    throw new Error("Solo se pueden adjuntar fotos");
  }
  if (SIN_TOCAR.includes(archivo.type) && archivo.size < LIMITE * 0.7) {
    return { nombre: archivo.name, datos: await leer(archivo) };
  }

  const imagen = await abrir(archivo);
  const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.naturalWidth, imagen.naturalHeight));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.max(1, Math.round(imagen.naturalWidth * escala));
  lienzo.height = Math.max(1, Math.round(imagen.naturalHeight * escala));
  const pincel = lienzo.getContext("2d");
  // JPEG no tiene transparencia: sin esto un logo queda sobre negro.
  pincel.fillStyle = "#fff";
  pincel.fillRect(0, 0, lienzo.width, lienzo.height);
  pincel.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);

  for (let calidad = 0.82; calidad > 0.3; calidad -= 0.08) {
    const resultado = lienzo.toDataURL("image/jpeg", calidad);
    if (resultado.length <= LIMITE) {
      return { nombre: `${archivo.name.replace(/\.[^.]+$/, "") || "foto"}.jpg`, datos: resultado };
    }
  }
  throw new Error("La foto pesa demasiado. Prueba con otra.");
}
