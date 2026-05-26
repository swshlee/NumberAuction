const BOARD_MIN = 1;
const FINAL_SURVIVOR_COUNT = 10;
const DEFAULT_BOARD_MAX = 100;
const MAX_BOARD_MAX = 100;
const MIN_BOARD_MAX = FINAL_SURVIVOR_COUNT;

const REQUIRED_HEADERS = {
  time: ["응답일시", "타임스탬프", "timestamp", "time"],
  name: ["참여자명", "이름", "성명", "name", "participant"],
  number: ["경매번호", "숫자", "입찰번호", "number", "bid"],
};

let boardSizeInputTimer = null;

const dom = {
  fileInput: document.getElementById("fileInput"),
  dropZone: document.getElementById("dropZone"),
  fileName: document.getElementById("fileName"),
  fileMeta: document.getElementById("fileMeta"),
  errorBox: document.getElementById("errorBox"),
  modeButtons: Array.from(document.querySelectorAll(".mode-button")),
  startButton: document.getElementById("startButton"),
  resetButton: document.getElementById("resetButton"),
  soundButton: document.getElementById("soundButton"),
  boardSizeInput: document.getElementById("boardSizeInput"),
  boardSizeButtons: Array.from(document.querySelectorAll(".size-preset")),
  summaryStats: document.getElementById("summaryStats"),
  statusPill: document.getElementById("statusPill"),
  gameSubtitle: document.getElementById("gameSubtitle"),
  stageTitle: document.getElementById("stageTitle"),
  scanDirection: document.getElementById("scanDirection"),
  countdown: document.getElementById("countdown"),
  stageState: document.getElementById("stageState"),
  currentNumber: document.getElementById("currentNumber"),
  verdict: document.getElementById("verdict"),
  participantList: document.getElementById("participantList"),
  numberGrid: document.getElementById("numberGrid"),
  goButton: document.getElementById("goButton"),
  winnerPanel: document.getElementById("winnerPanel"),
  winnerNumber: document.getElementById("winnerNumber"),
  winnerName: document.getElementById("winnerName"),
  winnerDetail: document.getElementById("winnerDetail"),
  progressFill: document.getElementById("progressFill"),
  progressLabel: document.getElementById("progressLabel"),
  timeline: document.getElementById("timeline"),
  canvas: document.getElementById("arenaCanvas"),
  confettiLayer: document.getElementById("confettiLayer"),
  nameEffectLayer: document.getElementById("nameEffectLayer"),
};

const state = {
  mode: "min",
  entries: [],
  invalidRows: [],
  groups: [],
  winner: null,
  sequence: [],
  finalTen: [],
  preGoEliminations: [],
  postGoEliminations: [],
  boardMax: DEFAULT_BOARD_MAX,
  boardRemaining: DEFAULT_BOARD_MAX,
  sourceRows: [],
  timers: [],
  goResolver: null,
  pausedForGo: false,
  runToken: 0,
  running: false,
  soundEnabled: true,
  visualNumbers: ["07", "13", "21", "34", "55", "89"],
};

const audio = createAudioController();

init();

function init() {
  bindEvents();
  updateSoundButton();
  renderNumberGrid();
  renderAll();
  scheduleBoardLayout();
  startArenaCanvas();
  loadDemoIfRequested();
}

function bindEvents() {
  dom.fileInput.addEventListener("change", () => {
    const [file] = dom.fileInput.files;
    if (file) {
      loadFile(file);
    }
  });

  ["dragenter", "dragover"].forEach((eventName) => {
    dom.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dom.dropZone.classList.add("dragging");
    });
  });

  ["dragleave", "drop"].forEach((eventName) => {
    dom.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dom.dropZone.classList.remove("dragging");
    });
  });

  dom.dropZone.addEventListener("drop", (event) => {
    const [file] = event.dataTransfer.files;
    if (file) {
      dom.fileInput.files = event.dataTransfer.files;
      loadFile(file);
    }
  });

  dom.modeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      if (state.running) {
        return;
      }
      state.mode = button.dataset.mode;
      planAuction();
      renderAll();
    });
  });

  dom.boardSizeInput.addEventListener("change", () => {
    setBoardMax(dom.boardSizeInput.value);
  });
  dom.boardSizeInput.addEventListener("input", () => {
    if (boardSizeInputTimer) {
      window.clearTimeout(boardSizeInputTimer);
    }
    const nextValue = dom.boardSizeInput.value.trim();
    if (!nextValue) {
      return;
    }
    boardSizeInputTimer = window.setTimeout(() => {
      setBoardMax(nextValue);
    }, 300);
  });
  dom.boardSizeInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      if (boardSizeInputTimer) {
        window.clearTimeout(boardSizeInputTimer);
        boardSizeInputTimer = null;
      }
      setBoardMax(dom.boardSizeInput.value);
      dom.boardSizeInput.blur();
    }
  });
  dom.boardSizeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      setBoardMax(button.dataset.boardSize);
    });
  });

  dom.soundButton.addEventListener("click", toggleSound);
  dom.startButton.addEventListener("click", startAuction);
  dom.resetButton.addEventListener("click", resetAuction);
  dom.goButton.addEventListener("click", continueFinalReveal);
  window.addEventListener("resize", scheduleBoardLayout);
  if (document.fonts?.ready) {
    document.fonts.ready.then(scheduleBoardLayout);
  }
}

function toggleSound() {
  if (state.soundEnabled && !audio.isUnlocked()) {
    audio.unlock().then((unlocked) => {
      if (!unlocked) {
        state.soundEnabled = false;
        updateSoundButton();
        return;
      }
      if (!state.running && state.entries.length > 0) {
        audio.playIdleBgm();
      }
      updateSoundButton();
    });
    return;
  }

  state.soundEnabled = !state.soundEnabled;
  updateSoundButton();

  if (!state.soundEnabled) {
    audio.stopAll();
    return;
  }

  audio.unlock().then(() => {
    if (state.running && state.pausedForGo) {
      audio.playFinalBgm();
    } else if (!state.running && state.entries.length > 0) {
      audio.playIdleBgm();
    }
  });
}

function updateSoundButton() {
  dom.soundButton.setAttribute("aria-pressed", String(state.soundEnabled));
  dom.soundButton.innerHTML = state.soundEnabled
    ? '<span aria-hidden="true">♪</span> 효과음'
    : '<span aria-hidden="true">×</span> 음소거';
}

async function loadFile(file) {
  cancelRun();
  setError("");
  setStatus("분석 중", "live");
  dom.fileName.textContent = file.name;
  dom.fileMeta.textContent = `${formatBytes(file.size)} · 파일 분석 중`;

  try {
    const parsedRows = await parseBidFile(file);
    state.sourceRows = parsedRows;
    applyRowsToAuction();

    if (state.entries.length === 0) {
      throw new Error(`유효한 경매번호가 없습니다. 참여자명과 ${boardRangeText()} 사이의 정수 경매번호가 있는 행을 확인해주세요.`);
    }

    if (state.invalidRows.length > 0) {
      setError(`${state.invalidRows.length}개 행은 참여자명 또는 ${boardRangeText()} 정수 경매번호가 맞지 않아 제외했습니다.`);
    }

    setStatus("분석 완료", "");
    dom.fileMeta.textContent = `${state.entries.length}개 입찰 인식 · ${boardRangeText()}`;
    audio.playIdleBgm();
  } catch (error) {
    state.entries = [];
    state.invalidRows = [];
    state.groups = [];
    state.winner = null;
    state.sequence = [];
    state.sourceRows = [];
    state.visualNumbers = ["07", "13", "21", "34", "55", "89"];
    audio.stopBgm();
    setError(error.message || "파일을 읽지 못했습니다.");
    setStatus("파일 오류", "");
  }

  renderAll();
}

