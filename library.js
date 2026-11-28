// 棋譜と次の一手問題集のファイル一覧
const $ = id => document.getElementById(id);
const STORE_KEY = "kifu-anki-books-v1";
const VIEW_KEY = "kifu-anki-library-folder-v1";   // ファイル画面で最後に開いていたフォルダ
const VIEW_ALL = "all", VIEW_UNFILED = "unfiled", FOLDER_PREFIX = "folder:";
const RESERVED_FOLDERS = ["すべて", "未分類"];
const P = KifuProblems;
let importingKifu = false;

function validBooks(books) {
  if (!Array.isArray(books)) return false;
  const square = v => Array.isArray(v) && v.length === 2 && v.every(n => Number.isInteger(n) && n >= 1 && n <= 9);
  const move = m => m && square(m.to) && (square(m.from) || (m.from === null && Shogi.HAND_ORDER.includes(m.t)));
  for (const b of books) {
    if (!b || typeof b.title !== "string" || !b.root) return false;
    if (b.folder !== undefined && typeof b.folder !== "string") return false;
    if (b.root.handicap !== undefined && !Shogi.HANDICAPS.includes(b.root.handicap)) return false;
    const stack = [b.root];
    while (stack.length) {
      const n = stack.pop();
      if (!n || !Array.isArray(n.children) || (n.comment !== undefined && typeof n.comment !== "string")) return false;
      if (n !== b.root && !move(n.move)) return false;
      stack.push(...n.children);
    }
  }
  return true;
}

function loadData() {
  const raw = localStorage.getItem(STORE_KEY);
  if (raw === null) return { books: [], current: 0, folders: [] };
  try {
    const data = JSON.parse(raw);
    if (data && validBooks(data.books)) { data.folders = cleanFolders(data.folders); return data; }
  } catch (e) { /* 元の保存内容は上書きしない */ }
  throw new Error("保存した棋譜を読み込めませんでした。ブラウザの保存内容を確認してください。");
}

// ---------- フォルダ ----------
// 棋譜は book.folder にフォルダ名を持つ（なければ「未分類」）。
// data.folders はフォルダの並び順と、中身が空のフォルダを覚えておくための一覧。
function cleanFolders(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter(name => typeof name === "string" && name.trim()))];
}
function folderNames(data) {
  const names = cleanFolders(data.folders);
  for (const b of data.books) if (b.folder && !names.includes(b.folder)) names.push(b.folder);
  return names;
}
function checkFolderName(name, data, current = null) {
  name = (name || "").trim();
  if (!name) throw new Error("フォルダ名を入力してください。");
  if (name.length > 40) throw new Error("フォルダ名は40文字以内にしてください。");
  if (RESERVED_FOLDERS.includes(name)) throw new Error(`「${name}」はフォルダ名に使えません。`);
  if (name !== current && folderNames(data).includes(name)) throw new Error(`「${name}」というフォルダはすでにあります。`);
  return name;
}
function readView() {
  try { return localStorage.getItem(VIEW_KEY) || VIEW_ALL; } catch (e) { return VIEW_ALL; }
}
function setView(view) {
  currentView = view;
  try { localStorage.setItem(VIEW_KEY, view); } catch (e) { /* 表示の記憶だけなので無視 */ }
}
const viewFolder = view => view.startsWith(FOLDER_PREFIX) ? view.slice(FOLDER_PREFIX.length) : null;
let currentView = readView();

function saveData(data, notify = true) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); }
  catch (e) { return false; }
  if (notify && window.onKifuSaved) window.onKifuSaved();
  return true;
}

function libraryStatus(text, error = false) {
  $("libraryStatus").textContent = text;
  $("libraryStatus").className = "message" + (error ? " ng" : " ok");
}

function stats(root) {
  let leaves = 0, depth = 0;
  const stack = [[root, 0]];
  while (stack.length) {
    const [n, d] = stack.pop();
    if (!n.children.length) { leaves++; depth = Math.max(depth, d); }
    else n.children.forEach(c => stack.push([c, d + 1]));
  }
  return { depth, leaves };
}

