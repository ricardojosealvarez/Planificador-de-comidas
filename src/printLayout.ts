export type PrintLayout = 'landscape' | 'portrait';

export function buildPrintableHtml(title: string, bodyHtml: string, layout: PrintLayout): string {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  @page { margin: 6mm; size: A4 ${layout}; }
  * { box-sizing: border-box; }
  html, body { background: #ffffff !important; color: #111827 !important; margin: 0; padding: 0; }
  .print-export {
    --print-cell-padding: 1.35mm;
    --print-font-size: 9.2pt;
    --print-subtitle-size: 10pt;
    --print-title-size: 16pt;
    color: #111827;
    display: block !important;
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    overflow: hidden;
    page-break-after: avoid;
    page-break-inside: avoid;
  }
  .print-export--landscape { height: 190mm; width: 285mm; }
  .print-export--portrait {
    --print-cell-padding: 1.1mm;
    --print-font-size: 8.5pt;
    height: 285mm;
    width: 198mm;
  }
  .print-export h1 { font-size: var(--print-title-size); line-height: 1.1; margin: 0 0 2mm; }
  .print-export > p { color: #4b5563; font-size: var(--print-subtitle-size); line-height: 1.15; margin: 0 0 3mm; }
  .print-export table { border-collapse: collapse; table-layout: fixed; }
  .print-export th, .print-export td {
    border: 1px solid #9ca3af;
    font-size: var(--print-font-size);
    line-height: 1.12;
    overflow-wrap: anywhere;
    padding: var(--print-cell-padding);
    text-align: left;
    vertical-align: top;
    white-space: pre-line;
    word-break: normal;
  }
  .print-export thead th,
  .print-export .print-light-meals > h2 {
    background: #1f4e78 !important;
    color: #ffffff !important;
    font-weight: 800 !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .print-export tbody th {
    background: #f3f4f6 !important;
    text-transform: capitalize;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .print-export tbody th span {
    color: #4b5563 !important;
    display: block;
    font-size: 8.2pt;
    font-weight: 600;
    margin-top: 1mm;
  }
  .print-export--landscape .print-landscape-table { height: 170mm; width: 285mm; }
  .print-export--landscape.has-notes .print-landscape-table { height: 156mm; }
  .print-export--landscape .print-day-column,
  .print-export--landscape .print-day-header,
  .print-export--landscape tbody th { width: 20mm; }
  .print-export--landscape .print-light-meal-column,
  .print-export--landscape .print-light-meal-header { width: 48.5mm; }
  .print-export--landscape .print-aperitif-column,
  .print-export--landscape .print-aperitif-header { width: 46mm; }
  .print-export--landscape .print-main-meal-column,
  .print-export--landscape .print-main-meal-header { width: 60.6mm; }
  .print-export--portrait .print-light-meals {
    border: 1px solid #9ca3af;
    margin-bottom: 3mm;
    min-height: 68mm;
  }
  .print-export--portrait .print-light-meals > h2 {
    font-size: calc(var(--print-font-size) + 1pt);
    letter-spacing: 0.02em;
    line-height: 1.15;
    margin: 0;
    padding: 1.25mm 2mm;
    text-align: center;
  }
  .print-export--portrait .print-light-meals-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .print-export--portrait .print-light-meal {
    min-width: 0;
    padding: 1.4mm 1.8mm 1.6mm;
  }
  .print-export--portrait .print-light-meal + .print-light-meal {
    border-left: 1px solid #9ca3af;
  }
  .print-export--portrait .print-light-meal h3 {
    color: #111827;
    font-size: calc(var(--print-font-size) + 0.4pt);
    line-height: 1.15;
    margin: 0 0 1mm;
  }
  .print-export--portrait .print-light-meal ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .print-export--portrait .print-light-meal li {
    border-top: 1px solid #d1d5db;
    display: grid;
    font-size: var(--print-font-size);
    gap: 1mm;
    grid-template-columns: 8mm minmax(0, 1fr);
    line-height: 1.12;
    padding: 0.75mm 0;
  }
  .print-export--portrait .print-light-meal li:first-child { border-top: 0; }
  .print-export--portrait .print-light-meal li strong {
    color: #374151;
    text-transform: capitalize;
  }
  .print-export--portrait .print-light-meal li span {
    overflow-wrap: anywhere;
    white-space: pre-line;
  }
  .print-export--portrait .print-main-meals-table { height: 170mm; width: 198mm; }
  .print-export--portrait.has-notes .print-main-meals-table { height: 156mm; }
  .print-export--portrait .print-portrait-day-column,
  .print-export--portrait .print-main-meals-table tbody th { width: 28mm; }
  .print-export--portrait .print-portrait-main-column { width: 85mm; }
  .print-export .print-notes {
    border: 1px solid #9ca3af;
    font-size: var(--print-font-size);
    line-height: 1.18;
    margin-top: 2mm;
    max-height: 12mm;
    overflow: hidden;
    padding: 1.2mm;
    white-space: pre-line;
  }
  .print-export .print-notes strong { font-weight: 800; }
</style>
<script>
  function fitReportToSinglePage() {
    const report = document.querySelector('.print-export');
    if (!report) return;

    let fontSize = report.dataset.printLayout === 'portrait' ? 8.5 : 9.2;
    let padding = report.dataset.printLayout === 'portrait' ? 1.1 : 1.35;
    let titleSize = 16;
    const maxHeight = report.dataset.printLayout === 'portrait' ? 1077 : 718;

    for (let attempt = 0; attempt < 16 && report.scrollHeight > maxHeight; attempt += 1) {
      fontSize = Math.max(7, fontSize - 0.15);
      padding = Math.max(0.65, padding - 0.06);
      titleSize = Math.max(13, titleSize - 0.2);
      report.style.setProperty('--print-font-size', fontSize + 'pt');
      report.style.setProperty('--print-cell-padding', padding + 'mm');
      report.style.setProperty('--print-title-size', titleSize + 'pt');
    }

    if (report.scrollHeight > maxHeight) {
      const scale = Math.max(0.75, maxHeight / report.scrollHeight);
      report.style.transform = 'scale(' + scale + ')';
      report.style.transformOrigin = 'top left';
    }
  }

  window.addEventListener('load', () => {
    fitReportToSinglePage();
    window.setTimeout(() => window.print(), 350);
  });
</script>
</head>
<body>${bodyHtml}</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