function applyRowsToAuction() {
  const normalized = normalizeBidRows(state.sourceRows);
  state.entries = normalized.entries;
  state.invalidRows = normalized.invalidRows;
  state.visualNumbers = state.entries.length > 0
    ? state.entries.slice(0, 30).map((entry) => String(entry.number))
    : ["07", "13", "21", "34", "55", "89"];
  planAuction();
}

function setBoardMax(value) {
  if (state.running) {
    dom.boardSizeInput.value = String(state.boardMax);
    return;
  }

  const nextBoardMax = clampNumber(parseAuctionNumber(value) ?? DEFAULT_BOARD_MAX, MIN_BOARD_MAX, MAX_BOARD_MAX);
  if (nextBoardMax === state.boardMax) {
    updateBoardSizeControls();
    return;
  }

  cancelRun();
  state.boardMax = nextBoardMax;
  state.boardRemaining = state.boardMax;
  renderNumberGrid();

  if (state.sourceRows.length > 0) {
    applyRowsToAuction();
    if (state.invalidRows.length > 0) {
      setError(`${state.invalidRows.length}개 행은 참여자명 또는 ${boardRangeText()} 정수 경매번호가 맞지 않아 제외했습니다.`);
    } else {
      setError("");
    }
    dom.fileMeta.textContent = `${state.entries.length}개 입찰 인식 · ${boardRangeText()}`;
    audio.playIdleBgm();
  }

  renderAll();
}

async function loadDemoIfRequested() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("demo") !== "1") {
    return;
  }

  try {
    const response = await fetch("sample-bids.xlsx", { cache: "no-store" });
    if (!response.ok) {
      return;
    }

    const data = await response.arrayBuffer();
    await loadFile({
      name: "sample-bids.xlsx",
      size: data.byteLength,
      arrayBuffer: async () => data,
    });
  } catch (error) {
    setError("데모 파일을 불러오지 못했습니다.");
  }
}

async function parseBidFile(file) {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith(".csv")) {
    return parseCsv(await file.text());
  }

  if (lowerName.endsWith(".xls")) {
    throw new Error("구형 .xls 파일은 지원하지 않습니다. .xlsx 형식으로 저장한 뒤 업로드해주세요.");
  }

  if (!lowerName.endsWith(".xlsx")) {
    throw new Error(".xlsx 또는 .csv 파일을 업로드해주세요.");
  }

  return parseXlsx(await file.arrayBuffer());
}

async function parseXlsx(arrayBuffer) {
  const entries = await unzipXlsx(arrayBuffer);
  const workbookXml = getZipText(entries, "xl/workbook.xml");
  const workbookRelsXml = getZipText(entries, "xl/_rels/workbook.xml.rels");
  const workbook = parseXml(workbookXml);
  const workbookRels = parseXml(workbookRelsXml);
  const relationshipMap = buildRelationshipMap(workbookRels);
  const sheetElements = elementsByLocalName(workbook, "sheet");

  if (sheetElements.length === 0) {
    throw new Error("엑셀 파일에서 시트를 찾지 못했습니다.");
  }

  const firstSheet = sheetElements[0];
  const relationId =
    firstSheet.getAttribute("r:id") ||
    firstSheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
  const sheetTarget = relationshipMap.get(relationId);

  if (!sheetTarget) {
    throw new Error("첫 번째 시트의 경로를 찾지 못했습니다.");
  }

  const sheetPath = resolveXmlTarget("xl/workbook.xml", sheetTarget);
  const sheetXml = getZipText(entries, sheetPath);
  const sharedStrings = entries.has("xl/sharedStrings.xml")
    ? parseSharedStrings(parseXml(getZipText(entries, "xl/sharedStrings.xml")))
    : [];
  const styles = entries.has("xl/styles.xml") ? parseStyles(parseXml(getZipText(entries, "xl/styles.xml"))) : [];

  return sheetToRows(parseXml(sheetXml), sharedStrings, styles);
}

async function unzipXlsx(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const bytes = new Uint8Array(arrayBuffer);
  const eocdOffset = findEndOfCentralDirectory(view);

  if (eocdOffset < 0) {
    throw new Error("정상적인 .xlsx ZIP 구조가 아닙니다.");
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const centralDirectoryOffset = view.getUint32(eocdOffset + 16, true);
  const fileMap = new Map();
  let offset = centralDirectoryOffset;

  for (let index = 0; index < entryCount; index += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) {
      throw new Error("엑셀 ZIP 중앙 디렉터리를 읽지 못했습니다.");
    }

    const compressionMethod = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const fileNameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);
    const fileName = decodeUtf8(bytes.slice(offset + 46, offset + 46 + fileNameLength)).replace(/\\/g, "/");

    if (compressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
      throw new Error("Zip64 형식의 큰 엑셀 파일은 지원하지 않습니다.");
    }

    const localNameLength = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLength = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const compressedBytes = bytes.slice(dataStart, dataStart + compressedSize);
    const content = await decompressZipEntry(compressedBytes, compressionMethod);
    fileMap.set(normalizeZipPath(fileName), content);

    offset += 46 + fileNameLength + extraLength + commentLength;
  }

  return fileMap;
}

function findEndOfCentralDirectory(view) {
  const minOffset = Math.max(0, view.byteLength - 22 - 65535);
  for (let offset = view.byteLength - 22; offset >= minOffset; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      return offset;
    }
  }
  return -1;
}

async function decompressZipEntry(bytes, method) {
  if (method === 0) {
    return bytes;
  }

  if (method !== 8) {
    throw new Error(`지원하지 않는 압축 방식입니다. method=${method}`);
  }

  if (!("DecompressionStream" in window)) {
    throw new Error("현재 브라우저가 .xlsx 압축 해제를 지원하지 않습니다. 최신 Chrome 또는 Edge에서 열어주세요.");
  }

  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function getZipText(entries, path) {
  const content = entries.get(normalizeZipPath(path));
  if (!content) {
    throw new Error(`엑셀 내부 파일을 찾지 못했습니다: ${path}`);
  }
  return decodeUtf8(content);
}

function parseXml(text) {
  const documentNode = new DOMParser().parseFromString(text, "application/xml");
  const parserError = documentNode.getElementsByTagName("parsererror")[0];
  if (parserError) {
    throw new Error("엑셀 XML을 해석하지 못했습니다.");
  }
  return documentNode;
}

function buildRelationshipMap(relsDocument) {
  const map = new Map();
  elementsByLocalName(relsDocument, "Relationship").forEach((relationship) => {
    map.set(relationship.getAttribute("Id"), relationship.getAttribute("Target"));
  });
  return map;
}

function resolveXmlTarget(baseFile, target) {
  if (target.startsWith("/")) {
    return normalizeZipPath(target.slice(1));
  }

  const baseParts = baseFile.split("/");
  baseParts.pop();
  return normalizeZipPath(`${baseParts.join("/")}/${target}`);
}

function normalizeZipPath(path) {
  const parts = [];
  path.replace(/\\/g, "/").split("/").forEach((part) => {
    if (!part || part === ".") {
      return;
    }
    if (part === "..") {
      parts.pop();
      return;
    }
    parts.push(part);
  });
  return parts.join("/");
}

function parseSharedStrings(documentNode) {
  return elementsByLocalName(documentNode, "si").map((item) =>
    elementsByLocalName(item, "t")
      .map((textNode) => textNode.textContent || "")
      .join("")
  );
}

function parseStyles(documentNode) {
  const customFormats = new Map();
  elementsByLocalName(documentNode, "numFmt").forEach((format) => {
    customFormats.set(Number(format.getAttribute("numFmtId")), format.getAttribute("formatCode") || "");
  });

  const cellXfs = firstElementByLocalName(documentNode, "cellXfs");
  if (!cellXfs) {
    return [];
  }

  return directChildrenByLocalName(cellXfs, "xf").map((xf) => {
    const id = Number(xf.getAttribute("numFmtId"));
    return isDateFormat(id, customFormats.get(id));
  });
}

function isDateFormat(id, customFormat = "") {
  const builtInDateIds = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
  if (builtInDateIds.has(id)) {
    return true;
  }

  const cleaned = String(customFormat)
    .toLowerCase()
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    .replace(/\[[^\]]*]/g, "");

  return /[ymdhsa]/.test(cleaned) && !cleaned.includes("general");
}

