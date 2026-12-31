export function port(value: string | undefined, fallback: number) {
  const n = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(n) || n < 1024 || n > 65535) throw Error();
  return n;
}

export function ownerAddress(value = process.env.TV_OWNER_PORT) {
  return "http://127.0.0.1:" + port(value, 3220);
}

// Studio checks only the configured loopback listener. No project metadata
// leaves Studio as part of the availability check.
export async function activeManager(value = process.env.TV_OWNER_PORT) {
  try {
    const address = ownerAddress(value);
    const response = await fetch(address, {
      method: "HEAD",
      redirect: "error",
      signal: AbortSignal.timeout(1500),
    });
    if (response.ok && response.headers.get("X-Heirloom-TV") === "owner")
      return address;
  } catch {
    // The optional TV process may be stopped.
  }
  return null;
}
