import type { Plugin } from "vite";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { parseHttpFile } from "./parser.js";
import { emitDts } from "./emit.js";

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * Vite plugin that turns `.http` imports into typed, executable modules
 *
 * Usage:
 *   // vite.config.ts
 *   import { defineConfig } from "vite";
 *   import httpmod from "httpmod/vite";
 *   export default defineConfig({ plugins: [httpmod()] });
 *
 *   // main.ts
 *   import { getUser } from "./api.http";
 *   const user = await getUser({ id: 1 });
 */
export default function httpmod(): Plugin {
  return {
    name: "httpmod",
    enforce: "pre",

    async resolveId(source, importer) {
      if (!source.endsWith(".http")) return null;
      if (!importer) return null;
      const cleanImporter = importer.split("?")[0]!;
      return resolve(dirname(cleanImporter), source);
    },

    async load(id) {
      const cleanId = id.split("?")[0]!;
      if (!cleanId.endsWith(".http")) return null;

      const content = await readFile(cleanId, "utf8");
      const parsed = parseHttpFile(content, cleanId);

      // best-effort: generate a sibling .d.ts so TypeScript sees the types
      // without requiring the user to run `httpmod generate` separately
      try {
        const dts = await emitDts(cleanId);
        await writeFile(`${cleanId}.d.ts`, dts);
      } catch {
        //the runtime module still works...
      }

      const lines: string[] = [
        `import { createRequest } from "httpmod/runtime";`,
        `const __file = ${JSON.stringify(cleanId)};`,
      ];

      for (const req of parsed.requests) {
        if (!IDENTIFIER_RE.test(req.name)) {
          throw new Error(
            `httpmod: request name "${req.name}" in ${cleanId} is not a valid ` +
              `JavaScript identifier. Rename it via \`# @name\` to a valid ` +
              `identifier (e.g. \`getUser\`).`
          );
        }
        lines.push(
          `export const ${req.name} = createRequest({ file: __file, name: ${JSON.stringify(req.name)} });`
        );
      }

      return lines.join("\n") + "\n";
    },
  };
}
