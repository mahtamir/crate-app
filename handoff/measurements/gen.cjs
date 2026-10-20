// Squashes each readable src/<x>.js into the one-line command m_<x>.sh, refusing anything that
// would break inside a single-quoted shell string.
const fs = require("fs");
const path = require("path");
const dir = __dirname;
for (const f of fs.readdirSync(path.join(dir, "src")).filter((f) => f.endsWith(".js")).sort()) {
  const src = fs.readFileSync(path.join(dir, "src", f), "utf8");
  if (src.includes("'")) throw new Error(`${f}: contains a single quote`);
  if (/\/\/|\/\*/.test(src.replace(/"(?:[^"\\]|\\.)*"/g, "").replace(/\/(?:[^/\\\n]|\\.)+\/[gimsuy]*/g, ""))) throw new Error(`${f}: contains a comment`);
  if (/[^\x00-\x7f]/.test(src)) throw new Error(`${f}: contains a non-ASCII character`);
  const one = src.split("\n").map((l) => l.trim()).filter(Boolean).join(" ");
  const cmd = `node -e '${one}'`;
  fs.writeFileSync(path.join(dir, `m_${f.replace(/\.js$/, "")}.sh`), cmd + "\n");
  console.log(`m_${f.replace(/\.js$/, "")}.sh  ${cmd.length} chars`);
}
