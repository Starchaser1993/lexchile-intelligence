const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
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
 * Normaliza caracteres para WinAnsi de fuentes estándar PDF sin alterar tildes ni ñ.
 */
function toPdfSafeText(text) {
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

/**
 * Genera un buffer DOCX editable con formato procesal chileno (Times New Roman 12pt, interlineado 1.5).
 */
async function generateDocxBuffer({ title, content }) {
  const blocks = parseForensicLines(content);
  const children = [];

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
 * Envuelve tokens con estilo (normal/negrita) en líneas ajustadas al ancho de página.
 */
function wrapStyledTokens(tokens, maxWidth, fontSize) {
  const lines = [];
  let currentLine = [];
  let currentWidth = 0;

  for (const tok of tokens) {
    const spaceW = tok.font.widthOfTextAtSize(' ', fontSize);
    const wordW = tok.font.widthOfTextAtSize(tok.text, fontSize);

    if (currentLine.length === 0) {
      currentLine.push({ ...tok, width: wordW });
      currentWidth = wordW;
    } else if (currentWidth + spaceW + wordW <= maxWidth) {
      currentLine.push({ ...tok, width: wordW });
      currentWidth += spaceW + wordW;
    } else {
      lines.push(currentLine);
      currentLine = [{ ...tok, width: wordW }];
      currentWidth = wordW;
    }
  }

  if (currentLine.length > 0) {
    lines.push(currentLine);
  }

  return lines;
}

/**
 * Genera un buffer PDF vectorial (pdf-lib, 100% CJS/serverless) con formato procesal chileno.
 */
async function generatePdfBuffer({ title, content }) {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toPdfSafeText(title || 'Escrito Judicial'));
  pdfDoc.setAuthor('LexChile Intelligence');

  const regularFont = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const boldFont = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);

  const pageWidth = 612;  // Letter width (pt)
  const pageHeight = 792; // Letter height (pt)
  const marginTop = 72;
  const marginBottom = 72;
  const marginLeft = 85;
  const marginRight = 72;
  const maxWidth = pageWidth - marginLeft - marginRight;
  const inkColor = rgb(0.07, 0.07, 0.07);
  const footerColor = rgb(0.35, 0.35, 0.35);

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - marginTop;

  const ensureSpace = (neededHeight) => {
    if (cursorY - neededHeight < marginBottom) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      cursorY = pageHeight - marginTop;
    }
  };

  const drawWrappedBlock = (tokens, { fontSize = 11.5, lineHeight = 17.5, align = 'justify' }) => {
    const lines = wrapStyledTokens(tokens, maxWidth, fontSize);
    for (let idx = 0; idx < lines.length; idx++) {
      ensureSpace(lineHeight);
      const line = lines[idx];
      const isLastLine = idx === lines.length - 1;
      const baseSpaceW = regularFont.widthOfTextAtSize(' ', fontSize);
      const totalWordsW = line.reduce((sum, w) => sum + w.width, 0);
      const naturalW = totalWordsW + baseSpaceW * Math.max(0, line.length - 1);

      let drawX = marginLeft;
      let gap = baseSpaceW;

      if (align === 'center') {
        drawX = marginLeft + Math.max(0, (maxWidth - naturalW) / 2);
      } else if (align === 'justify' && !isLastLine && line.length > 1) {
        const extraGap = (maxWidth - totalWordsW) / (line.length - 1);
        // Evita espacios excesivamente estirados en líneas muy cortas
        gap = extraGap <= baseSpaceW * 3.5 ? extraGap : baseSpaceW;
      }

      for (let wIdx = 0; wIdx < line.length; wIdx++) {
        const word = line[wIdx];
        page.drawText(word.text, {
          x: drawX,
          y: cursorY,
          size: fontSize,
          font: word.font,
          color: inkColor
        });
        drawX += word.width + gap;
      }

      cursorY -= lineHeight;
    }
  };

  const makeTokens = (text, font) =>
    toPdfSafeText(text)
      .split(/\s+/)
      .filter(Boolean)
      .map(t => ({ text: t, font }));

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
      cursorY -= 9;
      prevSpacer = false;
    }

    hasPrinted = true;

    if (b.type === 'tribunal') {
      cursorY -= 4;
      drawWrappedBlock(makeTokens(b.text, boldFont), { fontSize: 12, lineHeight: 18, align: 'center' });
      cursorY -= 8;
    } else if (b.type === 'heading') {
      cursorY -= 4;
      drawWrappedBlock(makeTokens(b.text, boldFont), { fontSize: 12, lineHeight: 18, align: 'left' });
      cursorY -= 4;
    } else if (b.type === 'leadin') {
      const tokens = [
        ...makeTokens(b.lead, boldFont),
        ...(b.rest ? makeTokens(b.rest, regularFont) : [])
      ];
      drawWrappedBlock(tokens, { fontSize: 11.5, lineHeight: 17.5, align: 'justify' });
      cursorY -= 4;
    } else {
      drawWrappedBlock(makeTokens(b.text, regularFont), { fontSize: 11.5, lineHeight: 17.5, align: 'justify' });
      cursorY -= 4;
    }
  }

  // Numeración de páginas en el pie de cada hoja
  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  for (let i = 0; i < totalPages; i++) {
    const p = pages[i];
    const label = `Página ${i + 1} de ${totalPages}`;
    const labelW = regularFont.widthOfTextAtSize(label, 9);
    p.drawText(label, {
      x: pageWidth - marginRight - labelW,
      y: 38,
      size: 9,
      font: regularFont,
      color: footerColor
    });
  }

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

module.exports = {
  sanitizeFilename,
  generateDocxBuffer,
  generatePdfBuffer
};
