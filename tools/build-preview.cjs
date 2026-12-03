// Run with Node.js. All input paths are relative to the project root.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const mapFlag = args.indexOf('--map-dir');
let mapDir;
if (mapFlag !== -1) {
  if (!args[mapFlag + 1]) throw new Error('--map-dir 后需要已转换的地图目录。');
  mapDir = path.resolve(args[mapFlag + 1]);
  args.splice(mapFlag, 2);
}
if (args.length > 1) throw new Error('用法：node tools/build-preview.cjs [输出.html] [--map-dir 地图目录]');
const output = path.resolve(args[0] || path.join(root, 'dist', '星球预览.html'));
const mapFiles = new Set(['data/world.js', 'data/border-detail.js', 'data/crystal-topology.js']);
if (mapDir && (!args.length || output.toLowerCase() === path.join(root, 'dist', '星球预览.html').toLowerCase())) {
  throw new Error('试验地图请指定独立的输出 HTML 文件名。');
}

function projectFile(name) {
  const file = fs.realpathSync(path.resolve(root, name));
  const relative = path.relative(root, file);
  if (relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('资源须位于项目目录内：' + name);
  }
  return file;
}
const read = name => fs.readFileSync(projectFile(name), 'utf8');

// The two browser globals below are owned by the project. Evaluate their
// declarations without exposing Node modules or the filesystem to them.
function declaredValue(name, key) {
  const context = {window: {}};
  vm.runInNewContext(read(name), context, {filename: name, timeout: 2000});
  return context.window[key];
}

function inlineCatalog(name) {
  const catalog = declaredValue(name, 'PlanetAssets');
  const types = {'.svg':'image/svg+xml', '.jpg':'image/jpeg', '.jpeg':'image/jpeg',
    '.png':'image/png', '.webp':'image/webp', '.gif':'image/gif', '.avif':'image/avif'};
  for (const item of catalog.artworks) {
    const type = types[path.extname(item.src).toLowerCase()];
    if (!type) throw new Error('作品库含不支持的图片格式：' + item.src);
    const image = fs.readFileSync(projectFile(item.src));
    item.src = 'data:' + type + ';base64,' + image.toString('base64');
  }
  return 'window.PlanetAssets = ' + scriptLiteral(catalog) + ';';
}

// A literal "<" in serialized markup can end its surrounding script element.
const scriptLiteral = value => JSON.stringify(value).replace(/</g, '\\u003c');
function scriptSource(name) {
  if (mapDir && mapFiles.has(name)) return fs.readFileSync(path.join(mapDir, path.basename(name)), 'utf8');
  if (name === 'assets/catalog.js') return inlineCatalog(name);
  if (name === 'src/crystal/document.js') {
    const child = declaredValue(name, 'crystalDocument');
    return 'window.crystalDocument = ' + scriptLiteral(inlineDocument(child)) + ';';
  }
  return read(name);
}

function inlineDocument(html) {
  html=html.replace(/<template id="crystalOpeningMedia">([\s\S]*?)<\/template>/, (template) => {
    if(mapDir)return ''; // A custom planet must not open with a film of Earth.
    return template.replace(/(src|poster)="([^"]+)"/g, (_,attr,name) => {
      const type=attr==='poster'?'image/webp':name.endsWith('.mp4')?'video/mp4':'video/webm';
      return attr+'="data:'+type+';base64,'+fs.readFileSync(projectFile(name)).toString('base64')+'"';
    });
  });
  return html.replace(/<link\b([^>]*?)\bhref="([^"]+)"([^>]*)>/gi, (tag, before, name, after) => {
    if (!/\brel="stylesheet"/i.test(before + after)) return tag;
    const attrs = (before + after).replace(/\s*rel="stylesheet"/i, '').trim();
    return '<style' + (attrs ? ' ' + attrs : '') + '>\n' + read(name) + '\n</style>';
  }).replace(/<script\s+src="([^"]+)"\s*>\s*<\/script>/gi, (_, name) => {
    const source = scriptSource(name).replace(/<\/script/gi, '<\\/script');
    return '<script>\n' + source + '\n</script>';
  });
}

if (output === path.join(root, 'index.html') || !output.toLowerCase().endsWith('.html') ||
    (fs.existsSync(output) && !fs.readFileSync(output, 'utf8').includes('<!-- planet-preview-build -->'))) {
  throw new Error('请选择新的 HTML 路径，或覆盖已有的单文件生成物。');
}
const notices = fs.readdirSync(path.join(root, 'licenses')).sort()
  .filter(name => name.endsWith('.txt'))
  .map(name => ({file: name, text: read('licenses/' + name)}));
const preview = inlineDocument(read('index.html'))
  .replace(/<!doctype html>/i, '<!DOCTYPE html>\n<!-- planet-preview-build -->')
  .replace(/<\/head>/i, () => '<script type="application/json" id="third-party-notices">' +
    scriptLiteral(notices) + '</script>\n' +
    '<script type="application/json" id="project-license">' +
    scriptLiteral({license: read('LICENSE'), scope: read('THIRD_PARTY.md')}) +
    '</script>\n</head>');
fs.mkdirSync(path.dirname(output), {recursive:true});
fs.writeFileSync(output, preview);
console.log(path.relative(process.cwd(), output), fs.statSync(output).size + ' bytes');
