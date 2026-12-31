import "dotenv/config";
if (process.argv.includes("--help")) {
  console.log(
    "Heirloom TV · Ejecuta pnpm tv con el mismo WORKSPACE_ROOT que Studio. Consulta docs/architecture/television.md.",
  );
  process.exit(0);
}

// The managed instance must not outlive Studio, even on a crash or if
// the launcher quits while the two browser bundles are still compiling.
const managed = process.argv.includes("--studio");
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
  const tv = await start();
  console.log("Heirloom TV · Gestionar pantallas  " + tv.manager);
  console.log("Ver en la TV  " + tv.address);
  close = tv.close;
  process.once("SIGTERM", tv.close);
  process.once("SIGINT", tv.close);
  if (managed) process.send?.("ready");
} catch {
  console.error(
    "No se pudo iniciar Heirloom TV. Comprueba los puertos, el espacio de trabajo y la configuración de red.",
  );
  process.exitCode = 1;
}