function sheetToRows(documentNode, sharedStrings, styles) {
  const rows = [];
  elementsByLocalName(documentNode, "row").forEach((rowNode) => {
    const cells = [];
    directChildrenByLocalName(rowNode, "c").forEach((cellNode) => {
      const reference = cellNode.getAttribute("r") || "";
      const columnIndex = columnIndexFromCellReference(reference);
      if (columnIndex >= 0) {
        cells[columnIndex] = cellValue(cellNode, sharedStrings, styles);
      }
    });
    rows.push(cells);
  });
  return rows;
}

function cellValue(cellNode, sharedStrings, styles) {
  const type = cellNode.getAttribute("t");
  const valueNode = firstElementByLocalName(cellNode, "v");
  const rawValue = valueNode ? valueNode.textContent || "" : "";

  if (type === "s") {
    return sharedStrings[Number(rawValue)] ?? "";
  }

  if (type === "inlineStr") {
    return elementsByLocalName(cellNode, "t")
      .map((textNode) => textNode.textContent || "")
      .join("");
  }

  if (type === "b") {
    return rawValue === "1" ? "TRUE" : "FALSE";
  }

  if (type === "str") {
    return rawValue;
  }

  if (rawValue === "") {
    return "";
  }

  const numericValue = Number(rawValue);
  if (!Number.isFinite(numericValue)) {
    return rawValue;
  }

  const styleIndex = Number(cellNode.getAttribute("s"));
  if (styles[styleIndex]) {
    return formatExcelDate(numericValue);
  }

  return numericValue;
}

function formatExcelDate(serial) {
  const dayMs = 86400000;
  const wholeDays = Math.floor(serial);
  const fraction = serial - wholeDays;
  const date = new Date(Date.UTC(1899, 11, 30) + wholeDays * dayMs + Math.round(fraction * dayMs));
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const min = String(date.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function columnIndexFromCellReference(reference) {
  const match = reference.match(/[A-Z]+/i);
  if (!match) {
    return -1;
  }

  return match[0]
    .toUpperCase()
    .split("")
    .reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

function elementsByLocalName(root, localName) {
  return Array.from(root.getElementsByTagName("*")).filter((node) => node.localName === localName);
}

function firstElementByLocalName(root, localName) {
  return elementsByLocalName(root, localName)[0] || null;
}

function directChildrenByLocalName(root, localName) {
  return Array.from(root.children || []).filter((node) => node.localName === localName);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (char === '"' && inQuotes && next === '"') {
      value += '"';
      index += 1;
      continue;
    }

    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }

    if (char === "," && !inQuotes) {
      row.push(value);
      value = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") {
        index += 1;
      }
      row.push(value);
      if (row.some((cell) => String(cell).trim() !== "")) {
        rows.push(row);
      }
      row = [];
      value = "";
      continue;
    }

    value += char;
  }

  row.push(value);
  if (row.some((cell) => String(cell).trim() !== "")) {
    rows.push(row);
  }
  return rows;
}

function normalizeBidRows(rows) {
  const headerIndex = rows.findIndex((row) => row.some((cell) => String(cell ?? "").trim() !== ""));
  if (headerIndex < 0) {
    throw new Error("헤더 행을 찾지 못했습니다.");
  }

  const headers = rows[headerIndex].map((cell) => normalizeHeader(cell));
  const columnMap = {
    time: findHeaderIndex(headers, REQUIRED_HEADERS.time),
    name: findHeaderIndex(headers, REQUIRED_HEADERS.name),
    number: findHeaderIndex(headers, REQUIRED_HEADERS.number),
  };

  const missing = Object.entries(columnMap)
    .filter(([, index]) => index < 0)
    .map(([key]) => REQUIRED_HEADERS[key][0]);

  if (missing.length > 0) {
    throw new Error(`필수 컬럼을 찾지 못했습니다: ${missing.join(", ")}`);
  }

  const entries = [];
  const invalidRows = [];

  rows.slice(headerIndex + 1).forEach((row, rowOffset) => {
    const sourceRow = headerIndex + rowOffset + 2;
    const participantName = String(row[columnMap.name] ?? "").trim();
    const bidNumber = parseAuctionNumber(row[columnMap.number]);
    const submittedAt = String(row[columnMap.time] ?? "").trim();

    if (!participantName || bidNumber === null || bidNumber < BOARD_MIN || bidNumber > state.boardMax) {
      if (row.some((cell) => String(cell ?? "").trim() !== "")) {
        invalidRows.push(sourceRow);
      }
      return;
    }

    entries.push({
      row: sourceRow,
      submittedAt,
      name: participantName,
      number: bidNumber,
    });
  });

  return { entries, invalidRows };
}

function normalizeHeader(value) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, "")
    .toLowerCase();
}

function findHeaderIndex(normalizedHeaders, candidates) {
  const normalizedCandidates = candidates.map((candidate) => normalizeHeader(candidate));
  return normalizedHeaders.findIndex((header) => normalizedCandidates.includes(header));
}

function parseAuctionNumber(value) {
  if (typeof value === "number" && Number.isInteger(value)) {
    return value;
  }

  const text = String(value ?? "")
    .trim()
    .replace(/,/g, "");

  if (!/^-?\d+$/.test(text)) {
    return null;
  }

  const number = Number(text);
  return Number.isSafeInteger(number) ? number : null;
}

function planAuction() {
  const groupMap = new Map();
  state.entries.forEach((entry) => {
    if (!groupMap.has(entry.number)) {
      groupMap.set(entry.number, {
        number: entry.number,
        entries: [],
      });
    }
    groupMap.get(entry.number).entries.push(entry);
  });

  state.groups = Array.from(groupMap.values()).sort((a, b) => a.number - b.number);
  const uniqueGroups = state.groups.filter((group) => group.entries.length === 1);
  state.winner = null;
  state.finalTen = [];
  state.preGoEliminations = [];
  state.postGoEliminations = [];
  state.boardRemaining = state.boardMax;

  if (uniqueGroups.length > 0) {
    state.winner = uniqueGroups.reduce((best, group) => {
      if (!best) {
        return group;
      }
      return state.mode === "min"
        ? group.number < best.number
          ? group
          : best
        : group.number > best.number
          ? group
          : best;
    }, null);
  }

  const sortedForReveal = [...state.groups].sort((a, b) => (state.mode === "min" ? a.number - b.number : b.number - a.number));
  const winnerIndex = state.winner
    ? sortedForReveal.findIndex((group) => group.number === state.winner.number)
    : -1;
  state.sequence = winnerIndex >= 0 ? sortedForReveal.slice(0, winnerIndex + 1) : sortedForReveal;
  planBoardReveal();
}

