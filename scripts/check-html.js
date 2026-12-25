const fs = require("fs");
const path = require("path");
const vm = require("vm");

const publicDir = path.join(__dirname, "..", "public");
const pages = fs.readdirSync(publicDir)
  .filter(name => name.endsWith(".html"))
  .sort()
  .map(name => path.join(publicDir, name));

let errors = 0;
let checkedScripts = 0;
for (const file of pages) {
  const html = fs.readFileSync(file, "utf8");
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  for (let i = 0; i < scripts.length; i++) {
    const source = scripts[i][1].trim();
    if (!source) continue;
    checkedScripts++;
    try {
      new vm.Script(source, { filename: path.basename(file) + "#script-" + (i + 1) });
    } catch (error) {
      errors++;
      console.error(path.basename(file) + " inline script " + (i + 1) + ": " + error.message);
    }
  }
}
if (errors) process.exit(1);
console.log("HTML checks passed: " + pages.length + " pages, " + checkedScripts + " inline scripts.");
