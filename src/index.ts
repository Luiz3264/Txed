#!/usr/bin/env node
const { readFileSync, writeFileSync } = require("node:fs");
const rl = require("readline");

rl.emitKeypressEvents(process.stdin);
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
}

const filePath = process.argv[2] ?? "";
const DEFAULT_WIDTH = 80;
const DEFAULT_HEIGHT = 24;
const STATUS_ROWS = 5;

let text = "";

if (!filePath) {
  console.error("No file provided.");
  process.exit(1);
}

try {
  text = readFileSync(filePath, "utf8");
} catch (err) {
  console.error(err);
  process.exit(1);
}

let x = 0;
let y = 0;
let cursorIndex = 0;
let scrollX = 0;
let scrollY = 0;
let insertMode = true;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function getViewport() {
  const width = process.stdout.columns ?? DEFAULT_WIDTH;
  const height = process.stdout.rows ?? DEFAULT_HEIGHT;

  return {
    width,
    height,
    visibleRows: Math.max(1, height - STATUS_ROWS),
    visibleCols: Math.max(1, width - 1),
  };
}

function insertText(value: string) {
  text = `${text.slice(0, cursorIndex)}${value}${text.slice(cursorIndex)}`;
  cursorIndex = clamp(cursorIndex + value.length, 0, text.length);
}

function deleteAtCursor(offset: number) {
  if (offset < 0 || offset >= text.length) {
    return;
  }

  text = `${text.slice(0, offset)}${text.slice(offset + 1)}`;
}

function updateCursorPosition() {
  const beforeCursor = text.slice(0, cursorIndex);
  const lines = beforeCursor.split("\n");

  y = Math.max(0, lines.length - 1);
  x = lines[lines.length - 1]?.length ?? 0;
  cursorIndex = clamp(cursorIndex, 0, text.length);
}

function moveCursorVertical(delta: number) {
  const lines = text.split("\n");
  const beforeCursor = text.slice(0, cursorIndex);
  const currentLineIndex = beforeCursor.split("\n").length - 1;
  const currentLineStart = beforeCursor.lastIndexOf("\n");
  const currentColumn =
    currentLineStart === -1 ? cursorIndex : cursorIndex - currentLineStart - 1;

  const targetLineIndex = clamp(
    currentLineIndex + delta,
    0,
    Math.max(0, lines.length - 1),
  );

  const targetLine = lines[targetLineIndex] ?? "";
  const targetColumn = clamp(currentColumn, 0, targetLine.length);

  let targetIndex = 0;
  for (let i = 0; i < targetLineIndex; i++) {
    targetIndex += (lines[i]?.length ?? 0) + 1;
  }

  cursorIndex = clamp(targetIndex + targetColumn, 0, text.length);
  updateCursorPosition();
}

function moveCursorToLineEdge(toStart: boolean) {
  const beforeCursor = text.slice(0, cursorIndex);
  const lineStart = beforeCursor.lastIndexOf("\n");
  const lineEnd = text.indexOf("\n", cursorIndex);

  cursorIndex = toStart
    ? lineStart === -1
      ? 0
      : lineStart + 1
    : lineEnd === -1
      ? text.length
      : lineEnd;

  cursorIndex = clamp(cursorIndex, 0, text.length);
}

function syncScroll() {
  const { width, visibleRows } = getViewport();

  if (y < scrollY) {
    scrollY = y;
  } else if (y >= scrollY + visibleRows) {
    scrollY = y - visibleRows + 1;
  }

  if (x < scrollX) {
    scrollX = x;
  } else if (x >= scrollX + width) {
    scrollX = x - width + 1;
  }

  scrollX = Math.max(0, scrollX);
  scrollY = Math.max(0, scrollY);
}

function render() {
  updateCursorPosition();
  syncScroll();

  const { visibleRows, visibleCols } = getViewport();
  const lines = text.split("\n");
  const cursorRow = clamp(y - scrollY, 0, Math.max(0, visibleRows - 1));
  const cursorCol = clamp(x - scrollX, 0, Math.max(0, visibleCols - 1));

  process.stdout.write("\x1b[H");

  for (let row = 0; row < visibleRows; row++) {
    const lineIndex = scrollY + row;
    const line = lines[lineIndex] ?? "";
    const chunk = line.slice(scrollX, scrollX + visibleCols);

    process.stdout.write(chunk.padEnd(visibleCols, " "));
    if (row < visibleRows - 1) {
      process.stdout.write("\r\n");
    }
  }

  process.stdout.write(insertMode ? "\u001b[5 q" : "\u001b[2 q");
  process.stdout.write(`\x1b[${cursorRow + 1};${cursorCol + 1}H`);
}

render();

process.stdin.on("keypress", (str, key) => {
  if (!key || key.repeat) {
    return;
  }
  if (key.ctrl && key.name === "q") {
    console.clear();
    process.exit();
  }
  if (key.ctrl && key.name === "e") {
    insertText(
      String.fromCharCode(Math.floor(Math.random() * (126 - 32 + 1)) + 32),
    );
    render();
    return;
  }
  if (key.name === "backspace") {
    if (cursorIndex > 0) {
      cursorIndex -= 1;
      deleteAtCursor(cursorIndex);
    }
  } else if (key.name === "return") {
    insertText("\n");
  } else if (key.name === "space") {
    insertText(" ");
  } else if (key.name === "tab") {
    insertText("\t");
  } else if (key.name === "left") {
    cursorIndex = clamp(cursorIndex - 1, 0, text.length);
  } else if (key.name === "right") {
    cursorIndex = clamp(cursorIndex + 1, 0, text.length);
  } else if (key.name === "home") {
    moveCursorToLineEdge(true);
  } else if (key.name === "end") {
    moveCursorToLineEdge(false);
  } else if (key.name === "up") {
    moveCursorVertical(-1);
  } else if (key.name === "down") {
    moveCursorVertical(1);
  } else if (key.name === "pageup") {
    const { visibleRows } = getViewport();
    moveCursorVertical(-visibleRows);
  } else if (key.name === "pagedown") {
    const { visibleRows } = getViewport();
    moveCursorVertical(visibleRows);
  } else if (key.name === "delete") {
    deleteAtCursor(cursorIndex);
  } else if (key.name === "insert") {
    insertMode = !insertMode;
  } else if (key.ctrl && key.name === "s") {
    try {
      writeFileSync(filePath, text);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  } else if (str && str.length === 1) {
    const char = key.shift && /[a-z]/i.test(str) ? str.toUpperCase() : str;

    if (!insertMode && cursorIndex < text.length) {
      deleteAtCursor(cursorIndex);
    }

    insertText(char);
  }

  cursorIndex = clamp(cursorIndex, 0, text.length);
  render();
});