function planBoardReveal() {
  if (!state.winner) {
    state.finalTen = [];
    state.preGoEliminations = [];
    state.postGoEliminations = [];
    return;
  }

  const allNumbers = range(BOARD_MIN, state.boardMax);
  const winnerNumber = state.winner.number;
  const finalSet = new Set([winnerNumber]);
  nearbyNumbers(winnerNumber).forEach((number) => {
    if (finalSet.size < FINAL_SURVIVOR_COUNT) {
      finalSet.add(number);
    }
  });

  state.finalTen = shuffle(Array.from(finalSet));
  state.preGoEliminations = shuffle(allNumbers.filter((number) => !finalSet.has(number)));
  state.postGoEliminations = shuffle(state.finalTen.filter((number) => number !== winnerNumber));
}

function renderNumberGrid() {
  dom.numberGrid.innerHTML = "";
  dom.numberGrid.setAttribute("aria-label", `${boardRangeText()} 숫자 보드`);
  for (let number = BOARD_MIN; number <= state.boardMax; number += 1) {
    const cell = document.createElement("span");
    cell.className = "number-cell";
    cell.dataset.number = String(number);
    cell.textContent = String(number);
    cell.setAttribute("aria-label", `${number}번`);
    dom.numberGrid.appendChild(cell);
  }
  scheduleBoardLayout();
}

function scheduleBoardLayout() {
  window.requestAnimationFrame(updateBoardLayout);
}

function updateBoardLayout() {
  if (!dom.numberGrid) {
    return;
  }

  const stageContent = dom.numberGrid.closest(".stage-content");
  if (!stageContent) {
    return;
  }

  const stageRect = stageContent.getBoundingClientRect();
  if (stageRect.width <= 0 || stageRect.height <= 0) {
    return;
  }

  const style = window.getComputedStyle(stageContent);
  const paddingX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
  const paddingY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  const gap = clampNumber(Math.round(stageRect.width / 160), 3, 8);
  const fixedElements = [
    stageContent.querySelector(".stage-header"),
    stageContent.querySelector(".number-display"),
    stageContent.querySelector(".board-actions"),
    stageContent.querySelector(".participant-strip"),
    stageContent.querySelector(".progress-wrap"),
  ];
  const fixedHeight = fixedElements.reduce((total, element) => {
    if (!element) {
      return total;
    }
    return total + element.getBoundingClientRect().height;
  }, 0);
  const rowGap = parseFloat(style.rowGap) || 0;
  const maxWidth = Math.max(160, stageRect.width - paddingX);
  const maxHeight = Math.max(120, stageRect.height - paddingY - fixedHeight - rowGap * 5);

  let best = {
    columns: 10,
    rows: 10,
    cellSize: 20,
  };

  const minColumns = Math.min(state.boardMax, 4);
  const maxColumns = Math.min(state.boardMax, 25);
  for (let columns = minColumns; columns <= maxColumns; columns += 1) {
    const rows = Math.ceil(state.boardMax / columns);
    const widthCell = (maxWidth - gap * (columns - 1)) / columns;
    const heightCell = (maxHeight - gap * (rows - 1)) / rows;
    const cellSize = Math.floor(Math.min(widthCell, heightCell));
    const aspectPenalty = Math.abs(maxWidth / maxHeight - columns / rows) * 0.55;
    const score = cellSize - aspectPenalty;
    const bestScore = best.cellSize - Math.abs(maxWidth / maxHeight - best.columns / best.rows) * 0.55;

    if (score > bestScore) {
      best = { columns, rows, cellSize };
    }
  }

  const cellSize = clampNumber(best.cellSize, 16, 82);
  const boardWidth = best.columns * cellSize + (best.columns - 1) * gap;
  const boardHeight = best.rows * cellSize + (best.rows - 1) * gap;

  dom.numberGrid.style.setProperty("--board-columns", String(best.columns));
  dom.numberGrid.style.setProperty("--board-cell-size", `${cellSize}px`);
  dom.numberGrid.style.setProperty("--board-gap", `${gap}px`);
  dom.numberGrid.style.setProperty("--board-width", `${boardWidth}px`);
  dom.numberGrid.style.setProperty("--board-height", `${boardHeight}px`);
  dom.numberGrid.style.setProperty("--board-font-size", `${clampNumber(Math.round(cellSize * 0.34), 11, 20)}px`);
}

function resetBoardVisuals() {
  state.boardRemaining = state.boardMax;
  clearNameEffects();
  dom.numberGrid.querySelectorAll(".number-cell").forEach((cell) => {
    cell.className = "number-cell live";
    cell.removeAttribute("data-reason");
    cell.setAttribute("aria-label", `${cell.dataset.number}번 생존`);
  });
}

function beginBreakNumber(number) {
  const cell = numberCell(number);
  if (!cell || cell.classList.contains("eliminated") || cell.classList.contains("winner-cell")) {
    return;
  }
  cell.classList.remove("finalist");
  cell.classList.add("breaking");
  audio.playBoxBreak(number);
}

function finishBreakNumber(number) {
  const cell = numberCell(number);
  if (!cell || cell.classList.contains("eliminated") || cell.classList.contains("winner-cell")) {
    return;
  }

  const reason = numberRole(number);
  emitEliminatedNameEffects(number, cell);
  cell.classList.remove("live", "breaking", "finalist");
  cell.classList.add("eliminated", `reason-${reason}`);
  cell.dataset.reason = reasonLabel(reason);
  cell.setAttribute("aria-label", `${number}번 ${reasonLabel(reason)}`);
}

function markFinalTen() {
  state.finalTen.forEach((number) => {
    const cell = numberCell(number);
    if (cell) {
      cell.classList.add("finalist");
      cell.setAttribute("aria-label", `${number}번 최종 후보`);
    }
  });
}

function revealWinnerOnBoard() {
  const winner = state.winner;
  const cell = numberCell(winner.number);
  if (cell) {
    cell.className = "number-cell live winner-cell";
    cell.setAttribute("aria-label", `${winner.number}번 최종 우승`);
  }

  dom.currentNumber.textContent = formatNumber(winner.number);
  dom.currentNumber.classList.remove("flash");
  void dom.currentNumber.offsetWidth;
  dom.currentNumber.classList.add("flash");
  dom.stageTitle.textContent = "우승 숫자 공개";
  dom.stageState.textContent = "WINNER";
  dom.verdict.textContent = "겹치지 않는 최종 숫자입니다";
  dom.verdict.className = "verdict win";
  renderParticipants(winner.entries);
  showWinner(winner);
  audio.playWin();
  appendBoardTimeline("최종 낙찰", `${formatNumber(winner.number)}번 · ${winner.entries[0].name}`);
  setBoardProgress(1);
}

function numberCell(number) {
  return dom.numberGrid.querySelector(`[data-number="${number}"]`);
}

function numberRole(number) {
  const group = groupForNumber(number);
  if (!group) {
    return "empty";
  }
  return group.entries.length > 1 ? "duplicate" : "unique";
}

