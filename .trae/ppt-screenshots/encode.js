const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname);
const files = ['01-synthesis.png','02-design.png','03-clone.png','04-library.png','05-history.png','06-workspace.png'];
const out = {};
for (const f of files) {
  const p = path.join(dir, f);
  const buf = fs.readFileSync(p);
  const name = f.replace('.png','');
  out[name] = 'data:image/png;base64,' + buf.toString('base64');
}
fs.writeFileSync(path.join(dir, 'screenshots.json'), JSON.stringify(out));
console.log('Done. Total size:', JSON.stringify(out).length, 'bytes');
