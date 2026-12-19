import { cp, mkdir, rm } from "node:fs/promises";
import { fileURLToPath, URL } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = new URL("../dist/", import.meta.url);

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(new URL("../public/", import.meta.url), out, { recursive: true });

await build({
  absWorkingDir: root,
  entryPoints: {
    app: "src/ui/app.ts",
    worker: "src/ui/worker.ts",
    controller: "src/whatsapp/controller.ts",
  },
  bundle: true,
  format: "esm",
  target: "chrome120",
  outdir: fileURLToPath(out),
  legalComments: "linked",
});
