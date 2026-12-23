#!/usr/bin/env node
// Bundles apps/api/src/cli/server-connector.ts into one file that runs on plain Node with nothing
// installed beside it: infra/compose/server-access.sh copies it out of the app image.
import path from "node:path";
import { build } from "esbuild";

const api = path.resolve(import.meta.dirname, "../apps/api");
await build({
  entryPoints: [path.join(api, "src/cli/server-connector.ts")],
  outfile: path.join(api, "dist/server-connector.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  conditions: ["node"],
  logLevel: "warning",
  plugins: [
    {
      // Only Windows computers call native libraries, and the connector runs on Linux: the real
      // package would look for a binary beside this one file and stop it starting.
      name: "no-native-library",
      setup(builder) {
        builder.onResolve({ filter: /^koffi$/ }, () => ({ path: "koffi", namespace: "absent" }));
        builder.onLoad({ filter: /.*/, namespace: "absent" }, () => ({
          contents: "export default {};",
        }));
      },
    },
  ],
  // Bundled CommonJS packages call require for Node's own modules.
  banner: {
    js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
  },
});
