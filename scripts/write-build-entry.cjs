// Nest emits src/main.js when the generated Prisma client is outside src.
const fs = require('node:fs');
const path = require('node:path');
const dist = path.resolve(__dirname, '..', 'dist');
if (!fs.existsSync(path.join(dist, 'src', 'main.js'))) {
  throw new Error('Expected compiled entry point dist/src/main.js was not found.');
}
fs.writeFileSync(path.join(dist, 'main.js'), "require('./src/main.js');\n");
