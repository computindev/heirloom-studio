import "dotenv/config";
if (process.argv.includes("--help")) {
  console.log(
    "Heirloom TV · Ejecuta pnpm tv con el mismo WORKSPACE_ROOT que Studio. Consulta docs/architecture/television.md.",
  );
  process.exit(0);
}

try {
  const { start } = await import("../src/tv/service");
  const tv = await start();
  console.log("Heirloom TV · Gestionar pantallas  " + tv.manager);
  console.log("Ver en la TV  " + tv.address);
  process.once("SIGTERM", tv.close);
  process.once("SIGINT", tv.close);
} catch {
  console.error(
    "No se pudo iniciar Heirloom TV. Comprueba los puertos, el espacio de trabajo y la configuración de red.",
  );
  process.exitCode = 1;
}
