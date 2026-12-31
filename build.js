// Joins src/*.js into dist/Code.gs, the one file to paste into the Sheet's script editor.
const fs = require('node:fs');
const path = require('node:path');
const src = path.join(__dirname, 'src');
const files = fs.readdirSync(src).filter((f) => f.endsWith('.js')).sort();
const code = files.map((f) => `// ===== ${f} =====\n${fs.readFileSync(path.join(src, f), 'utf8')}`).join('\n');
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'Code.gs'), code);
console.log(`dist/Code.gs: ${files.length} files, ${code.split('\n').length} lines`);
