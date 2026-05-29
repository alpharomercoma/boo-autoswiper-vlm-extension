// Zero-dependency assembler. Inlines local imports so each entrypoint becomes a
// single classic script that works identically on Chrome and Firefox.
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'src');
const OUT = path.join(__dirname, 'dist');

// Resolve and inline `import './file.js'` / `import { x } from './file.js'`,
// stripping `export` keywords. Order-preserving, deduped by file.
function bundle(entryFile) {
  const seen = new Set();
  const chunks = [];

  function walk(file) {
    const abs = path.join(SRC, file);
    if (seen.has(abs)) return;
    seen.add(abs);
    let code = fs.readFileSync(abs, 'utf8');

    // Find local imports (relative paths only).
    const importRe = /^\s*import\s+(?:[^'"]*\s+from\s+)?['"](\.\/[^'"]+)['"];?\s*$/gm;
    const deps = [];
    let m;
    while ((m = importRe.exec(code)) !== null) deps.push(m[1].replace(/^\.\//, ''));

    // Recurse into deps first (so definitions precede use). The vendored
    // polyfill is prepended separately, so never inline it as a chunk.
    for (const dep of deps) {
      if (dep !== 'browser-polyfill.js') walk(dep);
    }

    // Strip local imports and export keywords; the inlined code shares one scope.
    code = code
      .replace(importRe, '')
      .replace(/^\s*export\s+(const|let|var|function|class)\s/gm, '$1 ')
      .replace(/^\s*export\s*\{[^}]*\};?\s*$/gm, '');

    chunks.push(`// ---- ${file} ----\n${code}`);
  }

  walk(entryFile);
  return chunks.join('\n\n');
}

function buildTarget(name, manifestFile) {
  const outDir = path.join(OUT, name);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, 'icons'), { recursive: true });

  const polyfill = fs.readFileSync(path.join(SRC, 'browser-polyfill.js'), 'utf8');

  // Bundle the script entrypoints (polyfill prepended once; its import line is
  // stripped inside bundle() and it is never walked as a chunk).
  for (const entry of ['background.js', 'content.js', 'options.js']) {
    fs.writeFileSync(path.join(outDir, entry), `${polyfill}\n\n${bundle(entry)}`);
  }

  // Static assets (the settings/dashboard page; options.js is bundled above).
  for (const f of ['options.html', 'options.css']) {
    fs.copyFileSync(path.join(SRC, f), path.join(outDir, f));
  }
  fs.copyFileSync(path.join(SRC, 'icons', 'icon.png'), path.join(outDir, 'icons', 'icon.png'));

  // Manifest (classic scripts, since we bundled).
  const manifest = JSON.parse(fs.readFileSync(path.join(SRC, manifestFile), 'utf8'));
  if (manifest.background.service_worker) delete manifest.background.type; // classic SW
  for (const cs of manifest.content_scripts) delete cs.type; // classic content script
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log(`built dist/${name}`);
}

buildTarget('chrome', 'manifest.chrome.json');
buildTarget('firefox', 'manifest.firefox.json');