function groupForNumber(number) {
  return state.groups.find((item) => item.number === number) || null;
}

function emitEliminatedNameEffects(number, cell) {
  const group = groupForNumber(number);
  if (!group || group.entries.length === 0 || !dom.nameEffectLayer) {
    return;
  }

  audio.playNameRelease(group.entries.length);

  const stageRect = dom.nameEffectLayer.getBoundingClientRect();
  const cellRect = cell.getBoundingClientRect();
  const baseX = cellRect.left - stageRect.left + cellRect.width / 2;
  const baseY = cellRect.top - stageRect.top + cellRect.height / 2;
  const maxDistance = Math.max(stageRect.width, stageRect.height) * 0.62;

  group.entries.forEach((entry, index) => {
    const flyer = document.createElement("span");
    const angle = Math.random() * Math.PI * 2;
    const distance = randomInt(120, Math.max(150, Math.round(maxDistance)));
    const offsetAngle = (index / Math.max(1, group.entries.length)) * Math.PI * 2;
    const offsetDistance = Math.min(28, 8 + index * 2);
    const startX = baseX + Math.cos(offsetAngle) * offsetDistance;
    const startY = baseY + Math.sin(offsetAngle) * offsetDistance;
    const flyX = Math.cos(angle) * distance;
    const flyY = Math.sin(angle) * distance;

    flyer.className = "name-flyer";
    flyer.textContent = entry.name;
    flyer.style.left = `${startX}px`;
    flyer.style.top = `${startY}px`;
    flyer.style.setProperty("--fly-x", `${flyX}px`);
    flyer.style.setProperty("--fly-y", `${flyY}px`);
    flyer.style.setProperty("--rotate", `${randomInt(-24, 24)}deg`);
    flyer.style.animationDelay = `${Math.min(index * 35, 220)}ms`;
    dom.nameEffectLayer.appendChild(flyer);

    window.setTimeout(() => {
      flyer.remove();
    }, 2700 + Math.min(index * 55, 420));
  });
}

function clearNameEffects() {
  if (dom.nameEffectLayer) {
    dom.nameEffectLayer.innerHTML = "";
  }
}

function reasonLabel(reason) {
  if (reason === "duplicate") {
    return "중복 탈락";
  }
  if (reason === "unique") {
    return "후보 탈락";
  }
  return "미응찰";
}

function appendBoardTimeline(label, detail) {
  if (!dom.timeline) {
    return;
  }

  const empty = dom.timeline.querySelector(".timeline-empty");
  if (empty) {
    empty.remove();
  }

  const item = document.createElement("li");
  item.innerHTML = `
    <div class="timeline-top">
      <span class="timeline-number">${escapeHtml(label)}</span>
      <span class="timeline-badge pass">보드</span>
    </div>
    <div class="timeline-people">${escapeHtml(detail)}</div>
  `;
  dom.timeline.prepend(item);
}

