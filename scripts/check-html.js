const fs = require("fs");
const vm = require("vm");
const pages = [
  "public/index.html","public/login.html","public/register.html",
  "public/dashboard.html","public/admin.html","public/stores.html",
  "public/store.html","public/order.html","public/track-order.html"
];
let errors = 0;
for (const file of pages) {
  const html = fs.readFileSync(file, "utf8");
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  for (let i = 0; i < scripts.length; i++) {
    const source = scripts[i][1].trim();
    if (!source) continue;
    try { new vm.Script(source, { filename: file + "#script-" + (i + 1) }); }
    catch (error) { errors++; console.error(file + " inline script " + (i + 1) + ": " + error.message); }
  }
}
if (errors) process.exit(1);
console.log("All inline page scripts passed syntax checks.");
