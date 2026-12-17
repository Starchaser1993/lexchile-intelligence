const PDFDocument = require('pdfkit');
const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  Footer,
  PageNumber,
  convertMillimetersToTwip
} = require('docx');

// Prefijos procesales forenses habituales en escritos judiciales chilenos
const LEAD_IN_REGEX = /^(EN LO PRINCIPAL:|(?:PRIMER|SEGUNDO|TERCER|CUARTO|QUINTO|SEXTO|SÉPTIMO|OCTAVO)\s+OTROSÍ:|OTROSÍ:|A\s+(?:US\.|U\.S\.|S\.S\.|V\.S\.|V\.E\.)\s+PIDO:|A\s+US\.\s+RESPETUOSAMENTE\s+PIDO:|SÍRVASE\s+US\.:?)\s*(.*)$/i;
const SECTION_HEADING_REGEX = /^((?:[IVXLCDM]+|\d+)\.\s+[A-ZÁÉÍÓÚÑ0-9\s,.:;\-()]{3,}|SUMILLA:?|POR TANTO,?)$/u;
const TRIBUNAL_LINE_REGEX = /^(S\.?\s*J\.?\s*L\.?|I\.?\s*C\.?|ILTMA\.?\s*CORTE|EXCMA\.?\s*CORTE|SEÑOR\s+JUEZ|TRIBUNAL\s+)/i;

function sanitizeFilename(title, ext) {
  const base = String(title || 'escrito_forense')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 80) || 'escrito_forense';
  return `${base}.${ext}`;
}

/**
 * Clasifica cada línea del escrito para aplicar formato procesal uniforme en PDF y DOCX.
 */
function parseForensicLines(content) {
  const normalized = String(content || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');
  const blocks = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (!line) {
      blocks.push({ type: 'spacer' });
      continue;
    }

    if (line.length <= 105 && TRIBUNAL_LINE_REGEX.test(line)) {
      blocks.push({ type: 'tribunal', text: line });
      continue;
    }

    if (line.length <= 110 && SECTION_HEADING_REGEX.test(line)) {
      blocks.push({ type: 'heading', text: line });
      continue;
    }

    const leadMatch = line.match(LEAD_IN_REGEX);
    if (leadMatch) {
      blocks.push({
        type: 'leadin',
        lead: leadMatch[1].trim(),
        rest: (leadMatch[2] || '').trim()
      });
      continue;
    }

    blocks.push({ type: 'body', text: line });
  }

  return blocks;
}

/**
 * Normaliza caracteres fuera de WinAnsi para fuentes estándar de PDF sin alterar tildes ni ñ.
 */
function toPdfSafeText(text) {
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '—')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u2014\u2022\u2026]/g, '');
}

/**
 * Genera un buffer DOCX editable con formato procesal chileno (Times New Roman 12pt, interlineado 1.5).
 */
