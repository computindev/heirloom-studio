import { MissingRelayState, openRelay } from "../src/tv/relay";
import { start } from "../src/tv/service";

const usage = `Ensayo local de Heirloom TV · Una edición, permisos temporales

  node --import tsx scripts/relay.ts --home "/ruta/Ensayo" --edition "/ruta/Película"
    Prepara una carpeta privada vacía o recupera la misma edición si falta media.
  node --import tsx scripts/relay.ts --home "/ruta/Ensayo"
    Reinicia con los permisos actuales.

Consulta docs/validation/relay.md. Solo en este equipo.`;

const args = process.argv.slice(2);
const [mode, home, flag, edition] = args;
if (args.length === 1 && mode === "--help") {
  console.log(usage);
} else if (
  mode !== "--home" ||
  !home ||
  home.startsWith("--") ||
  !(
    args.length === 2 ||
    (args.length === 4 &&
      flag === "--edition" &&
      edition &&
      !edition.startsWith("--"))
  )
) {
  console.error(usage);
  process.exitCode = 1;
} else if (process.env.TV_LAN_IPV4) {
  console.error(
    "El ensayo solo funciona en este equipo. Deja TV_LAN_IPV4 vacío.",
  );
  process.exitCode = 1;
} else {
  try {
    const relay = await openRelay(home, edition);
    const tv = await start({ relay });
    console.log("Pase temporal  " + tv.manager);
    console.log("Ver en la TV  " + tv.address);
    process.once("SIGTERM", tv.close);
    process.once("SIGINT", tv.close);
  } catch (error) {
    console.error(
      error instanceof MissingRelayState
        ? "No se pueden confirmar los permisos actuales. Conserva esta carpeta. Si se perdieron los permisos o la huella, usa otra carpeta vacía con --home y --edition y vuelve a vincular las TV. Nunca restaures permisos antiguos."
        : "No se pudo iniciar el ensayo. Comprueba los puertos y la edición. Si media ya existe, reinicia sin --edition. Consulta docs/validation/relay.md.",
    );
    process.exitCode = 1;
  }
}