function item({ title, sub, href, onOpen, onMove, onDelete, kind, folder }) {
  const li = document.createElement("li");
  const a = document.createElement("a");
  a.href = href || "#";
  const name = document.createElement("b"), detail = document.createElement("span");
  name.textContent = title;
  detail.textContent = sub;
  if (kind) {
    const icon = document.createElement("span"), filename = document.createElement("span"), type = document.createElement("span");
    icon.className = "file-icon" + (kind === "book" ? " file-icon-book" : "");
    icon.setAttribute("aria-hidden", "true");
    filename.className = "file-name";
    type.className = "file-kind";
    type.textContent = kind === "book" ? "次の一手ブック" : "棋譜ファイル";
    if (folder) {
      const tag = document.createElement("span");
      tag.className = "file-folder";
      tag.textContent = folder;
      type.appendChild(tag);
    }
    detail.className = "file-detail";
    filename.appendChild(name); filename.appendChild(type);
    a.appendChild(icon); a.appendChild(filename); a.appendChild(detail);
  } else { a.appendChild(name); a.appendChild(detail); }
  if (onOpen) a.onclick = e => { e.preventDefault(); onOpen(); };
  li.appendChild(a);
  if (onMove) {
    const move = document.createElement("button");
    move.type = "button";
    move.className = "icon file-move";
    move.title = "フォルダへ移動";
    move.setAttribute("aria-label", `「${title}」をフォルダへ移動`);
    move.textContent = "📁";
    move.onclick = onMove;
    li.appendChild(move);
  }
  if (onDelete) {
    const del = document.createElement("button");
    del.type = "button";
    del.className = kind ? "icon file-delete" : "icon";
    del.title = "削除";
    del.setAttribute("aria-label", `「${title}」を削除`);
    del.textContent = kind ? "×" : "🗑";
    del.onclick = onDelete;
    li.appendChild(del);
  }
  return li;
}

function emptyItem(ul, text) {
  const li = document.createElement("li");
  li.className = "empty";
  li.textContent = text;
  ul.appendChild(li);
}

function folderChip(label, count, view, active) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "folder-chip" + (active ? " active" : "");
  button.setAttribute("aria-pressed", active ? "true" : "false");
  button.dataset.view = view;
  const name = document.createElement("span"), num = document.createElement("span");
  name.className = "folder-chip-name";
  name.textContent = label;
  num.className = "folder-chip-count";
  num.textContent = count;
  button.appendChild(name); button.appendChild(num);
  button.onclick = () => { setView(view); renderMine(); };
  return button;
}

function renderFolders(data, names) {
  const bar = $("kifuFolders");
  bar.innerHTML = "";
  const unfiled = data.books.filter(b => !b.folder || !names.includes(b.folder)).length;
  bar.appendChild(folderChip("すべて", data.books.length, VIEW_ALL, currentView === VIEW_ALL));
  bar.appendChild(folderChip("未分類", unfiled, VIEW_UNFILED, currentView === VIEW_UNFILED));
  for (const name of names) {
    const view = FOLDER_PREFIX + name;
    bar.appendChild(folderChip(name, data.books.filter(b => b.folder === name).length, view, currentView === view));
  }
  const add = document.createElement("button");
  add.type = "button";
  add.className = "folder-chip folder-add";
  add.textContent = "＋ フォルダ";
  add.onclick = () => openFolderDialog();
  bar.appendChild(add);
  const folder = viewFolder(currentView);
  $("folderActions").hidden = !folder;
  $("folderActionsName").textContent = folder ? `フォルダ「${folder}」` : "";
}

