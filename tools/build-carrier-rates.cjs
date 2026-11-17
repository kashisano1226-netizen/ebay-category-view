const fs = require('node:fs');
const path = require('node:path');

const [fedexSource, dhlSource, output] = process.argv.slice(2);
if (!fedexSource || !dhlSource || !output) {
  throw new Error('usage: node tools/build-carrier-rates.cjs <FedEx.md> <DHL.md> <output.json>');
}

function markdownTables(sourcePath, startLine, endLine) {
  const lines = fs.readFileSync(sourcePath, 'utf8').split(/\r?\n/).slice(startLine - 1, endLine);
  const tables = [];
  for (let index = 1; index < lines.length; index += 1) {
    if (!/^\|---:/.test(lines[index])) continue;
    const headings = lines[index - 1].split('|').slice(1, -1).map(value => value.trim());
    const rows = [];
    index += 1;
    while (index < lines.length && /^\|/.test(lines[index])) {
      const values = lines[index].split('|').slice(1, -1).map(value => value.trim().replaceAll(',', ''));
      rows.push({
        weight: Number(values[0]),
        ...Object.fromEntries(headings.slice(1).map((heading, column) => [heading, Number(values[column + 1])]))
      });
      index += 1;
    }
    tables.push(rows);
  }
  return tables;
}

function uniqueWeights(rows) {
  return rows.filter((row, index) => rows.findIndex(candidate => candidate.weight === row.weight) === index);
}

function bands(rows, column) {
  return rows.map(row => ({ maxKg: row.weight, yen: row[column] }));
}

const fedexIcp = uniqueWeights(markdownTables(fedexSource, 1171, 1700).flat());
const fedexPriorityTables = markdownTables(fedexSource, 1701, 2328);
const fedexPak = fedexPriorityTables[0];
const fedexIp = uniqueWeights(fedexPriorityTables.slice(1).flat());
const dhlEw = uniqueWeights(markdownTables(dhlSource, 1080, 1797).flat()).filter(row => row.weight <= 68);

if (fedexIcp.length !== 88 || fedexIp.length !== 88 || fedexPak.length !== 5 || dhlEw.length !== 88) {
  throw new Error(`unexpected band count: ICP=${fedexIcp.length}, IP=${fedexIp.length}, Pak=${fedexPak.length}, DHL=${dhlEw.length}`);
}
if (fedexIcp[0].E !== 2082 || fedexIcp[0].F !== 2115 ||
    fedexIp[0].E !== 2331 || fedexIp[0].F !== 2369 ||
    fedexPak[0].E !== 2393 || fedexPak[0].F !== 2427 || dhlEw[0]['Zone 10'] !== 2727) {
  throw new Error('the source tables do not contain the PDF-verified first values');
}

const result = {
  fedex: {
    zone: { default: 'F', options: ['E', 'F'] },
    services: {
      icp: { E: bands(fedexIcp, 'E'), F: bands(fedexIcp, 'F') },
      ip: { E: bands(fedexIp, 'E'), F: bands(fedexIp, 'F') },
      pak: { E: bands(fedexPak, 'E'), F: bands(fedexPak, 'F') }
    },
    divisor: 5000,
    source: 'SpeedPAK_via_FedEx_JP.md / RATE GUIDE of eBay SpeedPAK Japan Ship via FedEx-JP.pdf',
    effective: '2026-10-01',
    _evidence: {
      zone: 'MD 938-1041行、PDF 12ページ。E=USW、F=USE/CA はMD 1205-1210行、PDF 13ページ。本人決定により西部E、東部・中部・その他F、既定F。',
      icp: 'MD 1219-1687行（PDF 13-18ページ）。E/F: 0.5kg=2082/2115円、68kg=58791/64872円。',
      ip: 'MD 1766-2305行（PDF 19-24ページ）。E/F: 0.5kg=2331/2369円、68kg=62512/69174円。',
      pak: 'MD 1754-1762行（PDF 19ページ）。E/F: 0.5kg=2393/2427円、2.5kg=4023/4091円。'
    },
    _verification: '原本PDF 13ページでICP 0.5kg E=2082円/F=2115円、PDF 19ページでIP 0.5kg E=2331円/F=2369円およびPak 0.5kg E=2393円/F=2427円を照合済み。末尾を含むその他の値はMD自動変換表から抽出し、原本PDFとの全件照合は未実施。'
  },
  dhl: {
    zone: 10,
    services: { ew: bands(dhlEw, 'Zone 10') },
    divisor: 5000,
    source: 'SpeedPAK_via_DHL_JP.md / RATE GUIDE of eBay SpeedPAK Japan Ship via DHL-JP.pdf',
    effective: '2026-10-01',
    _evidence: {
      zone: 'MD 979-991行、PDF 11ページでUSがZone 10。',
      ew: 'Express Worldwide・荷物（非書類）、MD 1143-1332行（PDF 12-15ページ）。Zone 10: 0.5kg=2727円、68kg=73749円。'
    },
    _verification: '原本PDF 12ページでExpress Worldwide・荷物（非書類）0.5kgのZone 10=2727円を照合済み。末尾を含むその他の値はMD自動変換表から抽出し、原本PDFとの全件照合は未実施。'
  }
};

fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
console.log(`wrote ${path.resolve(output)}`);
