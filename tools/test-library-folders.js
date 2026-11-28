#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const Shogi = require("../shogi.js");
const { harness, BOOKS } = require("./test-tutorial.js");
const { pageHarness } = require("./test-problem-library.js");

const tests = [];
const test = (name, check) => tests.push({ name, check });
const book = (title, folder) => ({ title, root: Shogi.newRoot(), ...(folder ? { folder } : {}) });
const stored = h => JSON.parse(h.data.get(BOOKS));
const withBooks = (books, extra = {}) => new Map([
  [BOOKS, JSON.stringify({ books, current: 0, ...extra })],
  ["kifu-anki-default-files-v1", JSON.stringify({ version: 1, books: "ready", problemCollections: "ready" })],
  ["kifu-anki-problems-v1", JSON.stringify({ version: 1, collections: [] })]
]);
const chips = h => h.get("kifuFolders").children.filter(el => el.dataset.view);
const chip = (h, label) => chips(h).find(el => el.children[0].textContent === label);
const titles = h => h.get("myBooks").children.filter(li => li.className !== "empty").map(li => li.querySelector("b").textContent);
const createFolder = (h, name) => {
  h.get("kifuFolders").querySelector(".folder-add").click();
  assert.equal(h.get("folderDialog").open, true);
  h.get("folderName").value = name;
  h.get("folderForm").dispatch("submit");
};
const move = (h, rowIndex, value, newName = "") => {
  h.get("myBooks").children[rowIndex].querySelector(".file-move").click();
  assert.equal(h.get("moveDialog").open, true);
  h.get("moveFolderSelect").value = value;
  h.get("moveFolderSelect").dispatch("change");
  h.get("moveNewFolder").value = newName;
  h.get("moveForm").dispatch("submit");
};

test("existing saved kifu stay visible and are counted as 未分類 without rewriting storage", () => {
  const data = withBooks([book("A"), book("B")]);
  const before = data.get(BOOKS);
  const h = pageHarness("library", { data });
  assert.deepEqual(titles(h), ["A", "B"]);
  assert.equal(chip(h, "すべて").children[1].textContent, 2);
  assert.equal(chip(h, "未分類").children[1].textContent, 2);
  assert.equal(data.get(BOOKS), before);
});

test("create a folder, move a kifu into it and filter by folder", () => {
  const h = pageHarness("library", { data: withBooks([book("A"), book("B")]) });
  createFolder(h, "振り飛車");
  assert.equal(h.get("folderDialog").open, false);
  assert.deepEqual(stored(h).folders, ["振り飛車"]);
  assert.equal(chip(h, "振り飛車").getAttribute("aria-pressed"), "true", "the new folder opens");
  assert.deepEqual(titles(h), []);
  chip(h, "すべて").click();
  move(h, 1, "folder:振り飛車");
  assert.equal(stored(h).books[1].folder, "振り飛車");
  assert.equal(stored(h).books[0].folder, undefined);
  chip(h, "振り飛車").click();
  assert.deepEqual(titles(h), ["B"]);
  chip(h, "未分類").click();
  assert.deepEqual(titles(h), ["A"]);
  // 絞り込み中でも、開くのは保存上の正しい棋譜
  chip(h, "振り飛車").click();
  h.get("myBooks").children[0].querySelector("a").click();
  assert.equal(stored(h).current, 1);
});

test("move dialog can create a new folder and move back to 未分類", () => {
  const h = pageHarness("library", { data: withBooks([book("A")]) });
  move(h, 0, "\u0000new", "矢倉");
  assert.deepEqual(stored(h).folders, ["矢倉"]);
  assert.equal(stored(h).books[0].folder, "矢倉");
  move(h, 0, "");
  assert.equal("folder" in stored(h).books[0], false);
});

test("folder names are validated", () => {
  const h = pageHarness("library", { data: withBooks([book("A")]) });
  createFolder(h, "相居飛車");
  for (const bad of ["", "  ", "未分類", "すべて", "相居飛車", "あ".repeat(41)]) {
    createFolder(h, bad);
    assert.notEqual(h.get("folderError").textContent, "", `rejects ${JSON.stringify(bad)}`);
    h.get("folderDialog").close();
  }
  assert.deepEqual(stored(h).folders, ["相居飛車"]);
});

test("renaming a folder updates every kifu in it", () => {
  const h = pageHarness("library", { data: withBooks([book("A", "旧"), book("B", "旧"), book("C", "他")], { folders: ["旧", "他"] }) });
  chip(h, "旧").click();
  assert.equal(h.get("folderActions").hidden, false);
  h.get("btnRenameFolder").click();
  assert.equal(h.get("folderName").value, "旧");
  h.get("folderName").value = "新";
  h.get("folderForm").dispatch("submit");
  assert.deepEqual(stored(h).folders, ["新", "他"]);
  assert.deepEqual(stored(h).books.map(b => b.folder), ["新", "新", "他"]);
  assert.deepEqual(titles(h), ["A", "B"]);
});

test("deleting a folder keeps its kifu and moves them to 未分類", () => {
  const h = pageHarness("library", { data: withBooks([book("A", "消す"), book("B")], { folders: ["消す"] }) });
  chip(h, "消す").click();
  h.get("btnDeleteFolder").click();
  assert.deepEqual(stored(h).folders, []);
  assert.equal(stored(h).books.length, 2);
  assert.equal("folder" in stored(h).books[0], false);
  assert.equal(chip(h, "消す"), undefined);
  assert.equal(h.get("folderActions").hidden, true);
});

test("a new kifu created while a folder is open goes into that folder", () => {
  const h = pageHarness("library", { data: withBooks([book("A")], { folders: ["定跡"] }) });
  chip(h, "定跡").click();
  h.get("btnNewKifu").click();
  h.get("newKifuName").value = "新しい棋譜";
  h.get("newKifuForm").dispatch("submit");
  assert.equal(stored(h).books[1].folder, "定跡");
});

test("the board page keeps folders when it saves", () => {
  const data = withBooks([book("A", "定跡")], { folders: ["定跡", "空のフォルダ"] });
  const board = harness({ data });
  board.move([7, 7], [7, 6]);
  board.flushTimers();
  const saved = JSON.parse(data.get(BOOKS));
  assert.deepEqual(saved.folders, ["定跡", "空のフォルダ"]);
  assert.equal(saved.books[0].root.children.length, 1, "the board actually saved a move");
  assert.equal(saved.books[0].folder, "定跡");
});

test("backup includes folders and restore brings them back", async () => {
  const h = pageHarness("library", { data: withBooks([book("A", "定跡")], { folders: ["定跡", "空"] }) });
  h.get("btnBackup").click();
  const backup = JSON.parse(await h.downloads[0].text());
  assert.deepEqual(backup.folders, ["定跡", "空"]);
  const other = pageHarness("library", { data: withBooks([book("B")]) });
  await other.restore(backup);
  assert.deepEqual(stored(other).folders, ["定跡", "空"]);
  assert.equal(stored(other).books.find(b => b.title === "A").folder, "定跡");
});

if (require.main === module) (async () => {
  for (const { name, check } of tests) {
    await check();
    process.stdout.write(`PASS ${name}\n`);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