function renderMine() {
  const ul = $("myBooks");
  ul.innerHTML = "";
  try {
    const data = loadData();
    const names = folderNames(data);
    const folder = viewFolder(currentView);
    if ((folder && !names.includes(folder)) || (!folder && ![VIEW_ALL, VIEW_UNFILED].includes(currentView))) setView(VIEW_ALL);
    renderFolders(data, names);
    $("kifuFileCount").textContent = `${data.books.length}件`;
    if (!data.books.length) {
      return emptyItem(ul, "まだ棋譜がありません。「棋譜を読み込む」から追加するか、新しい棋譜を作成してください。");
    }
    const shown = data.books.map((b, i) => [b, i]).filter(([b]) =>
      currentView === VIEW_ALL ? true
        : currentView === VIEW_UNFILED ? !b.folder || !names.includes(b.folder)
          : b.folder === viewFolder(currentView));
    if (!shown.length) {
      return emptyItem(ul, currentView === VIEW_UNFILED
        ? "未分類の棋譜はありません。"
        : "このフォルダにはまだ棋譜がありません。棋譜の「📁」ボタンからこのフォルダへ移動できます。ここで新規作成・読み込みした棋譜もこのフォルダに入ります。");
    }
    shown.forEach(([b, i]) => {
      const { depth, leaves } = stats(b.root);
      const handicap = Shogi.handicapOf(b.root);
      ul.appendChild(item({
        title: b.title,
        sub: (depth ? `${depth}手・変化${leaves}通り` : "まだ手がありません") + (handicap !== "平手" ? `・${handicap}` : ""),
        kind: "kifu",
        folder: currentView === VIEW_ALL && b.folder && names.includes(b.folder) ? b.folder : "",
        href: "index.html",
        onOpen: () => {
          data.current = i;
          if (saveData(data)) location.href = "index.html";
          else libraryStatus("棋譜を選択できませんでした。ブラウザの保存設定を確認してください。", true);
        },
        onMove: () => openMoveDialog(i),
        onDelete: () => {
          if (!confirm(`「${b.title}」を削除しますか？ 作成済みの次の一手問題は残ります。`)) return;
          const next = { ...data, books: data.books.filter((_, j) => j !== i), current: 0 };
          if (!saveData(next)) return libraryStatus("棋譜を削除できませんでした。", true);
          renderMine();
        }
      }));
    });
  } catch (e) { $("kifuFileCount").textContent = "—"; $("folderActions").hidden = true; emptyItem(ul, e.message); }
}

// ---------- フォルダの作成・名前変更・削除・移動 ----------
let folderDialogMode = null;   // null = 新規作成、文字列 = 名前を変えるフォルダ
function openFolderDialog(renaming = null) {
  folderDialogMode = renaming;
  $("folderDialogTitle").textContent = renaming ? "フォルダの名前を変更" : "フォルダを作成";
  $("folderSubmit").textContent = renaming ? "変更" : "作成";
  $("folderName").value = renaming || "";
  $("folderError").textContent = "";
  $("folderDialog").showModal();
  $("folderName").focus();
}

function createFolder(name) {
  const data = loadData();
  name = checkFolderName(name, data);
  data.folders = [...folderNames(data), name];
  if (!saveData(data)) throw new Error("フォルダを保存できませんでした。ブラウザの保存設定・空き容量を確認してください。");
  return name;
}

function renameFolder(from, to) {
  const data = loadData();
  to = checkFolderName(to, data, from);
  if (to === from) return to;
  data.folders = folderNames(data).map(name => name === from ? to : name);
  for (const b of data.books) if (b.folder === from) b.folder = to;
  if (!saveData(data)) throw new Error("フォルダ名を変更できませんでした。");
  return to;
}

function deleteFolder(name) {
  const data = loadData();
  data.folders = folderNames(data).filter(n => n !== name);
  let moved = 0;
  for (const b of data.books) if (b.folder === name) { delete b.folder; moved++; }
  if (!saveData(data)) throw new Error("フォルダを削除できませんでした。");
  return moved;
}

function moveBook(index, folder) {
  const data = loadData();
  const b = data.books[index];
  if (!b) throw new Error("棋譜が見つかりません。一覧を開き直してください。");
  if (folder && !folderNames(data).includes(folder)) data.folders = [...folderNames(data), folder];
  if (folder) b.folder = folder; else delete b.folder;
  if (!saveData(data)) throw new Error("棋譜を移動できませんでした。");
  return b.title;
}

const NEW_FOLDER_OPTION = "\u0000new";
let movingIndex = -1;
function openMoveDialog(index) {
  const data = loadData(), b = data.books[index];
  if (!b) return;
  movingIndex = index;
  const names = folderNames(data);
  const select = $("moveFolderSelect");
  select.innerHTML = "";
  const option = (value, label) => {
    const o = document.createElement("option");
    o.value = value; o.textContent = label;
    select.appendChild(o);
  };
  option("", "未分類");
  names.forEach(name => option(FOLDER_PREFIX + name, name));
  option(NEW_FOLDER_OPTION, "＋ 新しいフォルダ…");
  select.value = b.folder && names.includes(b.folder) ? FOLDER_PREFIX + b.folder : "";
  $("moveKifuName").textContent = `「${b.title}」の移動先`;
  $("moveNewFolder").value = "";
  $("moveNewFolderRow").hidden = true;
  $("moveError").textContent = "";
  $("moveDialog").showModal();
  select.focus();
}