async function generateDocxBuffer({ title, content }) {
  const blocks = parseForensicLines(content);
  const children = [];

  // Compacta espaciadores consecutivos para mantener una diagramación limpia
  let prevSpacer = false;
  for (const b of blocks) {
    if (b.type === 'spacer') {
      if (!prevSpacer && children.length > 0) {
        prevSpacer = true;
      }
      continue;
    }
    const extraBefore = prevSpacer ? 160 : 60;
    prevSpacer = false;

    if (b.type === 'tribunal') {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 240, after: 200, line: 360 },
          children: [
            new TextRun({
              text: b.text,
              bold: true,
              font: 'Times New Roman',
              size: 24,
              color: '111111'
            })
          ]
        })
      );
    } else if (b.type === 'heading') {
      children.push(
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: { before: Math.max(extraBefore, 200), after: 100, line: 360 },
          children: [
            new TextRun({
              text: b.text,
              bold: true,
              font: 'Times New Roman',
              size: 24,
              color: '111111'
            })
          ]
        })
      );
    } else if (b.type === 'leadin') {
      const runs = [
        new TextRun({
          text: b.rest ? `${b.lead} ` : b.lead,
          bold: true,
          font: 'Times New Roman',
          size: 24,
          color: '111111'
        })
      ];
      if (b.rest) {
        runs.push(
          new TextRun({
            text: b.rest,
            font: 'Times New Roman',
            size: 24,
            color: '111111'
          })
        );
      }
      children.push(
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          spacing: { before: extraBefore, after: 120, line: 360 },
          children: runs
        })
      );
    } else {
      children.push(
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          spacing: { before: extraBefore, after: 120, line: 360 },
          children: [
            new TextRun({
              text: b.text,
              font: 'Times New Roman',
              size: 24,
              color: '111111'
            })
          ]
        })
      );
    }
  }

  if (children.length === 0) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: '', font: 'Times New Roman', size: 24 })]
      })
    );
  }

  const doc = new Document({
    title: String(title || 'Escrito Judicial'),
    creator: 'LexChile Intelligence',
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: convertMillimetersToTwip(25),
              bottom: convertMillimetersToTwip(25),
              left: convertMillimetersToTwip(30),
              right: convertMillimetersToTwip(25)
            }
          }
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'Página ',
                    font: 'Times New Roman',
                    size: 18,
                    color: '555555'
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: 'Times New Roman',
                    size: 18,
                    color: '555555'
                  }),
                  new TextRun({
                    text: ' de ',
                    font: 'Times New Roman',
                    size: 18,
                    color: '555555'
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    font: 'Times New Roman',
                    size: 18,
                    color: '555555'
                  })
                ]
              })
            ]
          })
        },
        children
      }
    ]
  });

  return Packer.toBuffer(doc);
}

/**
 * Genera un buffer PDF vectorial con formato procesal chileno y paginación automática.
 */
function generatePdfBuffer({ title, content }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      margins: { top: 72, bottom: 72, left: 85, right: 72 },
      bufferPages: true,
      info: {
        Title: toPdfSafeText(title || 'Escrito Judicial'),
        Author: 'LexChile Intelligence'
      }
    });

    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const blocks = parseForensicLines(content);
    let prevSpacer = false;
    let hasPrinted = false;

    for (const b of blocks) {
      if (b.type === 'spacer') {
        if (!prevSpacer && hasPrinted) {
          prevSpacer = true;
        }
        continue;
      }

      if (prevSpacer) {
        doc.moveDown(0.55);
        prevSpacer = false;
      }

      hasPrinted = true;

      if (b.type === 'tribunal') {
        doc.moveDown(0.3);
        doc
          .font('Times-Bold')
          .fontSize(12)
          .fillColor('#111111')
          .text(toPdfSafeText(b.text), { align: 'center', lineGap: 5 });
        doc.moveDown(0.45);
      } else if (b.type === 'heading') {
        doc.moveDown(0.25);
        doc
          .font('Times-Bold')
          .fontSize(12)
          .fillColor('#111111')
          .text(toPdfSafeText(b.text), { align: 'left', lineGap: 5 });
        doc.moveDown(0.2);
      } else if (b.type === 'leadin') {
        doc
          .font('Times-Bold')
          .fontSize(11.5)
          .fillColor('#111111')
          .text(toPdfSafeText(b.rest ? `${b.lead} ` : b.lead), {
            align: 'justify',
            continued: Boolean(b.rest),
            lineGap: 5
          });
        if (b.rest) {
          doc
            .font('Times-Roman')
            .fontSize(11.5)
            .fillColor('#111111')
            .text(toPdfSafeText(b.rest), {
              align: 'justify',
              lineGap: 5
            });
        }
        doc.moveDown(0.25);
      } else {
        doc
          .font('Times-Roman')
          .fontSize(11.5)
          .fillColor('#111111')
          .text(toPdfSafeText(b.text), {
            align: 'justify',
            lineGap: 5
          });
        doc.moveDown(0.25);
      }
    }

    // Numeración de páginas en el pie de cada hoja
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const pageLabel = `Página ${i + 1} de ${range.count}`;
      doc
        .font('Times-Roman')
        .fontSize(9)
        .fillColor('#555555')
        .text(pageLabel, doc.page.margins.left, doc.page.height - 46, {
          width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
          align: 'right',
          lineBreak: false
        });
    }

    doc.end();
  });
}

module.exports = {
  sanitizeFilename,
  generateDocxBuffer,
  generatePdfBuffer
};
