import esbuild from "esbuild";
import { readFileSync } from "node:fs";
import { builtinModules as builtins } from "node:module";

// main.js is all most people get, so the licences of the libraries inside it go at its top.
const version = (name) => JSON.parse(readFileSync(`node_modules/${name}/package.json`, "utf8")).version;
const banner = `/*!
Praxis, MIT licence: https://github.com/ptachlasp/praxis
It includes two libraries:

ical.js ${version("ical.js")}, Portions Copyright (C) Philipp Kewisch, under the Mozilla Public License 2.0
(https://mozilla.org/MPL/2.0/), unchanged. Its source: https://github.com/kewisch/ical.js

yaml ${version("yaml")}, under the ISC licence:
${readFileSync("node_modules/yaml/LICENSE", "utf8").trim()}
*/`;

const production = process.argv[2] === "production";

await esbuild.build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: [
    "obsidian",
    "electron",
    "@codemirror/autocomplete",
    "@codemirror/collab",
    "@codemirror/commands",
    "@codemirror/language",
    "@codemirror/lint",
    "@codemirror/search",
    "@codemirror/state",
    "@codemirror/view",
    "@lezer/common",
    "@lezer/highlight",
    "@lezer/lr",
    ...builtins,
  ],
  format: "cjs",
  target: "es2020",
  logLevel: "info",
  sourcemap: production ? false : "inline",
  treeShaking: true,
  minify: production,
  outfile: "main.js",
  banner: { js: banner },
});

// The styles are written in src/styles.css; the plugin ships them without comments and spaces.
await esbuild.build({ entryPoints: ["src/styles.css"], outfile: "styles.css", minify: production, logLevel: "info" });
