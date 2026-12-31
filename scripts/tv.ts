import "dotenv/config";
import { start } from "../src/tv/service";

try {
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
