import "dotenv/config";

const usage = `Heirloom TV

  pnpm tv
    Gestiona las películas de la biblioteca abierta en Studio.

  pnpm tv --household "/ruta/Mi casa"
    Recibe copias en la carpeta Películas recibidas de esa casa.
    Guarda los permisos y el progreso en Mi casa.

  pnpm tv --household "/ruta/Mi casa" --shelf "/ruta/USB/Películas"
    Lee las carpetas de películas de un disco externo. Puede ser de solo lectura.

Consulta docs/architecture/television.md.`;

const args = process.argv
  .slice(2)
  .filter((arg, i) => !(i === 0 && arg === "--"));
if (args.length === 1 && args[0] === "--help") {
  console.log(usage);
  process.exit(0);
}

// The managed instance must not outlive Studio, even on a crash or if
// the launcher quits while the two browser bundles are still compiling.
const managed = args.length === 1 && args[0] === "--studio";
let receiving: { home: string; shelf?: string } | undefined;
if (args.length && !managed) {
  const [mode, home, flag, shelf] = args;
  if (
    mode !== "--household" ||
    !home ||
    home.startsWith("--") ||
    !(
      args.length === 2 ||
      (args.length === 4 &&
        flag === "--shelf" &&
        shelf &&
        !shelf.startsWith("--"))
    )
  ) {
    console.error(usage);
    process.exit(1);
  }
  receiving = { home, shelf };
}
let close: (() => void) | undefined;
if (managed) {
  if (!process.connected) process.exit(1);
  process.once("disconnect", () => {
    if (!close) process.exit(0);
    close();
  });
  process.channel?.unref();
}

try {
  const { start } = await import("../src/tv/service");
  const tv = await start(receiving);
  console.log(
    "Heirloom TV · " +
      (receiving ? "Películas recibidas" : "Gestionar pantallas") +
      "  " +
      tv.manager,
  );
  console.log("Ver en la TV  " + tv.address);
  close = tv.close;
  process.once("SIGTERM", tv.close);
  process.once("SIGINT", tv.close);
  if (managed) process.send?.("ready");
} catch {
  console.error(
    "No se pudo iniciar Heirloom TV. Comprueba los puertos, las carpetas y la configuración de red.",
  );
  process.exitCode = 1;
}