function range(start, end) {
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function nearbyNumbers(center) {
  const numbers = [];
  for (let offset = 1; numbers.length < FINAL_SURVIVOR_COUNT - 1 && offset < state.boardMax; offset += 1) {
    const lower = center - offset;
    const higher = center + offset;

    if (lower >= BOARD_MIN) {
      numbers.push(lower);
    }
    if (numbers.length >= FINAL_SURVIVOR_COUNT - 1) {
      break;
    }
    if (higher <= state.boardMax) {
      numbers.push(higher);
    }
  }
  return numbers;
}

function shuffle(values) {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function clampNumber(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function createAudioController() {
  let context = null;
  let master = null;
  let bgm = null;
  let finalStep = 0;

  function canUseAudio() {
    return typeof window !== "undefined" && Boolean(window.AudioContext || window.webkitAudioContext);
  }

  function ensureContext() {
    if (!canUseAudio()) {
      return null;
    }
    if (!context) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      context = new AudioContextClass();
      master = context.createGain();
      master.gain.value = 0.58;

      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -12;
      limiter.knee.value = 18;
      limiter.ratio.value = 8;
      limiter.attack.value = 0.004;
      limiter.release.value = 0.18;

      master.connect(limiter);
      limiter.connect(context.destination);
    }
    return context;
  }

  function isReady() {
    return state.soundEnabled && context && context.state === "running" && master;
  }

  async function unlock() {
    try {
      if (!state.soundEnabled) {
        return false;
      }
      const audioContext = ensureContext();
      if (!audioContext) {
        return false;
      }
      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }
      return audioContext.state === "running";
    } catch (error) {
      return false;
    }
  }

  function createGain(destination, volume, startAt, attack = 0.01, releaseAt = null, release = 0.12) {
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), startAt + attack);
    if (releaseAt !== null) {
      gain.gain.setTargetAtTime(0.0001, releaseAt, release);
    }
    gain.connect(destination || master);
    return gain;
  }

  function playTone(frequency, duration, options = {}) {
    if (!isReady()) {
      return;
    }
    const startAt = context.currentTime + (options.delay || 0);
    const oscillator = context.createOscillator();
    const gain = createGain(
      options.destination,
      options.volume ?? 0.18,
      startAt,
      options.attack ?? 0.008,
      startAt + Math.max(0.012, duration - (options.releaseTail ?? 0.04)),
      options.release ?? 0.06,
    );

    oscillator.type = options.type || "sine";
    oscillator.frequency.setValueAtTime(frequency, startAt);
    if (options.endFrequency) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, options.endFrequency), startAt + duration);
    }
    oscillator.connect(gain);
    oscillator.start(startAt);
    oscillator.stop(startAt + duration + 0.08);
  }

  function playNoise(duration, options = {}) {
    if (!isReady()) {
      return;
    }

    const startAt = context.currentTime + (options.delay || 0);
    const sampleRate = context.sampleRate;
    const buffer = context.createBuffer(1, Math.max(1, Math.floor(sampleRate * duration)), sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) {
      data[index] = (Math.random() * 2 - 1) * (1 - index / data.length);
    }

    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = createGain(
      options.destination,
      options.volume ?? 0.12,
      startAt,
      options.attack ?? 0.002,
      startAt + duration * 0.46,
      options.release ?? 0.08,
    );

    filter.type = options.filterType || "highpass";
    filter.frequency.value = options.frequency || 900;
    filter.Q.value = options.q || 1.4;
    source.buffer = buffer;
    source.connect(filter);
    filter.connect(gain);
    source.start(startAt);
    source.stop(startAt + duration + 0.04);
  }

  function stopBgm(fade = 0.22) {
    if (!bgm || !context) {
      return;
    }

    const currentBgm = bgm;
    bgm = null;
    currentBgm.timers.forEach((timer) => window.clearInterval(timer));
    currentBgm.output.gain.cancelScheduledValues(context.currentTime);
    currentBgm.output.gain.setTargetAtTime(0.0001, context.currentTime, fade);
    currentBgm.nodes.forEach((node) => {
      try {
        node.stop(context.currentTime + fade + 0.18);
      } catch (error) {
        // Node may already be stopped.
      }
    });
  }

  function startBgm(type) {
    if (!isReady()) {
      return;
    }
    if (bgm?.type === type) {
      return;
    }

    stopBgm(0.12);
    const output = context.createGain();
    const nodes = [];
    const timers = [];
    const startedAt = context.currentTime;
    output.gain.setValueAtTime(0.0001, startedAt);
    output.gain.exponentialRampToValueAtTime(type === "final" ? 0.3 : 0.18, startedAt + 0.6);
    output.connect(master);

    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = type === "final" ? 760 : 520;
    filter.Q.value = type === "final" ? 4.2 : 2.2;
    filter.connect(output);
    nodes.push(filter);

    const droneFrequencies = type === "final" ? [55, 82.41, 110] : [55, 73.42, 98];
    droneFrequencies.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = index === 0 ? "sawtooth" : "triangle";
      oscillator.frequency.value = frequency;
      gain.gain.value = type === "final" ? 0.035 : 0.024;
      oscillator.connect(gain);
      gain.connect(filter);
      oscillator.start();
      nodes.push(oscillator, gain);
    });

    bgm = { type, output, nodes, timers };

    if (type === "idle") {
      const notes = [146.83, 164.81, 196, 185];
      let step = 0;
      timers.push(window.setInterval(() => {
        if (!bgm || bgm.type !== "idle") {
          return;
        }
        playTone(notes[step % notes.length], 1.15, {
          destination: output,
          volume: 0.08,
          type: "sine",
          attack: 0.05,
          release: 0.18,
        });
        playTone(notes[(step + 2) % notes.length] / 2, 1.6, {
          destination: output,
          volume: 0.04,
          type: "triangle",
          attack: 0.08,
          release: 0.22,
        });
        step += 1;
      }, 2600));
    } else {
      finalStep = 0;
      const notes = [196, 207.65, 220, 233.08, 246.94, 261.63, 277.18, 293.66];
      timers.push(window.setInterval(() => {
        if (!bgm || bgm.type !== "final") {
          return;
        }
        const note = notes[finalStep % notes.length];
        playTone(note, 0.22, {
          destination: output,
          volume: 0.08,
          type: "square",
          attack: 0.004,
          release: 0.05,
        });
        playNoise(0.05, {
          destination: output,
          volume: 0.035,
          frequency: 2200,
        });
        finalStep += 1;
      }, 520));
    }
  }

  return {
    isUnlocked() {
      return Boolean(context && context.state === "running");
    },
    unlock,
    playIdleBgm() {
      startBgm("idle");
    },
    playFinalBgm() {
      startBgm("final");
    },
    stopBgm,
    stopAll() {
      stopBgm(0.08);
    },
    playCountdown(step) {
      if (!isReady()) {
        return;
      }
      const base = step === 1 ? 523.25 : 392;
      playTone(base, 0.18, {
        volume: 0.2,
        type: "square",
        endFrequency: base * 0.82,
      });
      playTone(92, 0.32, {
        volume: 0.24,
        type: "sine",
        endFrequency: 48,
        attack: 0.002,
        release: 0.09,
      });
    },
    playBoxBreak(number) {
      if (!isReady()) {
        return;
      }
      const pitch = 72 + (number % 18) * 6;
      playNoise(0.16, {
        volume: 0.075,
        frequency: 1200 + (number % 9) * 140,
        q: 2.4,
      });
      playTone(pitch, 0.12, {
        volume: 0.055,
        type: "sawtooth",
        endFrequency: Math.max(34, pitch * 0.42),
        attack: 0.002,
        release: 0.04,
      });
    },
    playNameRelease(count) {
      if (!isReady()) {
        return;
      }
      const repeats = Math.min(5, Math.max(1, count));
      for (let index = 0; index < repeats; index += 1) {
        const delay = index * 0.045;
        playTone(330 + index * 42, 0.34, {
          delay,
          volume: 0.07,
          type: "triangle",
          endFrequency: 560 + index * 52,
          attack: 0.006,
          release: 0.09,
        });
      }
      playNoise(0.2, {
        delay: 0.02,
        volume: 0.045,
        frequency: 2600,
        q: 0.8,
      });
    },
    playFinalCue() {
      if (!isReady()) {
        return;
      }
      playTone(146.83, 0.52, {
        volume: 0.22,
        type: "sawtooth",
        endFrequency: 220,
        release: 0.12,
      });
      playNoise(0.28, {
        volume: 0.08,
        frequency: 1800,
      });
    },
    playGo() {
      if (!isReady()) {
        return;
      }
      playTone(98, 0.36, {
        volume: 0.26,
        type: "sawtooth",
        endFrequency: 55,
        attack: 0.002,
      });
      playNoise(0.18, {
        volume: 0.11,
        frequency: 1500,
      });
    },
    playWin() {
      if (!isReady()) {
        return;
      }
      stopBgm(0.05);
      [261.63, 329.63, 392, 523.25, 659.25].forEach((frequency, index) => {
        playTone(frequency, 0.46, {
          delay: index * 0.13,
          volume: index === 4 ? 0.22 : 0.16,
          type: index === 4 ? "triangle" : "sine",
          attack: 0.006,
          release: 0.12,
        });
      });
      playNoise(0.42, {
        delay: 0.18,
        volume: 0.13,
        filterType: "bandpass",
        frequency: 3200,
        q: 0.9,
      });
    },
  };
}

async function startAuction() {
  if (state.running || !state.winner) {
    return;
  }

  cancelRun();
  await audio.unlock();
  audio.stopBgm(0.08);
  state.running = true;
  const token = state.runToken;
  dom.startButton.disabled = true;
  dom.fileInput.disabled = true;
  setBoardSizeControlsDisabled(true);
  dom.goButton.hidden = true;
  setStatus("경매 진행", "live");
  clearTimeline();
  clearWinner();
  resetBoardVisuals();
  setBoardProgress(state.boardMax);
  dom.stageTitle.textContent = "보드 준비";
  dom.gameSubtitle.textContent = state.mode === "min" ? "최소 숫자 경매 게임" : "최대 숫자 경매 게임";
  dom.stageState.textContent = "COUNTDOWN";
  dom.currentNumber.textContent = formatNumber(state.boardMax);
  dom.verdict.textContent = `1부터 ${formatNumber(state.boardMax)}까지 숫자를 봉인했습니다`;
  dom.verdict.className = "verdict";
  renderParticipants([]);

  for (const number of [3, 2, 1]) {
    if (token !== state.runToken) {
      return;
    }
    dom.countdown.hidden = false;
    dom.countdown.textContent = String(number);
    dom.countdown.classList.remove("pulse");
    void dom.countdown.offsetWidth;
    dom.countdown.classList.add("pulse");
    audio.playCountdown(number);
    await wait(780);
  }

  dom.countdown.hidden = true;
  dom.stageState.textContent = "BREAKING";
  dom.stageTitle.textContent = "숫자 파괴";
  dom.currentNumber.textContent = formatNumber(state.boardMax);
  dom.verdict.textContent = "중복, 미응찰, 탈락 후보 숫자를 무작위로 제거합니다";
  dom.verdict.className = "verdict";

  await eliminateNumbers(state.preGoEliminations, token, {
    minBatch: 3,
    maxBatch: 7,
    breakMs: 300,
    pauseMs: 230,
  });

  if (token !== state.runToken) {
    return;
  }

  markFinalTen();
  audio.playFinalCue();
  audio.playFinalBgm();
  appendBoardTimeline("FINAL 10", `${FINAL_SURVIVOR_COUNT}개 숫자만 남았습니다`);
  dom.stageState.textContent = "FINAL 10";
  dom.stageTitle.textContent = "10개 숫자 생존";
  dom.currentNumber.textContent = String(FINAL_SURVIVOR_COUNT);
  dom.verdict.textContent = "GO 버튼을 누르면 마지막 숫자만 남깁니다";
  dom.verdict.className = "verdict pass";
  dom.goButton.hidden = false;
  state.pausedForGo = true;

  const shouldContinue = await waitForGo(token);
  if (!shouldContinue || token !== state.runToken) {
    return;
  }

  dom.stageState.textContent = "FINAL";
  dom.stageTitle.textContent = "최종 파괴";
  dom.verdict.textContent = "마지막까지 살아남을 숫자를 확인합니다";
  dom.verdict.className = "verdict";
  await eliminateNumbers(state.postGoEliminations, token, {
    minBatch: 1,
    maxBatch: 2,
    breakMs: 420,
    pauseMs: 420,
  });

  if (token !== state.runToken) {
    return;
  }

  revealWinnerOnBoard();
  finishAuction();
}