function submitMove() {
  const value = $("moveFolderSelect").value;
  let folder = value ? viewFolder(value) : "";
  if (value === NEW_FOLDER_OPTION) folder = createFolder($("moveNewFolder").value);
  const title = moveBook(movingIndex, folder);
  return { title, folder };
}

function renderProblemCollections() {
  const ul = $("myProblemCollections");
  ul.innerHTML = "";
  try {
    const collections = P.load();
    $("problemBookCount").textContent = `${collections.length}冊`;
    if (!collections.length) return emptyItem(ul, "まだブックがありません。「新規ブック」から問題の保存先を作れます。");
    collections.forEach(c => ul.appendChild(item({
      title: c.title,
      sub: `${c.problems.length}問`,
      kind: "book",
      href: `problems.html?id=${encodeURIComponent(c.id)}`,
      onDelete: () => {
        if (!confirm(`「${c.title}」と中の${c.problems.length}問を削除しますか？ 元の棋譜は残ります。`)) return;
        try { P.removeCollection(c.id); renderProblemCollections(); }
        catch (e) { libraryStatus(e.message, true); }
      }
    })));
  } catch (e) { $("problemBookCount").textContent = "—"; emptyItem(ul, e.message); }
}

function decodeKifu(buffer) {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
  catch (e) { return new TextDecoder("shift_jis", { fatal: true }).decode(buffer); }
}

function parseKifuFile(text, filename) {
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const hasMoves = /^[\t 　]*\d+[\t 　]+\S/m.test(text);
  const hasHeader = /^[\t 　]*(?:手合割[：:]|手数[-ー 　]*指手)/m.test(text);
  if (!hasMoves && !hasHeader) throw new Error("KIF・KIFU形式の棋譜が見つかりません。");
  const root = Shogi.parseKIF(text);
  const header = text.match(/^[\t 　]*(?:表題|棋戦)[：:](.+)$/m);
  const title = (header && header[1].trim()) || filename.replace(/\.(kifu?|txt)$/i, "").trim() || "読み込んだ棋譜";
  const parsed = { title, root };
  if (!validBooks([parsed])) throw new Error("棋譜の指し手を読み込めませんでした。");
  return parsed;
}

function uniqueKifuTitle(title, books) {
  let name = title;
  for (let i = 2; books.some(book => book.title === name); i++) name = `${title}（${i}）`;
  return name;
}

async function importKifuFiles(files) {
  if (importingKifu || !files.length) return;
  importingKifu = true;
  $("btnImportKifu").disabled = true;
  $("btnImportKifu").textContent = "読み込み中…";
  $("kifuFileInput").disabled = true;
  const parsed = [], failures = [];
  try {
    for (const file of files) {
      try { parsed.push(parseKifuFile(decodeKifu(await file.arrayBuffer()), file.name)); }
      catch (e) { failures.push(`「${file.name}」：${e.message || "読み込めませんでした。"}`); }
    }
    let message;
    if (parsed.length) {
      const data = loadData();
      const folder = viewFolder(currentView);
      for (const book of parsed) {
        book.title = uniqueKifuTitle(book.title, data.books);
        if (folder && folderNames(data).includes(folder)) book.folder = folder;
        data.books.push(book);
      }
      if (!saveData(data)) throw new Error(`読み込んだ${parsed.length}件を保存できませんでした。ブラウザの保存設定・空き容量を確認して、もう一度読み込んでください。`);
      renderMine();
      message = `棋譜を${parsed.length}件読み込みました。一覧から開けます。`;
    } else message = "棋譜を読み込めませんでした。";
    if (failures.length) message += `\n読み込めなかったファイル：${failures.length}件\n` + failures.join("\n");
    libraryStatus(message, failures.length > 0);
  } catch (e) {
    libraryStatus(e.message + (failures.length ? "\n" + failures.join("\n") : ""), true);
  } finally {
    importingKifu = false;
    $("btnImportKifu").disabled = false;
    $("btnImportKifu").textContent = "棋譜を読み込む";
    $("kifuFileInput").disabled = false;
  }
}

async function renderJoseki() {
  const ul = $("josekiList");
  try {
    const response = await fetch("joseki/list.json");
    if (!response.ok) throw new Error();
    const list = await response.json();
    list.forEach(j => ul.appendChild(item({ title: j.title, sub: j.short, href: `index.html?kif=joseki/${j.slug}.kif` })));
  } catch (e) {
    ul.innerHTML = '<li class="empty">定跡の一覧を読み込めませんでした。<a href="joseki/">定跡解説</a>から選んでください。</li>';
  }
}

