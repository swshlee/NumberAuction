const fs = require("fs");
const zlib = require("zlib");

const participantCount = Number(process.argv[2] || 150);
const outputPath = "sample-bids.xlsx";

function createSeededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

function crc32(buffer) {
  const table = crc32.table || (crc32.table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return c >>> 0;
  }));

  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUInt16(buffer, offset, value) {
  buffer.writeUInt16LE(value, offset);
}

function writeUInt32(buffer, offset, value) {
  buffer.writeUInt32LE(value >>> 0, offset);
}

function makeXlsx(files) {
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBytes = Buffer.from(name, "utf8");
    const data = Buffer.from(content, "utf8");
    const compressed = zlib.deflateRawSync(data);
    const checksum = crc32(data);
    const local = Buffer.alloc(30 + nameBytes.length);

    writeUInt32(local, 0, 0x04034b50);
    writeUInt16(local, 4, 20);
    writeUInt16(local, 6, 0x0800);
    writeUInt16(local, 8, 8);
    writeUInt32(local, 14, checksum);
    writeUInt32(local, 18, compressed.length);
    writeUInt32(local, 22, data.length);
    writeUInt16(local, 26, nameBytes.length);
    nameBytes.copy(local, 30);

    const centralHeader = Buffer.alloc(46 + nameBytes.length);
    writeUInt32(centralHeader, 0, 0x02014b50);
    writeUInt16(centralHeader, 4, 20);
    writeUInt16(centralHeader, 6, 20);
    writeUInt16(centralHeader, 8, 0x0800);
    writeUInt16(centralHeader, 10, 8);
    writeUInt32(centralHeader, 16, checksum);
    writeUInt32(centralHeader, 20, compressed.length);
    writeUInt32(centralHeader, 24, data.length);
    writeUInt16(centralHeader, 28, nameBytes.length);
    writeUInt32(centralHeader, 42, offset);
    nameBytes.copy(centralHeader, 46);

    chunks.push(local, compressed);
    central.push(centralHeader);
    offset += local.length + compressed.length;
  }

  const centralOffset = offset;
  const centralBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  writeUInt32(end, 0, 0x06054b50);
  writeUInt16(end, 8, central.length);
  writeUInt16(end, 10, central.length);
  writeUInt32(end, 12, centralBytes.length);
  writeUInt32(end, 16, centralOffset);

  return Buffer.concat([...chunks, centralBytes, end]);
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function columnName(index) {
  let name = "";
  let number = index + 1;
  while (number > 0) {
    const remainder = (number - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    number = Math.floor((number - 1) / 26);
  }
  return name;
}

function rowToXml(row, rowIndex) {
  const rowNumber = rowIndex + 1;
  const cells = row.map((value, columnIndex) => {
    const ref = `${columnName(columnIndex)}${rowNumber}`;
    if (typeof value === "number") {
      return `<c r="${ref}"><v>${value}</v></c>`;
    }
    return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`;
  }).join("");
  return `<row r="${rowNumber}">${cells}</row>`;
}

const random = createSeededRandom(Date.now());
const rows = [["응답일시", "참여자명", "경매번호"]];

for (let index = 1; index <= participantCount; index += 1) {
  const minute = String((index - 1) % 60).padStart(2, "0");
  rows.push([
    `2026-05-18 10:${minute}`,
    `참여자${String(index).padStart(3, "0")}`,
    Math.floor(random() * 100) + 1,
  ]);
}

const rowXml = rows.map(rowToXml).join("");
const files = {
  "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
  "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Bids" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`,
};

fs.writeFileSync(outputPath, makeXlsx(files));
console.log(`${outputPath} created with ${participantCount} participants.`);