async function eliminateNumbers(numbers, token, options) {
  let index = 0;
  while (index < numbers.length) {
    if (token !== state.runToken) {
      return;
    }

    const batchSize = randomInt(options.minBatch, options.maxBatch);
    const batch = numbers.slice(index, index + batchSize);
    batch.forEach((number) => beginBreakNumber(number));
    dom.currentNumber.textContent = formatNumber(Math.max(0, state.boardRemaining - batch.length));
    dom.currentNumber.classList.remove("flash");
    void dom.currentNumber.offsetWidth;
    dom.currentNumber.classList.add("flash");
    await wait(options.breakMs);

    batch.forEach((number) => finishBreakNumber(number));
    state.boardRemaining -= batch.length;
    setBoardProgress(state.boardRemaining);
    index += batch.length;
    await wait(options.pauseMs);
  }
}

function waitForGo(token) {
  return new Promise((resolve) => {
    state.goResolver = (shouldContinue) => {
      if (token !== state.runToken) {
        resolve(false);
        return;
      }
      resolve(Boolean(shouldContinue));
    };
  });
}

function continueFinalReveal() {
  if (!state.running || !state.pausedForGo || !state.goResolver) {
    return;
  }
  audio.playGo();
  state.pausedForGo = false;
  dom.goButton.hidden = true;
  const resolver = state.goResolver;
  state.goResolver = null;
  resolver(true);
}

function finishAuction() {
  state.running = false;
  dom.fileInput.disabled = false;
  setBoardSizeControlsDisabled(false);
  dom.startButton.disabled = false;
  setStatus("낙찰 완료", "done");
  dom.stageState.textContent = "COMPLETE";
  burstConfetti();
}

function resetAuction() {
  cancelRun();
  state.entries = [];
  state.invalidRows = [];
  state.groups = [];
  state.winner = null;
  state.sequence = [];
  state.finalTen = [];
  state.preGoEliminations = [];
  state.postGoEliminations = [];
  state.boardRemaining = state.boardMax;
  state.sourceRows = [];
  state.visualNumbers = ["07", "13", "21", "34", "55", "89"];
  dom.fileInput.value = "";
  dom.fileInput.disabled = false;
  setBoardSizeControlsDisabled(false);
  dom.fileName.textContent = "엑셀 파일 업로드";
  dom.fileMeta.textContent = "응답일시, 참여자명, 경매번호 컬럼 필요";
  setError("");
  renderAll();
}

function cancelRun() {
  state.runToken += 1;
  state.running = false;
  state.timers.forEach((timer) => clearTimeout(timer));
  state.timers = [];
  audio.stopBgm(0.08);
  dom.countdown.hidden = true;
  dom.fileInput.disabled = false;
  setBoardSizeControlsDisabled(false);
  dom.goButton.hidden = true;
  clearNameEffects();
  state.pausedForGo = false;
  if (state.goResolver) {
    const resolver = state.goResolver;
    state.goResolver = null;
    resolver(false);
  }
  dom.participantList.classList.remove("duplicate-hit");
}

function wait(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    state.timers.push(timer);
  });
}

function renderAll() {
  dom.modeButtons.forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.mode === state.mode));
  });
  updateBoardSizeControls();
  renderSummary();
  renderStageIdle();
}

function updateBoardSizeControls() {
  dom.boardSizeInput.min = String(MIN_BOARD_MAX);
  dom.boardSizeInput.max = String(MAX_BOARD_MAX);
  dom.boardSizeInput.value = String(state.boardMax);
  dom.boardSizeButtons.forEach((button) => {
    button.setAttribute("aria-pressed", String(Number(button.dataset.boardSize) === state.boardMax));
  });
}

function setBoardSizeControlsDisabled(disabled) {
  dom.boardSizeInput.disabled = disabled;
  dom.boardSizeButtons.forEach((button) => {
    button.disabled = disabled;
  });
}

function renderSummary() {
  const participantCount = new Set(state.entries.map((entry) => entry.name)).size;
  const uniqueCount = state.groups.filter((group) => group.entries.length === 1).length;
  const duplicateCount = state.groups.filter((group) => group.entries.length > 1).length;
  const values = [state.entries.length, participantCount, uniqueCount, duplicateCount];

  Array.from(dom.summaryStats.querySelectorAll("strong")).forEach((node, index) => {
    node.textContent = formatNumber(values[index] || 0);
  });

  dom.startButton.disabled = state.running || !state.winner;
}

function renderStageIdle() {
  if (state.running) {
    return;
  }

  clearTimeline();
  clearWinner();
  resetBoardVisuals();
  setBoardProgress(state.boardMax);
  renderParticipants([]);

  if (state.entries.length === 0) {
    audio.stopBgm(0.08);
    setStatus("파일 대기", "");
    dom.gameSubtitle.textContent = "파일을 올리면 경매판이 열립니다";
    dom.stageTitle.textContent = "대기 중";
    dom.stageState.textContent = "READY";
    dom.currentNumber.textContent = formatNumber(state.boardMax);
    dom.verdict.textContent = "입찰 파일을 기다리는 중";
    dom.verdict.className = "verdict";
    dom.scanDirection.textContent = "스캔 없음";
    return;
  }

  audio.playIdleBgm();
  dom.gameSubtitle.textContent = state.mode === "min" ? "최소 숫자 경매 게임" : "최대 숫자 경매 게임";
  dom.stageTitle.textContent = state.winner ? "경매 준비 완료" : "낙찰자 없음";
  dom.stageState.textContent = state.winner ? "ARMED" : "NO WINNER";
  dom.currentNumber.textContent = formatNumber(state.boardMax);
  dom.verdict.textContent = state.winner
    ? `${boardRangeText()} 보드를 파괴해 최종 숫자를 찾습니다`
    : "겹치지 않는 숫자가 없어 우승자를 정할 수 없습니다";
  dom.verdict.className = state.winner ? "verdict pass" : "verdict out";
  dom.scanDirection.textContent =
    state.mode === "min" ? "최저 단독 숫자" : "최고 단독 숫자";
}

function clearTimeline() {
  if (!dom.timeline) {
    return;
  }

  dom.timeline.innerHTML = '<li class="timeline-empty">아직 공개된 숫자가 없습니다.</li>';
}