function backup() {
  try {
    const saved = loadData();
    const data = { app: "kifu-anki", version: 2, books: saved.books, folders: folderNames(saved), problemCollections: P.load() };
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `棋譜暗記道場_バックアップ_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) { libraryStatus(e.message || "バックアップを作成できませんでした。", true); }
}

function restoreStorage(key, value) {
  if (value === null) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
}

async function restore(file) {
  let imported;
  try {
    const json = JSON.parse(await file.text());
    if (!json || (json.app !== undefined && json.app !== "kifu-anki") || (json.version !== undefined && ![1, 2].includes(json.version))) throw new Error();
    if (json.books === undefined && json.problemCollections === undefined) throw new Error();
    const books = json.books === undefined ? [] : json.books;
    const collections = json.problemCollections === undefined ? [] : json.problemCollections;
    if (!validBooks(books) || !P.validateCollections(collections)) throw new Error();
    if (json.folders !== undefined && (!Array.isArray(json.folders) || !json.folders.every(n => typeof n === "string"))) throw new Error();
    imported = { books, collections, folders: cleanFolders(json.folders) };
  } catch (e) {
    libraryStatus("棋譜暗記道場のバックアップファイルではないか、内容が壊れています。", true);
    return;
  }
  try {
    const data = loadData(), collections = P.load();
    let added = 0, merged = 0;
    data.folders = [...new Set([...folderNames(data), ...imported.folders.filter(n => !RESERVED_FOLDERS.includes(n))])];
    for (const b of imported.books) {
      const same = data.books.find(x => x.title === b.title && Shogi.handicapOf(x.root) === Shogi.handicapOf(b.root));
      if (same) {
        mergeTree(same.root, b.root); merged++;
        if (!same.folder && b.folder) same.folder = b.folder;
      }
      else {
        if (data.books.some(x => x.title === b.title)) b.title = uniqueKifuTitle(b.title, data.books);
        data.books.push(b); added++;
      }
    }
    const nextCollections = P.mergeCollections(collections, imported.collections);
    const oldBooks = localStorage.getItem(STORE_KEY), oldCollections = localStorage.getItem(P.KEY);
    if (!saveData(data, false)) throw new Error("復元内容を保存できませんでした。ブラウザの保存設定・空き容量を確認してください。");
    if (!P.save(nextCollections, { notify: false })) {
      try { restoreStorage(STORE_KEY, oldBooks); restoreStorage(P.KEY, oldCollections); }
      catch (e) { throw new Error("復元の保存に失敗しました。棋譜と問題集の一覧を確認し、バックアップファイルは保管してください。"); }
      throw new Error("復元内容を保存できませんでした。元のデータは変更していません。");
    }
    if (window.onKifuSaved) window.onKifuSaved();
    renderAll();
    const parts = [`棋譜${added}件を追加`];
    if (merged) parts.push(`${merged}件に変化を合流`);
    if (imported.collections.length) parts.push(`問題集${imported.collections.length}件を復元・合流`);
    libraryStatus(parts.join("、") + "しました。");
  } catch (e) { libraryStatus(e.message, true); }
}

function mergeTree(dst, src) {
  if (!dst.children.length) { if (src.handicap) dst.handicap = src.handicap; else delete dst.handicap; }
  if (src.comment && !(dst.comment || "").includes(src.comment)) dst.comment = dst.comment ? dst.comment + "\n" + src.comment : src.comment;
  if (src.edgeComment && !(dst.edgeComment || "").includes(src.edgeComment)) dst.edgeComment = dst.edgeComment ? dst.edgeComment + "\n" + src.edgeComment : src.edgeComment;
  for (const c of src.children) {
    const same = dst.children.find(d => Shogi.moveEq(d.move, c.move));
    if (same) mergeTree(same, c); else dst.children.push(c);
  }
}

function renderAll() { renderMine(); renderProblemCollections(); }

$("btnImportKifu").onclick = () => $("kifuFileInput").click();
$("kifuFileInput").onchange = event => {
  const files = [...event.target.files];
  event.target.value = "";
  return importKifuFiles(files);
};
$("btnNewKifu").onclick = () => {
  $("newKifuName").value = "";
  $("newKifuHandicap").value = "平手";
  $("newKifuError").textContent = "";
  $("newKifuDialog").showModal();
  $("newKifuName").focus();
};
$("btnCancelNewKifu").onclick = () => $("newKifuDialog").close();
$("newKifuForm").onsubmit = event => {
  event.preventDefault();
  try {
    const title = $("newKifuName").value.trim();
    if (!title) throw new Error("ファイル名を入力してください。");
    const data = loadData();
    const book = { title: uniqueKifuTitle(title, data.books), root: Shogi.newRoot($("newKifuHandicap").value) };
    const folder = viewFolder(currentView);
    if (folder && folderNames(data).includes(folder)) book.folder = folder;
    data.books.push(book);
    data.current = data.books.length - 1;
    if (!saveData(data)) throw new Error("棋譜を保存できませんでした。ブラウザの保存設定・空き容量を確認してください。");
    $("newKifuDialog").close();
    location.href = "index.html";
  } catch (e) { $("newKifuError").textContent = e.message; }
};
$("btnNewProblemCollection").onclick = () => {
  $("newProblemCollectionName").value = "";
  $("newProblemCollectionError").textContent = "";
  $("newProblemCollectionDialog").showModal();
  $("newProblemCollectionName").focus();
};
$("btnCancelNewProblemCollection").onclick = () => $("newProblemCollectionDialog").close();
$("newProblemCollectionForm").onsubmit = e => {
  e.preventDefault();
  try {
    const collection = P.createCollection($("newProblemCollectionName").value);
    $("newProblemCollectionDialog").close();
    renderProblemCollections();
    libraryStatus(`「${collection.title}」を作成しました。棋譜から問題を追加できます。`);
  } catch (error) { $("newProblemCollectionError").textContent = error.message; }
};
$("btnCancelFolder").onclick = () => $("folderDialog").close();
$("folderForm").onsubmit = event => {
  event.preventDefault();
  try {
    const renaming = folderDialogMode;
    const name = renaming ? renameFolder(renaming, $("folderName").value) : createFolder($("folderName").value);
    $("folderDialog").close();
    setView(FOLDER_PREFIX + name);
    renderMine();
    libraryStatus(renaming ? `フォルダ名を「${name}」に変更しました。` : `フォルダ「${name}」を作成しました。棋譜の「📁」ボタンから移動できます。`);
  } catch (e) { $("folderError").textContent = e.message; }
};
$("btnRenameFolder").onclick = () => { const f = viewFolder(currentView); if (f) openFolderDialog(f); };
$("btnDeleteFolder").onclick = () => {
  const name = viewFolder(currentView);
  if (!name) return;
  try {
    const count = loadData().books.filter(b => b.folder === name).length;
    if (!confirm(count ? `フォルダ「${name}」を削除しますか？ 中の棋譜${count}件は削除されず「未分類」に移ります。` : `フォルダ「${name}」を削除しますか？`)) return;
    const moved = deleteFolder(name);
    setView(VIEW_ALL);
    renderMine();
    libraryStatus(`フォルダ「${name}」を削除しました。` + (moved ? `棋譜${moved}件は「未分類」に移りました。` : ""));
  } catch (e) { libraryStatus(e.message, true); }
};
$("moveFolderSelect").onchange = () => {
  const isNew = $("moveFolderSelect").value === NEW_FOLDER_OPTION;
  $("moveNewFolderRow").hidden = !isNew;
  if (isNew) $("moveNewFolder").focus();
};
$("btnCancelMove").onclick = () => $("moveDialog").close();
$("moveForm").onsubmit = event => {
  event.preventDefault();
  try {
    const { title, folder } = submitMove();
    $("moveDialog").close();
    renderMine();
    libraryStatus(`「${title}」を${folder ? `フォルダ「${folder}」` : "「未分類」"}に移動しました。`);
  } catch (e) { $("moveError").textContent = e.message; }
};
$("btnBackup").onclick = backup;
$("btnRestore").onclick = () => $("restoreInput").click();
$("restoreInput").onchange = e => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ""; };
try { if (window.KifuDefaults) window.KifuDefaults.ensure(); }
catch (e) { libraryStatus(e.message || "初期ファイルを保存できませんでした。", true); }
renderAll();
renderJoseki();
window.kifuReload = renderAll;
window.addEventListener("storage", e => { if (e.key === STORE_KEY || e.key === P.KEY || e.key === null) renderAll(); });
window.addEventListener("kifu-problems-changed", renderProblemCollections);
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
