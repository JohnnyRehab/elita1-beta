/* Patch browser: "folder..." picks a folder of .sy1 files. If it has folders inside it (any depth), they are listed to choose from; step through patches with the arrow keys (↑ next, ↓ previous).
   At start the built-in folders (patches/index.json) are listed. Chrome / Edge: folder picker (File System Access API). Other browsers: folder upload dialog (webkitdirectory). */
(function () {
  const E = window.ELITA, $ = id => document.getElementById(id);
  let list = [], cur = -1, names = [], namesReady = Promise.resolve();
  let folders = [], builtIn = [], folderName = '', seq = 0, opening = 0;   // folders, builtIn: [{name, count, load() -> files}]
  const pad = n => String(n).padStart(3, '0');
  async function decode(file) {
    const b = await file.arrayBuffer();
    try { return new TextDecoder('utf-8', {fatal: true}).decode(b); } catch (e) { return new TextDecoder('shift_jis').decode(b); }
  }
  async function show(i) {
    if (!list.length) return;
    cur = (i + list.length) % list.length;
    const f = list[cur], my = ++seq; let res;
    try { const text = await decode(f); if (my !== seq) return; res = E.loadSy1(text); } catch (e) { $('pinfo').textContent = 'could not read ' + f.name + ' (' + (e.message || e.name) + ')'; return; }
    $('pname').textContent = res.name;
    $('pidx').textContent = pad(cur + 1) + '/' + pad(list.length);
    $('pinfo').textContent = (folderName ? folderName + ' / ' : '') + f.name + '  ver ' + res.ver + ' / ' + res.applied + ' params' + (res.converted ? ' (converted to ver 113 values)' : '');
    if (E.engine) E.engine.allOff();
  }
  function setFiles(files, label, quiet, folder = '') {
    seq++; folderName = folder;
    list = files.filter(f => /\.sy1$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true, sensitivity: 'base'}));
    if (!list.length) { $('pinfo').textContent = 'no .sy1 files found' + (label ? ' in ' + label : ''); return; }
    names = []; namesReady = Promise.all(list.map(async (f, i) => { if (f.title !== undefined) { names[i] = f.title; return; } try { names[i] = (await decode(f)).split(/\r?\n/, 1)[0].trim(); } catch (e) { names[i] = ''; } }));   // first line of a .sy1 = patch name
    if (quiet) { cur = -1; $('pidx').textContent = '---/' + pad(list.length); $('pinfo').textContent = label + ': ' + list.length + ' patches (up / down arrow keys, or click here)'; return; }
    show(0);
  }
  const step = k => show(cur < 0 ? (k > 0 ? 0 : list.length - 1) : cur + k);
  // one folder of the list: load it, select its first patch and show its patches
  async function openFolder(d) {
    const my = ++opening;
    $('pinfo').textContent = 'loading ' + d.name + '…';
    try {
      const fs = await d.load(); if (my !== opening) return;
      setFiles(fs, d.name, false, d.name); openMenu();
    } catch (e) { $('pinfo').textContent = 'folder error: ' + e.message; }
  }
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, {numeric: true, sensitivity: 'base'});
  const skip = n => n.startsWith('.') || n === '__MACOSX';
  async function choose(found, label) {   // found: every folder that has .sy1 files; root = the chosen folder itself
    if (!found.length) { $('pinfo').textContent = 'no .sy1 files found in ' + label; return; }
    const my = ++opening;
    if (found.length === 1 && found[0].root) {   // only .sy1 files, no folders inside: load them right away
      const files = await found[0].load(); if (my !== opening) return;
      folders = builtIn; setFiles(files, label); return;
    }
    folders = found.sort(byName); openFolders();
  }
  async function walk(dir, path, found) {
    const hs = [], subs = [];
    for await (const [name, h] of dir.entries()) {
      if (skip(name)) continue;
      if (h.kind === 'directory') subs.push([name, h]); else if (/\.sy1$/i.test(name)) hs.push(h);
    }
    if (hs.length) found.push({name: path || dir.name, root: !path, count: hs.length, load: () => Promise.all(hs.map(h => h.getFile()))});
    for (const [name, h] of subs) await walk(h, path ? path + '/' + name : name, found);
  }
  async function pickDir() {
    if (window.showDirectoryPicker) {
      try {
        const dir = await showDirectoryPicker({id: 'elita1-patches'}), found = [];
        const before = $('pinfo').textContent;
        $('pinfo').textContent = 'reading ' + dir.name + '…';
        await walk(dir, '', found);
        $('pinfo').textContent = before;
        await choose(found, dir.name);
      } catch (e) { if (e.name !== 'AbortError') $('pinfo').textContent = 'folder error: ' + e.message; }
    } else $('dirin').click();
  }
  // browsers without showDirectoryPicker: the upload dialog gives every file with its path inside the chosen folder
  function fromUpload(files) {
    if (!files.length) return;
    const map = new Map(), roots = new Set(), top = files[0].webkitRelativePath.split('/')[0];
    files.forEach(f => {
      const parts = f.webkitRelativePath.split('/').slice(1, -1);
      if (!/\.sy1$/i.test(f.name) || skip(f.name) || parts.some(skip)) return;
      const name = parts.join('/') || top;
      if (!parts.length) roots.add(name);
      if (!map.has(name)) map.set(name, []);
      map.get(name).push(f);
    });
    choose([...map].map(([name, fs]) => ({name, root: roots.has(name), count: fs.length, load: async () => fs})), top);
  }
  // click the patch display: pick a patch straight from the chosen folder (no folder yet -> same as "folder...")
  let menu = null;
  function closeMenu() { if (menu) { menu.remove(); menu = null; } }
  function newMenu() {
    closeMenu();
    menu = document.createElement('div'); menu.className = 'lcdmenu pl'; menu.setAttribute('role', 'listbox');
  }
  function addOpt(no, text, onclick, cls) {
    const o = document.createElement('button'); o.type = 'button'; o.className = 'lcdopt' + (cls ? ' ' + cls : ''); o.setAttribute('role', 'option');
    o.innerHTML = '<i></i><span></span>'; o.firstChild.textContent = no; o.lastChild.textContent = text;
    o.onclick = onclick; menu.appendChild(o); return o;
  }
  function placeMenu() {
    const r = $('lcdbox').getBoundingClientRect();
    document.body.appendChild(menu);
    menu.style.minWidth = Math.max(240, r.width) + 'px';
    const mh = menu.offsetHeight, mw = menu.offsetWidth;
    menu.style.left = Math.max(4, Math.min(r.left, innerWidth - mw - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(r.bottom - 1, innerHeight - mh - 4)) + 'px';
    const sel = menu.querySelector('.sel') || menu.firstChild; sel.scrollIntoView({block: 'center'}); sel.focus({preventScroll: true});
  }
  function openFolders() {
    newMenu();
    folders.forEach(d => addOpt(d.count, d.name, () => { closeMenu(); openFolder(d); }, d.name === folderName ? 'sel' : ''));
    if (folders !== builtIn && builtIn.length) addOpt('', 'built-in', () => { folders = builtIn; openFolders(); }, 'more');
    addOpt('', 'other folder…', () => { closeMenu(); pickDir(); }, 'more');
    placeMenu();
  }
  async function openMenu() {
    closeMenu();
    await namesReady;
    if (menu) return;
    newMenu();
    if (folders.length) addOpt('◀', 'folders', () => openFolders(), 'more');
    list.forEach((f, i) => {
      const file = f.name.replace(/\.sy1$/i, '');
      addOpt(pad(i + 1), f.title !== undefined ? f.title || file : names[i] ? names[i] + '   (' + file + ')' : file, () => { closeMenu(); show(i); }, i === cur ? 'sel' : '');
    });
    addOpt('', 'other folder…', () => { closeMenu(); pickDir(); }, 'more');
    placeMenu();
  }
  $('lcdbox').classList.add('pl-click'); $('lcdbox').title = 'click: choose a patch from the list (a built-in folder, or a folder you picked)';
  $('lcdbox').onclick = () => { if (!list.length) pickDir(); else openMenu(); };
  document.addEventListener('pointerdown', e => { if (menu && !menu.contains(e.target) && !e.target.closest('#lcdbox')) closeMenu(); }, true);
  document.addEventListener('keydown', e => {
    if (!menu) return;
    if (e.key === 'Escape') { closeMenu(); return; }
    const k = {ArrowDown: 1, ArrowUp: -1, Home: 'h', End: 'e'}[e.key]; if (!k) return;
    e.preventDefault(); e.stopPropagation();
    const items = [...menu.querySelectorAll('.lcdopt')], i = items.indexOf(document.activeElement);
    items[k === 'h' ? 0 : k === 'e' ? items.length - 1 : Math.max(0, Math.min(items.length - 1, (i < 0 ? 0 : i) + k))].focus();
  }, true);
  $('dirbtn').onclick = pickDir;
  $('dirin').onchange = e => { fromUpload([...e.target.files]); e.target.value = ''; };
  $('pprev').onclick = () => step(-1);   // ▼ (same direction as the ↓ key)
  $('pnext').onclick = () => step(1);   // ▲ (same direction as the ↑ key)
  // single files / drops also join the list so the arrows keep working
  $('file').addEventListener('change', e => { const f = e.target.files[0]; if (f) { seq++; folderName = ''; list = [f]; names = [f.name.replace(/\.sy1$/i, '')]; namesReady = Promise.resolve(); cur = 0; $('pidx').textContent = ''; } });
  addEventListener('keydown', e => {
    if (menu || !list.length || window.ELITA.keymap.typing(e)) return;
    const k = {patchNext: 1, patchPrev: -1}[window.ELITA.keymap.actionOf(e.code)];     // keys: Settings > Key config (default: up arrow = next, down arrow = previous)
    if (k) { e.preventDefault(); step(k); }
  });
  // Built-in folders: patches/index.json lists the folders and their files (with patch names, so nothing is read until it is needed). The first patch of the first folder is selected at start; skipped quietly when the list cannot be fetched (file://, offline).
  (async () => {
    try {
      const idx = await (await fetch('patches/index.json')).json();
      builtIn = idx.folders.map(d => ({name: d.name, count: d.files.length, load: async () => d.files.map(([name, title]) => ({name, title,
        arrayBuffer: async () => { const r = await fetch('patches/' + encodeURIComponent(d.name) + '/' + encodeURIComponent(name)); if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }}))}));
      if (folders.length) return;   // the user already chose a folder of folders
      folders = builtIn;
      if (list.length || !folders.length) return;
      for (let i = 0; i < 60 && E.sy1Parse && !E.sy1Parse('0,0\n'); i++) await new Promise(r => setTimeout(r, 50));   // wait for the Wasm .sy1 parser (the exact legacy conversion) if the core is the engine
      const fs = await folders[0].load();
      if (!list.length) setFiles(fs, folders[0].name, false, folders[0].name);
    } catch (e) { /* no built-in folders */ }
  })();
})();