function appendTimeline(group, label, badgeClass, order) {
  if (!dom.timeline) {
    return;
  }

  const empty = dom.timeline.querySelector(".timeline-empty");
  if (empty) {
    empty.remove();
  }

  const item = document.createElement("li");
  const names = group.entries.map((entry) => entry.name).join(", ");
  const times = group.entries
    .map((entry) => entry.submittedAt)
    .filter(Boolean)
    .slice(0, 2)
    .join(" · ");

  item.innerHTML = `
    <div class="timeline-top">
      <span class="timeline-number">${formatNumber(group.number)}</span>
      <span class="timeline-badge ${badgeClass}">${label}</span>
    </div>
    <div class="timeline-people">${escapeHtml(names)} · ${group.entries.length}명</div>
    ${times ? `<span class="timeline-time">${escapeHtml(times)}</span>` : ""}
  `;
  item.setAttribute("aria-label", `${order}번째 공개 숫자 ${group.number}`);
  dom.timeline.prepend(item);
}

function renderParticipants(entries) {
  dom.participantList.classList.remove("duplicate-hit");

  if (entries.length === 0) {
    dom.participantList.innerHTML = '<span class="participant-empty">공개된 참여자가 없습니다</span>';
    return;
  }

  const visibleEntries = entries.slice(0, 10);
  dom.participantList.innerHTML = visibleEntries
    .map((entry) => `<span class="participant-badge">${escapeHtml(entry.name)}</span>`)
    .join("");

  if (entries.length > visibleEntries.length) {
    const rest = document.createElement("span");
    rest.className = "participant-badge";
    rest.textContent = `+${entries.length - visibleEntries.length}명`;
    dom.participantList.appendChild(rest);
  }
}

function showWinner(group) {
  const [winner] = group.entries;
  dom.winnerPanel.hidden = false;
  dom.winnerNumber.textContent = formatNumber(group.number);
  dom.winnerName.textContent = winner.name;
  dom.winnerDetail.textContent = state.mode === "min"
    ? "겹치지 않는 가장 낮은 숫자"
    : "겹치지 않는 가장 높은 숫자";
}

function clearWinner() {
  dom.winnerPanel.hidden = true;
  dom.winnerNumber.textContent = "--";
  dom.winnerName.textContent = "--";
  dom.winnerDetail.textContent = "--";
}

function setProgress(current, total) {
  const percent = total > 0 ? Math.round((current / total) * 100) : 0;
  dom.progressFill.style.width = `${percent}%`;
  dom.progressLabel.textContent = `${current} / ${total}`;
}

function setBoardProgress(remaining) {
  const boundedRemaining = Math.max(0, Math.min(state.boardMax, remaining));
  const eliminated = state.boardMax - boundedRemaining;
  const percent = Math.round((eliminated / (state.boardMax - 1)) * 100);
  dom.progressFill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  dom.progressLabel.textContent = `남은 ${boundedRemaining} / ${state.boardMax}`;
}

function setStatus(text, className) {
  dom.statusPill.textContent = text;
  dom.statusPill.className = `status-pill ${className || ""}`.trim();
}

function setError(message) {
  dom.errorBox.hidden = !message;
  dom.errorBox.textContent = message;
}

function burstConfetti() {
  dom.confettiLayer.innerHTML = "";
  const colors = ["#ffb83d", "#39d4ff", "#55d68b", "#ff5555", "#f5f1e8"];
  for (let index = 0; index < 80; index += 1) {
    const piece = document.createElement("span");
    piece.className = "confetti-piece";
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = colors[index % colors.length];
    piece.style.animationDelay = `${Math.random() * 220}ms`;
    piece.style.setProperty("--shift-x", `${Math.random() * 220 - 110}px`);
    piece.style.setProperty("--spin", `${Math.random() * 540 - 270}deg`);
    dom.confettiLayer.appendChild(piece);
  }

  setTimeout(() => {
    dom.confettiLayer.innerHTML = "";
  }, 1600);
}

function startArenaCanvas() {
  const canvas = dom.canvas;
  const context = canvas.getContext("2d");
  let width = 0;
  let height = 0;
  let pixelRatio = 1;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, Math.floor(rect.width));
    height = Math.max(1, Math.floor(rect.height));
    canvas.width = Math.floor(width * pixelRatio);
    canvas.height = Math.floor(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  }

  function draw(timestamp) {
    context.clearRect(0, 0, width, height);
    context.fillStyle = "#050608";
    context.fillRect(0, 0, width, height);

    drawGrid(context, width, height, timestamp);
    drawScanBeam(context, width, height, timestamp);
    drawSignalBars(context, width, height, timestamp);
    drawFloatingNumbers(context, width, height, timestamp);

    requestAnimationFrame(draw);
  }

  resize();
  window.addEventListener("resize", resize);
  requestAnimationFrame(draw);
}

function drawGrid(context, width, height, timestamp) {
  const drift = (timestamp * 0.018) % 44;
  context.lineWidth = 1;
  context.strokeStyle = "rgba(57, 212, 255, 0.12)";

  for (let x = -44 + drift; x < width + 44; x += 44) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, height);
    context.stroke();
  }

  context.strokeStyle = "rgba(255, 184, 61, 0.10)";
  for (let y = 0; y < height; y += 42) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }
}

function drawScanBeam(context, width, height, timestamp) {
  const x = ((timestamp * 0.11) % (width + 180)) - 90;
  const gradient = context.createLinearGradient(x - 70, 0, x + 70, 0);
  gradient.addColorStop(0, "rgba(57, 212, 255, 0)");
  gradient.addColorStop(0.5, "rgba(57, 212, 255, 0.2)");
  gradient.addColorStop(1, "rgba(255, 184, 61, 0)");
  context.fillStyle = gradient;
  context.fillRect(x - 70, 0, 140, height);

  context.strokeStyle = "rgba(255, 184, 61, 0.44)";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(x, 0);
  context.lineTo(x, height);
  context.stroke();
}

function drawSignalBars(context, width, height, timestamp) {
  const bars = 18;
  const gap = 8;
  const barWidth = Math.max(8, (width - gap * (bars - 1)) / bars);
  const baseline = height - 48;

  for (let index = 0; index < bars; index += 1) {
    const seed = Math.sin(index * 1.7 + timestamp * 0.004);
    const barHeight = 34 + Math.abs(seed) * 110;
    context.fillStyle = index % 3 === 0 ? "rgba(255, 184, 61, 0.22)" : "rgba(57, 212, 255, 0.18)";
    context.fillRect(index * (barWidth + gap), baseline - barHeight, barWidth, barHeight);
  }
}

function drawFloatingNumbers(context, width, height, timestamp) {
  const numbers = state.visualNumbers.length > 0 ? state.visualNumbers : ["07", "13", "21", "34", "55", "89"];
  context.font = "800 20px Segoe UI, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";

  for (let index = 0; index < 32; index += 1) {
    const baseX = (index * 97) % Math.max(width, 1);
    const baseY = (index * 61) % Math.max(height, 1);
    const x = (baseX + timestamp * (0.012 + (index % 5) * 0.004)) % Math.max(width, 1);
    const y = baseY + Math.sin(timestamp * 0.002 + index) * 18;
    context.fillStyle = index % 4 === 0 ? "rgba(255, 184, 61, 0.28)" : "rgba(245, 241, 232, 0.18)";
    context.fillText(numbers[index % numbers.length], x, y);
  }
}

function formatNumber(value) {
  return new Intl.NumberFormat("ko-KR").format(value);
}

function boardRangeText() {
  return `${formatNumber(BOARD_MIN)}~${formatNumber(state.boardMax)}`;
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function decodeUtf8(bytes) {
  return new TextDecoder("utf-8").decode(bytes);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
