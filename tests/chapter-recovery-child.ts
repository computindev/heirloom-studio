import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename, join, sep } from "node:path";
import { duplicateStory } from "../src/server/chapters/backup";
import * as db from "../src/server/jobs/db";

const [action, backup, digest, point] = process.argv.slice(2);
let chapter = 0;
if (action === "commit-kill" || action === "snapshot-and-stop") {
  const unlink = fs.unlinkSync;
  fs.unlinkSync = (path) => {
    if (basename(String(path)) === ".heirloom-recovery-pending")
      process.kill(process.pid, "SIGKILL");
    unlink(path);
  };
  syncBuiltinESMExports();
}
if (action === "kill") {
  // Stall a real WAV read after one block. Only kill once that block is on
  // disk, independent of how fast this computer copies the fixture.
  const first = point === "first media";
  const root = first ? db.root : db.imports;
  const createReadStream = fs.createReadStream;
  fs.createReadStream = (source, options) => {
    if (
      chapter !== (first ? 1 : 2) ||
      typeof source !== "string" ||
      !source.endsWith(".wav") ||
      !source.startsWith((first ? backup : db.root) + sep)
    )
      return createReadStream(source, options);
    const name = basename(source);
    const destination = fs
      .readdirSync(root)
      .map((item) =>
        item.startsWith(".heirloom-")
          ? join(root, item, first ? "artifacts" : "", name)
          : join(root, item),
      )
      .find(
        (path) =>
          path.endsWith(name) &&
          fs.statSync(path, { throwIfNoEntry: false })?.size === 0,
      );
    if (!destination) return createReadStream(source, options);
    const size = fs.statSync(source).size;
    const block = 4096;
    if (size <= block)
      throw Error("The interruption fixture needs a longer WAV");
    let started = false;
    setInterval(() => {
      if (fs.statSync(destination).size !== block) return;
      fs.writeSync(1, JSON.stringify({ destination, block, size }));
      process.kill(process.pid, "SIGKILL");
    }, 1);
    return createReadStream(source, {
      highWaterMark: block,
      fs: {
        open: fs.open,
        close: fs.close,
        read(fd, buffer, offset, length, position, callback) {
          if (started) return;
          started = true;
          fs.read(fd, buffer, offset, length, position, callback);
        },
      },
    });
  };
  syncBuiltinESMExports();
}
const result = await duplicateStory(backup, digest, (_, position) => {
  chapter = position;
  if (
    (action === "snapshot" || action === "snapshot-and-stop") &&
    position === 2
  ) {
    db.flushNewWorkspace();
    fs.copyFileSync(join(db.root, "jobs.sqlite"), point);
  }
});
if (action === "kill") throw Error("Missed interrupted stage");
if (action === "snapshot")
  console.log(
    JSON.stringify({
      id: result.projectId,
      track: db.sourceTrack(db.get(result.projectId).musicId),
    }),
  );
db.flushNewWorkspace();
