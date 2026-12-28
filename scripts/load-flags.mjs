// Shared loader for the flag emblems in src/components/flags.tsx, used by asset generators.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const FLAGS_PATH = fileURLToPath(new URL("../src/components/flags.tsx", import.meta.url));

export function loadFlags() {
  const { outputText } = ts.transpileModule(readFileSync(FLAGS_PATH, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const flags = {};
  new Function("require", "exports", outputText)(createRequire(import.meta.url), flags);
  return flags.FLAGS;
}

/** Scales a flag's viewBox to the target height and substitutes the optional second fill color. */
export function flagSvg({ box, art }, { height, second }) {
  const [, , boxWidth, boxHeight] = box.split(" ").map(Number);
  const width = (height * boxWidth) / boxHeight;
  const shapes = renderToStaticMarkup(art).replaceAll('class="second"', `fill="${second}"`);
  return { box, width, height, shapes };
}
