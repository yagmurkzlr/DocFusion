/*
 * DocFusion — Tarayıcı içi dönüştürme motoru
 * Tüm işlemler kullanıcının tarayıcısında yapılır; dosyalar hiçbir sunucuya gönderilmez.
 * Gerekli kütüphaneler ihtiyaç anında CDN'den yüklenir.
 */
(function () {
    "use strict";

    // Tüm kütüphaneler projenin içindeki vendor/ klasöründen yüklenir — internet gerekmez.
    const local = (p) => new URL("vendor/" + p, document.baseURI).href;
    const CDN = {
        pdfjs: local("pdf.min.js"),                       // pdfjs-dist 3.11.174
        pdfjsWorker: local("pdf.worker.min.js"),
        pdflib: local("pdf-lib.min.js"),                  // pdf-lib 1.17.1
        jszip: local("jszip.min.js"),                     // jszip 3.10.1
        docx: local("docx.umd.js"),                       // docx 8.5.0
        xlsx: local("xlsx.full.min.js"),                  // SheetJS 0.18.5
        pptx: local("pptxgen.bundle.js"),                 // pptxgenjs 3.12.0
        tesseract: local("tesseract/tesseract.min.js"),   // tesseract.js 5.1.1
        tesseractWorker: local("tesseract/worker.min.js"),
        tesseractCore: local("tesseract/core"),           // tesseract.js-core 5.1.1 (LSTM)
        tesseractLang: local("tesseract/lang"),           // tur + eng (4.0.0_best_int)
        mammoth: local("mammoth.browser.min.js"),         // mammoth 1.8.0
        docxPreview: local("docx-preview.min.js"),        // docx-preview 0.3.2
        html2canvas: local("html2canvas.min.js")          // html2canvas 1.4.1
    };

    // ------------------------------------------------------------------
    // Kütüphane yükleyici
    // ------------------------------------------------------------------
    function loadScript(url) {
        return new Promise((resolve, reject) => {
            const s = document.createElement("script");
            s.src = url;
            s.async = true;
            s.onload = resolve;
            s.onerror = () => reject(new Error("Gerekli bileşen yüklenemedi. Sayfayı yenileyip tekrar deneyin."));
            document.head.appendChild(s);
        });
    }

    // Bir script yükler, oluşturduğu global değişkeni yakalar ve önceki değeri geri koyar
    // (docx ve docx-preview ikisi de window.docx kullandığı için).
    async function loadGlobal(url, globalName) {
        const had = Object.prototype.hasOwnProperty.call(window, globalName);
        const prev = window[globalName];
        await loadScript(url);
        const value = window[globalName];
        if (had) window[globalName] = prev; else { try { delete window[globalName]; } catch (e) { window[globalName] = undefined; } }
        if (!value) throw new Error("Bileşen başlatılamadı: " + globalName);
        return value;
    }

    const libCache = {};
    function lib(name) {
        if (!libCache[name]) {
            libCache[name] = (async () => {
                switch (name) {
                    case "pdfjs": {
                        await loadScript(CDN.pdfjs);
                        window.pdfjsLib.GlobalWorkerOptions.workerSrc = CDN.pdfjsWorker;
                        return window.pdfjsLib;
                    }
                    case "pdflib": await loadScript(CDN.pdflib); return window.PDFLib;
                    case "jszip": await loadScript(CDN.jszip); return window.JSZip;
                    case "docx": return loadGlobal(CDN.docx, "docx");
                    case "xlsx": await loadScript(CDN.xlsx); return window.XLSX;
                    case "pptx": await loadScript(CDN.pptx); return window.PptxGenJS;
                    case "tesseract": await loadScript(CDN.tesseract); return window.Tesseract;
                    case "mammoth": await loadScript(CDN.mammoth); return window.mammoth;
                    case "docxPreview": await lib("jszip"); return loadGlobal(CDN.docxPreview, "docx");
                    case "html2canvas": await loadScript(CDN.html2canvas); return window.html2canvas;
                }
                throw new Error("Bilinmeyen bileşen: " + name);
            })().catch(err => { delete libCache[name]; throw err; });
        }
        return libCache[name];
    }

    // ------------------------------------------------------------------
    // Yardımcılar
    // ------------------------------------------------------------------
    const baseName = (n) => {
        const b = String(n).replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "_").trim();
        return b || "dosya";
    };
    const extOf = (n) => (String(n).split(".").pop() || "").toLowerCase();
    const tick = () => new Promise(r => setTimeout(r, 0));

    function canvasToBlob(canvas, type = "image/jpeg", quality = 0.92) {
        return new Promise((resolve, reject) => {
            canvas.toBlob(b => b ? resolve(b) : reject(new Error("Görsel oluşturulamadı.")), type, quality);
        });
    }

    async function blobToBytes(blob) {
        return new Uint8Array(await blob.arrayBuffer());
    }

    function pdfBlob(bytes) { return new Blob([bytes], { type: "application/pdf" }); }

    function parsePages(str, total) {
        const out = new Set();
        String(str || "").split(",").forEach(part => {
            const p = part.trim();
            if (!p) return;
            const m = p.match(/^(\d+)\s*-\s*(\d+)$/);
            if (m) {
                let a = parseInt(m[1], 10), b = parseInt(m[2], 10);
                if (a > b) [a, b] = [b, a];
                for (let i = a; i <= b; i++) out.add(i - 1);
            } else if (/^\d+$/.test(p)) {
                out.add(parseInt(p, 10) - 1);
            }
        });
        return [...out].filter(i => i >= 0 && (total == null || i < total)).sort((a, b) => a - b);
    }

    function hexToRgb01(name) {
        const map = {
            gray: [0.55, 0.55, 0.55], black: [0, 0, 0], red: [1, 0, 0],
            blue: [0, 0, 1], green: [0, 0.5, 0]
        };
        return map[name] || map.gray;
    }

    function makeHost(widthPx) {
        const host = document.createElement("div");
        host.style.cssText = "position:absolute;left:-30000px;top:0;background:#fff;color:#000;" +
            (widthPx ? "width:" + widthPx + "px;" : "");
        document.body.appendChild(host);
        return host;
    }

    function loadImageFromBlob(blob) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(blob);
            const img = new Image();
            img.onload = () => { resolve(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Görsel okunamadı. Desteklenen biçimler: JPG, PNG, WEBP, BMP, GIF.")); };
            img.src = url;
        });
    }

    function imageToCanvas(img, maxSide = 6000) {
        let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        const s = Math.min(1, maxSide / Math.max(w, h));
        w = Math.round(w * s); h = Math.round(h * s);
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        return c;
    }

    // ------------------------------------------------------------------
    // PDF okuma / render
    // ------------------------------------------------------------------
    async function openPdfJs(file) {
        const pdfjsLib = await lib("pdfjs");
        const data = new Uint8Array(await file.arrayBuffer());
        try {
            return await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
        } catch (e) {
            if (e && e.name === "PasswordException") throw new Error(file.name + ": Şifreli PDF desteklenmiyor.");
            throw new Error(file.name + ": PDF okunamadı.");
        }
    }

    async function renderPdfPage(page, scale) {
        let viewport = page.getViewport({ scale });
        const maxSide = 7000;
        if (Math.max(viewport.width, viewport.height) > maxSide) {
            viewport = page.getViewport({ scale: scale * maxSide / Math.max(viewport.width, viewport.height) });
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        // intent "print": pdf.js ekran karesi (requestAnimationFrame) beklemez,
        // böylece sekme arka plandayken de dönüşüm durmaz.
        await page.render({ canvasContext: ctx, viewport, intent: "print" }).promise;
        return canvas;
    }

    async function pdfPageWords(page) {
        const pdfjsLib = await lib("pdfjs");
        const viewport = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const words = [];
        for (const item of content.items) {
            if (!item.str || !item.str.trim()) continue;
            const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
            const h = Math.hypot(tx[2], tx[3]) || 10;
            const x0 = tx[4];
            const y1 = tx[5];
            words.push({ text: item.str, x0, x1: x0 + (item.width || item.str.length * h * 0.5), y0: y1 - h, y1 });
        }
        return words;
    }

    // ------------------------------------------------------------------
    // OCR (Tesseract.js)
    // ------------------------------------------------------------------
    // Her dil için ayrı OCR motoru tutulur; dil değişince eskisini kapatmaya gerek kalmaz.
    const ocrWorkers = {};
    let ocrLogger = null;

    function getOcrWorker(lang) {
        lang = lang || "tur+eng";
        if (!ocrWorkers[lang]) {
            ocrWorkers[lang] = lib("tesseract").then(Tesseract => Tesseract.createWorker(lang, 1, {
                workerPath: CDN.tesseractWorker,
                corePath: CDN.tesseractCore,
                langPath: CDN.tesseractLang,
                workerBlobURL: false,
                logger: m => { if (ocrLogger) ocrLogger(m); }
            })).catch(err => { delete ocrWorkers[lang]; throw err; });
        }
        return ocrWorkers[lang];
    }

    async function ocrRecognize(image, lang, { pdf = false, onLog = null } = {}) {
        const worker = await getOcrWorker(lang);
        ocrLogger = onLog;
        try {
            const { data } = await worker.recognize(image, {}, { text: true, blocks: true, pdf });
            return data;
        } finally {
            ocrLogger = null;
        }
    }

    function ocrWords(data) {
        let words = data.words;
        if (!words || !words.length) {
            words = [];
            (data.blocks || []).forEach(b => (b.paragraphs || []).forEach(p =>
                (p.lines || []).forEach(l => (l.words || []).forEach(w => words.push(w)))));
        }
        return words
            .filter(w => w.text && w.text.trim() && (w.confidence == null || w.confidence > 10))
            .map(w => ({ text: w.text, x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 }));
    }

    // ------------------------------------------------------------------
    // Yerleşimden satır / sütun çıkarımı (PDF metni ve OCR sonuçları için)
    // ------------------------------------------------------------------
    function buildGrid(words) {
        const ws = words.slice().sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
        if (!ws.length) return { rows: [], medH: 10 };
        const hs = ws.map(w => w.y1 - w.y0).sort((a, b) => a - b);
        const medH = Math.max(4, hs[Math.floor(hs.length / 2)] || 10);

        const lines = [];
        for (const w of ws) {
            const cy = (w.y0 + w.y1) / 2;
            const line = lines[lines.length - 1];
            if (line && Math.abs(cy - line.cy) <= medH * 0.55) {
                line.words.push(w);
                line.cy = (line.cy * (line.words.length - 1) + cy) / line.words.length;
            } else {
                lines.push({ cy, words: [w] });
            }
        }

        const rawRows = lines.map(line => {
            const sorted = line.words.sort((a, b) => a.x0 - b.x0);
            const cells = [];
            let cur = null;
            for (const w of sorted) {
                if (cur && w.x0 - cur.x1 <= medH * 1.3) {
                    const gap = w.x0 - cur.x1;
                    const needSpace = gap > medH * 0.12 && !/\s$/.test(cur.text) && !/^\s/.test(w.text);
                    cur.text += (needSpace ? " " : "") + w.text;
                    cur.x1 = Math.max(cur.x1, w.x1);
                } else {
                    cur = { text: w.text, x0: w.x0, x1: w.x1 };
                    cells.push(cur);
                }
            }
            cells.forEach(c => { c.text = c.text.replace(/\s+/g, " ").trim(); });
            return cells.filter(c => c.text);
        }).filter(r => r.length);

        // Sütun çapaları
        const tol = medH * 1.6;
        const xs = rawRows.filter(r => r.length > 1).flatMap(r => r.map(c => c.x0)).sort((a, b) => a - b);
        const anchors = [];
        for (const x of xs) {
            const last = anchors[anchors.length - 1];
            if (last && x - last.max <= tol) last.max = x;
            else anchors.push({ min: x, max: x });
        }
        const ax = anchors.map(a => a.min);

        const rows = rawRows.map(r => {
            if (r.length === 1 || !ax.length) return { multi: false, cells: r.map(c => c.text) };
            const out = [];
            let prev = -1;
            for (const c of r) {
                let idx = 0;
                for (let i = 0; i < ax.length; i++) if (ax[i] <= c.x0 + tol / 2) idx = i;
                if (idx <= prev) idx = prev + 1;
                out[idx] = c.text;
                prev = idx;
            }
            for (let i = 0; i < out.length; i++) if (out[i] == null) out[i] = "";
            return { multi: true, cells: out };
        });
        return { rows, medH };
    }

    // Satırları Word blokları haline getirir: paragraflar ve tablolar
    function gridToBlocks(rows) {
        const blocks = [];
        let i = 0;
        while (i < rows.length) {
            if (rows[i].multi) {
                let j = i;
                while (j < rows.length && rows[j].multi) j++;
                if (j - i >= 2) {
                    const group = rows.slice(i, j).map(r => r.cells);
                    let minC = Infinity, maxC = 0;
                    group.forEach(cells => cells.forEach((v, k) => { if (v) { minC = Math.min(minC, k); maxC = Math.max(maxC, k); } }));
                    const table = group.map(cells => {
                        const row = [];
                        for (let k = minC; k <= maxC; k++) row.push(cells[k] || "");
                        return row;
                    });
                    blocks.push({ type: "table", rows: table });
                } else {
                    blocks.push({ type: "p", text: rows[i].cells.filter(Boolean).join("    ") });
                }
                i = j;
            } else {
                blocks.push({ type: "p", text: rows[i].cells.join(" ") });
                i++;
            }
        }
        return blocks;
    }

    // ------------------------------------------------------------------
    // DOCX oluşturma yardımcıları
    // ------------------------------------------------------------------
    async function docxTable(rowsData, { fontSize = 20, boldHeader = false } = {}) {
        const D = await lib("docx");
        const cols = Math.max(1, ...rowsData.map(r => r.length));
        return new D.Table({
            width: { size: 100, type: D.WidthType.PERCENTAGE },
            rows: rowsData.map((r, ri) => new D.TableRow({
                children: Array.from({ length: cols }, (_, ci) => new D.TableCell({
                    children: [new D.Paragraph({
                        children: [new D.TextRun({ text: String(r[ci] ?? ""), size: fontSize, bold: boldHeader && ri === 0 })]
                    })]
                }))
            }))
        });
    }

    async function blocksToDocxChildren(blocks) {
        const D = await lib("docx");
        const out = [];
        for (const b of blocks) {
            if (b.type === "table") {
                out.push(await docxTable(b.rows));
                out.push(new D.Paragraph(""));
            } else {
                out.push(new D.Paragraph({ children: [new D.TextRun(b.text)] }));
            }
        }
        return out;
    }

    async function packDocx(sections) {
        const D = await lib("docx");
        const doc = new D.Document({
            creator: "DocFusion",
            styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
            sections
        });
        return D.Packer.toBlob(doc);
    }

    // ------------------------------------------------------------------
    // XLSX yardımcıları
    // ------------------------------------------------------------------
    async function readWorkbook(file) {
        const XLSX = await lib("xlsx");
        const data = new Uint8Array(await file.arrayBuffer());
        try {
            return XLSX.read(data, { type: "array", cellDates: true });
        } catch (e) {
            throw new Error(file.name + ": Excel dosyası okunamadı.");
        }
    }

    function sheetRows(XLSX, ws) {
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "", blankrows: false });
        return rows.map(r => {
            const c = r.map(v => v == null ? "" : String(v));
            while (c.length && c[c.length - 1] === "") c.pop();
            return c;
        }).filter(r => r.length);
    }

    async function workbookBlob(XLSX, wb) {
        const out = XLSX.write(wb, { bookType: "xlsx", type: "array" });
        return new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    }

    // ------------------------------------------------------------------
    // HTML → görüntü (Excel/Word önizleme render)
    // ------------------------------------------------------------------
    async function captureElement(el, scale = 2) {
        const html2canvas = await lib("html2canvas");
        const w = el.scrollWidth, h = el.scrollHeight;
        const maxSide = 14000;
        const s = Math.max(0.5, Math.min(scale, maxSide / Math.max(w, 1), maxSide / Math.max(h, 1)));
        return html2canvas(el, {
            scale: s, backgroundColor: "#ffffff", useCORS: true, logging: false,
            width: w, height: h, windowWidth: Math.max(document.documentElement.clientWidth, w + 100)
        });
    }

    function sliceCanvas(canvas, y0, y1) {
        const c = document.createElement("canvas");
        c.width = canvas.width;
        c.height = Math.max(1, Math.round(y1 - y0));
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(canvas, 0, -Math.round(y0));
        return c;
    }

    // Excel sayfalarını sayfa görüntülerine dönüştürür
    async function excelToPageCanvases(file, orientation, onProgress) {
        const XLSX = await lib("xlsx");
        const wb = await readWorkbook(file);
        const landscape = orientation === "landscape";
        const pageW = landscape ? 841.89 : 595.28;
        const pageH = landscape ? 595.28 : 841.89;
        const margin = 18;
        const availW = pageW - margin * 2, availH = pageH - margin * 2;
        const pages = [];

        for (let si = 0; si < wb.SheetNames.length; si++) {
            const ws = wb.Sheets[wb.SheetNames[si]];
            if (!ws || !ws["!ref"]) continue;
            const range = XLSX.utils.decode_range(ws["!ref"]);
            const CHUNK = 250;
            for (let start = range.s.r; start <= range.e.r; start += CHUNK) {
                const sub = Object.assign({}, ws);
                sub["!ref"] = XLSX.utils.encode_range({ s: { r: start, c: range.s.c }, e: { r: Math.min(range.e.r, start + CHUNK - 1), c: range.e.c } });
                const html = XLSX.utils.sheet_to_html(sub, { header: "", footer: "" });
                const host = makeHost();
                host.innerHTML =
                    "<style>.xl-render table{border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:12px;color:#000;background:#fff}" +
                    ".xl-render td,.xl-render th{border:1px solid #9ca3af;padding:3px 6px;white-space:nowrap;vertical-align:middle}" +
                    ".xl-render tr:first-child td{font-weight:600;background:#f3f4f6}</style>" +
                    "<div class='xl-render' style='display:inline-block;padding:0;background:#fff'>" + html + "</div>";
                const wrap = host.querySelector(".xl-render");
                const table = wrap.querySelector("table");
                if (!table || !table.rows.length || !table.innerText.trim()) { host.remove(); continue; }
                // Sayfa ölçeği: genişliğe sığdır
                const wPx = wrap.scrollWidth;
                const ptPerPx = Math.min(0.75, availW / wPx);
                const pageHpx = availH / ptPerPx;
                // Satır sınırlarında böl
                const bottoms = Array.from(table.rows).map(tr => tr.offsetTop + tr.offsetHeight);
                const cuts = [0];
                let pageStart = 0, lastBottom = 0;
                for (const b of bottoms) {
                    if (b - pageStart > pageHpx && lastBottom > pageStart) { cuts.push(lastBottom); pageStart = lastBottom; }
                    lastBottom = b;
                }
                cuts.push(wrap.scrollHeight);
                const canvas = await captureElement(wrap, 2);
                const ratio = canvas.width / wPx;
                for (let k = 0; k < cuts.length - 1; k++) {
                    if (cuts[k + 1] - cuts[k] < 2) continue;
                    const slice = sliceCanvas(canvas, cuts[k] * ratio, cuts[k + 1] * ratio);
                    pages.push({ canvas: slice, pageW, pageH, margin, drawW: wPx * ptPerPx, drawH: (cuts[k + 1] - cuts[k]) * ptPerPx });
                }
                host.remove();
                await tick();
            }
            if (onProgress) onProgress((si + 1) / wb.SheetNames.length);
        }
        if (!pages.length) throw new Error(file.name + ": Excel dosyasında yazdırılacak veri bulunamadı.");
        return pages;
    }

    // Word belgesini sayfa görüntülerine dönüştürür
    async function wordToPageCanvases(file, onProgress) {
        const docxPreview = await lib("docxPreview");
        const host = makeHost();
        host.style.width = "auto";
        const styleHost = document.createElement("div");
        host.appendChild(styleHost);
        const body = document.createElement("div");
        host.appendChild(body);
        try {
            await docxPreview.renderAsync(await file.arrayBuffer(), body, styleHost, {
                inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: false,
                ignoreWidth: false, ignoreHeight: false, renderHeaders: true, renderFooters: true,
                experimental: true, useBase64URL: true
            });
        } catch (e) {
            host.remove();
            throw new Error(file.name + ": Word dosyası okunamadı.");
        }
        // Görsellerin yüklenmesini bekle
        await Promise.all(Array.from(body.querySelectorAll("img")).map(img => img.complete ? null :
            new Promise(r => { img.onload = img.onerror = r; })));
        if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) {} }

        const sections = Array.from(body.querySelectorAll("section"));
        const pages = [];
        for (let i = 0; i < sections.length; i++) {
            const sec = sections[i];
            sec.style.boxShadow = "none";
            sec.style.margin = "0";
            const wPx = sec.offsetWidth;
            const wPt = parseFloat(sec.style.width) || (wPx * 0.75);
            const hPtStyle = parseFloat(sec.style.minHeight) || parseFloat(sec.style.height);
            const hPt = hPtStyle || wPt * 1.4142;
            const pageHpx = wPx * (hPt / wPt);
            const canvas = await captureElement(sec, 2);
            const ratio = canvas.width / wPx;
            const totalPx = sec.scrollHeight;
            for (let y = 0; y < totalPx - 4; y += pageHpx) {
                const slice = sliceCanvas(canvas, y * ratio, Math.min(totalPx, y + pageHpx) * ratio);
                // Son dilimi tam sayfa boyutuna tamamla
                const full = document.createElement("canvas");
                full.width = slice.width;
                full.height = Math.round(pageHpx * ratio);
                const ctx = full.getContext("2d");
                ctx.fillStyle = "#fff";
                ctx.fillRect(0, 0, full.width, full.height);
                ctx.drawImage(slice, 0, 0);
                pages.push({ canvas: full, pageW: wPt, pageH: hPt });
            }
            if (onProgress) onProgress((i + 1) / sections.length);
            await tick();
        }
        host.remove();
        if (!pages.length) throw new Error(file.name + ": Word belgesinde içerik bulunamadı.");
        return pages;
    }

    async function canvasesToPdf(pages) {
        const { PDFDocument } = await lib("pdflib");
        const pdf = await PDFDocument.create();
        for (const p of pages) {
            const jpg = await pdf.embedJpg(await blobToBytes(await canvasToBlob(p.canvas, "image/jpeg", 0.9)));
            const page = pdf.addPage([p.pageW, p.pageH]);
            if (p.drawW) {
                page.drawImage(jpg, { x: p.margin, y: p.pageH - p.margin - p.drawH, width: p.drawW, height: p.drawH });
            } else {
                page.drawImage(jpg, { x: 0, y: 0, width: p.pageW, height: p.pageH });
            }
        }
        return pdfBlob(await pdf.save());
    }

    // ------------------------------------------------------------------
    // pdf-lib: döndürülmüş sayfalarda görünür koordinatlarla çizim
    // ------------------------------------------------------------------
    function visibleFrame(PDFLib, page) {
        const { width: W, height: H } = page.getSize();
        const box = page.getMediaBox();
        const ox = box.x || 0, oy = box.y || 0;
        const rot = ((page.getRotation().angle % 360) + 360) % 360;
        let m, vw = W, vh = H;
        if (rot === 90) { m = [0, 1, -1, 0, W + ox, oy]; vw = H; vh = W; }
        else if (rot === 180) { m = [-1, 0, 0, -1, W + ox, H + oy]; }
        else if (rot === 270) { m = [0, -1, 1, 0, ox, H + oy]; vw = H; vh = W; }
        else { m = [1, 0, 0, 1, ox, oy]; }
        return {
            width: vw, height: vh,
            draw(fn) {
                page.pushOperators(PDFLib.pushGraphicsState(), PDFLib.concatTransformationMatrix(...m));
                fn();
                page.pushOperators(PDFLib.popGraphicsState());
            }
        };
    }

    async function textWatermarkPng(text, fontSize, color, angleDeg) {
        const scale = 3;
        const c = document.createElement("canvas");
        const ctx = c.getContext("2d");
        const font = "bold " + (fontSize * scale) + "px 'DM Sans', Arial, Helvetica, sans-serif";
        ctx.font = font;
        const tw = ctx.measureText(text).width;
        const th = fontSize * scale * 1.25;
        const rad = angleDeg * Math.PI / 180;
        const bw = Math.abs(tw * Math.cos(rad)) + Math.abs(th * Math.sin(rad));
        const bh = Math.abs(tw * Math.sin(rad)) + Math.abs(th * Math.cos(rad));
        c.width = Math.ceil(bw) + 8;
        c.height = Math.ceil(bh) + 8;
        const ctx2 = c.getContext("2d");
        ctx2.translate(c.width / 2, c.height / 2);
        ctx2.rotate(rad);
        ctx2.font = font;
        ctx2.textAlign = "center";
        ctx2.textBaseline = "middle";
        const [r, g, b] = hexToRgb01(color);
        ctx2.fillStyle = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
        ctx2.fillText(text, 0, 0);
        return { bytes: await blobToBytes(await canvasToBlob(c, "image/png")), w: c.width / scale, h: c.height / scale };
    }

    async function imageFileToPngOrJpg(pdfDoc, file) {
        const ext = extOf(file.name);
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (ext === "png") return pdfDoc.embedPng(bytes);
        if (ext === "jpg" || ext === "jpeg") return pdfDoc.embedJpg(bytes);
        const img = await loadImageFromBlob(file);
        const c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext("2d").drawImage(img, 0, 0);
        return pdfDoc.embedPng(await blobToBytes(await canvasToBlob(c, "image/png")));
    }

    function placeBox(position, pw, ph, w, h, margin) {
        switch (position) {
            case "top-left": return { x: margin, y: ph - margin - h };
            case "top-right": return { x: pw - margin - w, y: ph - margin - h };
            case "bottom-left": return { x: margin, y: margin };
            case "bottom-right": return { x: pw - margin - w, y: margin };
            default: return { x: (pw - w) / 2, y: (ph - h) / 2 };
        }
    }

    async function applyWatermark(PDFLib, pdf, opts) {
        const text = (opts.text || "").trim();
        const opacity = Math.max(0.02, Math.min(1, parseFloat(opts.opacity) || 0.25));
        const fontSize = Math.max(6, parseInt(opts.fontSize, 10) || 42);
        const angle = parseInt(opts.angle, 10) || 0;
        const position = opts.position || "center";
        let textImg = null, logoImg = null;
        if (text) {
            const png = await textWatermarkPng(text, fontSize, opts.color, angle);
            textImg = { img: await pdf.embedPng(png.bytes), w: png.w, h: png.h };
        }
        if (opts.logoFile) logoImg = await imageFileToPngOrJpg(pdf, opts.logoFile);

        for (const page of pdf.getPages()) {
            const f = visibleFrame(PDFLib, page);
            f.draw(() => {
                if (logoImg) {
                    const size = Math.min(200, f.width * 0.35);
                    const s = size / Math.max(logoImg.width, logoImg.height);
                    const w = logoImg.width * s, h = logoImg.height * s;
                    const pos = placeBox(position, f.width, f.height, w, h, 40);
                    page.drawImage(logoImg, { x: pos.x, y: pos.y, width: w, height: h, opacity: Math.min(opacity, 0.35) });
                }
                if (textImg) {
                    let { w, h } = textImg;
                    const maxW = f.width * 0.95;
                    if (w > maxW) { h = h * maxW / w; w = maxW; }
                    const pos = placeBox(position, f.width, f.height, w, h, 30);
                    page.drawImage(textImg.img, { x: pos.x, y: pos.y, width: w, height: h, opacity });
                }
            });
        }
    }

    async function applyPageNumbers(PDFLib, pdf, position, type) {
        const font = await pdf.embedFont(PDFLib.StandardFonts.Helvetica);
        const pages = pdf.getPages();
        const total = pages.length;
        const size = 12, margin = 32;
        pages.forEach((page, i) => {
            const text = type === "page-total" ? `Sayfa ${i + 1} / ${total}` : String(i + 1);
            const f = visibleFrame(PDFLib, page);
            const tw = font.widthOfTextAtSize(text, size);
            let x, y;
            switch (position) {
                case "top-left": x = margin; y = f.height - margin; break;
                case "top-right": x = f.width - margin - tw; y = f.height - margin; break;
                case "bottom-left": x = margin; y = margin - 6; break;
                case "bottom-center": x = (f.width - tw) / 2; y = margin - 6; break;
                default: x = f.width - margin - tw; y = margin - 6;
            }
            f.draw(() => page.drawText(text, { x, y, size, font, color: PDFLib.rgb(0, 0, 0) }));
        });
    }

    async function loadPdfLib(file) {
        const PDFLib = await lib("pdflib");
        try {
            return { PDFLib, pdf: await PDFLib.PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true }) };
        } catch (e) {
            throw new Error(file.name + ": PDF okunamadı.");
        }
    }

    // ------------------------------------------------------------------
    // İŞLEMLER
    // Her işlem { files, options, progress(pct, msg) } alır ve
    // [{ name, blob }] çıktı listesi döndürür.
    // ------------------------------------------------------------------
    const ops = {};

    // ---------- PDF → Görsel ----------
    async function pdfToImages({ files, progress }, fmt, scale) {
        const out = [];
        for (let fi = 0; fi < files.length; fi++) {
            const file = files[fi];
            const pdf = await openPdfJs(file);
            const base = baseName(file.name);
            for (let p = 1; p <= pdf.numPages; p++) {
                const page = await pdf.getPage(p);
                const canvas = await renderPdfPage(page, scale);
                const blob = await canvasToBlob(canvas, fmt === "png" ? "image/png" : "image/jpeg", 0.92);
                out.push({ name: `${base}_sayfa_${p}.${fmt}`, blob });
                page.cleanup();
                progress(Math.round(((fi + p / pdf.numPages) / files.length) * 90), `${fi + 1}/${files.length} PDF — ${p}/${pdf.numPages}. sayfa`);
            }
            await pdf.destroy();
        }
        return out;
    }
    ops["pdf-to-jpg"] = (ctx) => pdfToImages(ctx, "jpg", 120 / 72);
    ops["pdf-to-png"] = (ctx) => pdfToImages(ctx, "png", 200 / 72);

    // ---------- PDF → TXT ----------
    ops["pdf-to-txt"] = async ({ files, progress }) => {
        const out = [];
        for (let fi = 0; fi < files.length; fi++) {
            const pdf = await openPdfJs(files[fi]);
            let text = "";
            for (let p = 1; p <= pdf.numPages; p++) {
                const page = await pdf.getPage(p);
                const { rows } = buildGrid(await pdfPageWords(page));
                text += `\n\n--- Sayfa ${p} ---\n\n` + rows.map(r => r.cells.filter(Boolean).join("\t")).join("\n");
                progress(Math.round(((fi + p / pdf.numPages) / files.length) * 90), `${p}/${pdf.numPages}. sayfa okunuyor`);
            }
            await pdf.destroy();
            out.push({ name: baseName(files[fi].name) + ".txt", blob: new Blob(["﻿" + text.trim() + "\n"], { type: "text/plain;charset=utf-8" }) });
        }
        return out;
    };

    // Sayfa içeriği: metin yoksa OCR
    async function pageGridWithOcr(page, lang, progressLabel, progress, pct) {
        let words = await pdfPageWords(page);
        if (!words.length) {
            progress(pct, progressLabel + " (taranmış sayfa, OCR yapılıyor...)");
            const canvas = await renderPdfPage(page, 2.5);
            const data = await ocrRecognize(canvas, lang);
            words = ocrWords(data);
        }
        return buildGrid(words);
    }

    // ---------- PDF → Word ----------
    ops["pdf-to-word"] = async ({ files, options, progress }) => {
        const D = await lib("docx");
        const out = [];
        for (let fi = 0; fi < files.length; fi++) {
            const pdf = await openPdfJs(files[fi]);
            const base = baseName(files[fi].name);
            const children = [new D.Paragraph({ text: base, heading: D.HeadingLevel.HEADING_1 })];
            for (let p = 1; p <= pdf.numPages; p++) {
                const pct = Math.round(((fi + (p - 1) / pdf.numPages) / files.length) * 90);
                const label = `${fi + 1}/${files.length} PDF — ${p}/${pdf.numPages}. sayfa`;
                progress(pct, label);
                const page = await pdf.getPage(p);
                const { rows } = await pageGridWithOcr(page, options.ocrLang, label, progress, pct);
                children.push(new D.Paragraph({ text: `Sayfa ${p}`, heading: D.HeadingLevel.HEADING_2, pageBreakBefore: p > 1 }));
                if (rows.length) children.push(...await blocksToDocxChildren(gridToBlocks(rows)));
                else children.push(new D.Paragraph("[Bu sayfada okunabilir tablo/metin bulunamadı.]"));
            }
            await pdf.destroy();
            out.push({ name: base + ".docx", blob: await packDocx([{ children }]) });
        }
        return out;
    };

    // ---------- PDF → Excel ----------
    ops["pdf-to-excel"] = async ({ files, options, progress }) => {
        const XLSX = await lib("xlsx");
        const out = [];
        for (let fi = 0; fi < files.length; fi++) {
            const pdf = await openPdfJs(files[fi]);
            const wb = XLSX.utils.book_new();
            for (let p = 1; p <= pdf.numPages; p++) {
                const pct = Math.round(((fi + (p - 1) / pdf.numPages) / files.length) * 90);
                const label = `${fi + 1}/${files.length} PDF — ${p}/${pdf.numPages}. sayfa`;
                progress(pct, label);
                const page = await pdf.getPage(p);
                const { rows } = await pageGridWithOcr(page, options.ocrLang, label, progress, pct);
                const aoa = rows.length ? rows.map(r => r.cells) : [["[Bu sayfada okunabilir veri bulunamadı.]"]];
                const ws = XLSX.utils.aoa_to_sheet(aoa.map(r => r.map(autoValue)));
                ws["!cols"] = colWidths(aoa);
                XLSX.utils.book_append_sheet(wb, ws, `Sayfa ${p}`);
            }
            await pdf.destroy();
            out.push({ name: baseName(files[fi].name) + ".xlsx", blob: await workbookBlob(XLSX, wb) });
        }
        return out;
    };

    function autoValue(v) {
        const s = String(v ?? "").trim();
        if (/^-?\d{1,3}(\.\d{3})*(,\d+)?$/.test(s) && (s.includes(".") || s.includes(","))) {
            const n = parseFloat(s.replace(/\./g, "").replace(",", "."));
            if (!isNaN(n)) return n;
        }
        if (/^-?\d+$/.test(s) && s.length < 15 && !(s.length > 1 && s.startsWith("0"))) return parseInt(s, 10);
        return s;
    }

    function colWidths(aoa) {
        const w = [];
        aoa.forEach(r => r.forEach((v, i) => { w[i] = Math.min(60, Math.max(w[i] || 8, String(v ?? "").length + 2)); }));
        return w.map(wch => ({ wch }));
    }

    // ---------- PDF → PPT ----------
    ops["pdf-to-ppt"] = async ({ files, progress }) => {
        const PptxGenJS = await lib("pptx");
        const out = [];
        for (let fi = 0; fi < files.length; fi++) {
            const pdf = await openPdfJs(files[fi]);
            const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
            const slideW = 10, slideH = Math.min(56, Math.max(1, 10 * first.height / first.width));
            const pptx = new PptxGenJS();
            pptx.defineLayout({ name: "PDF", width: slideW, height: slideH });
            pptx.layout = "PDF";
            for (let p = 1; p <= pdf.numPages; p++) {
                const page = await pdf.getPage(p);
                const canvas = await renderPdfPage(page, 150 / 72);
                const r = Math.min(slideW / canvas.width, slideH / canvas.height);
                const w = canvas.width * r, h = canvas.height * r;
                const slide = pptx.addSlide();
                slide.addImage({ data: canvas.toDataURL("image/jpeg", 0.9), x: (slideW - w) / 2, y: (slideH - h) / 2, w, h });
                progress(Math.round(((fi + p / pdf.numPages) / files.length) * 90), `${p}/${pdf.numPages}. sayfa slayta dönüştürülüyor`);
            }
            await pdf.destroy();
            const blob = await pptx.write({ outputType: "blob" });
            out.push({ name: baseName(files[fi].name) + ".pptx", blob });
        }
        return out;
    };

    // Aranabilir PDF: Tesseract çıktısını orijinal sayfa boyutuna yerleştir
    async function searchablePage(PDFLib, outPdf, canvas, lang, pageW, pageH, onLog) {
        const data = await ocrRecognize(canvas, lang, { pdf: true, onLog });
        if (!data.pdf) throw new Error("OCR PDF çıktısı oluşturulamadı.");
        const [embedded] = await outPdf.embedPdf(new Uint8Array(data.pdf), [0]);
        const page = outPdf.addPage([pageW, pageH]);
        page.drawPage(embedded, { x: 0, y: 0, width: pageW, height: pageH });
    }

    // ---------- PDF → OCR (aranabilir PDF) ----------
    ops["pdf-to-ocr"] = async ({ files, options, progress }) => {
        const PDFLib = await lib("pdflib");
        const out = [];
        progress(3, "OCR motoru hazırlanıyor...");
        await getOcrWorker(options.ocrLang);
        for (let fi = 0; fi < files.length; fi++) {
            const pdf = await openPdfJs(files[fi]);
            const outPdf = await PDFLib.PDFDocument.create();
            for (let p = 1; p <= pdf.numPages; p++) {
                const page = await pdf.getPage(p);
                const vp = page.getViewport({ scale: 1 });
                const canvas = await renderPdfPage(page, 200 / 72);
                const basePct = ((fi + (p - 1) / pdf.numPages) / files.length) * 90;
                const span = 90 / files.length / pdf.numPages;
                const label = `${fi + 1}/${files.length} PDF — ${p}/${pdf.numPages}. sayfa OCR`;
                progress(Math.round(basePct), label);
                await searchablePage(PDFLib, outPdf, canvas, options.ocrLang, vp.width, vp.height, m => {
                    if (m.status === "recognizing text") progress(Math.round(basePct + span * m.progress), label);
                });
                page.cleanup();
            }
            await pdf.destroy();
            out.push({ name: baseName(files[fi].name) + "_aranabilir.pdf", blob: pdfBlob(await outPdf.save()) });
        }
        return out;
    };

    // ---------- PDF Birleştir ----------
    ops["merge-pdf"] = async ({ files, progress }) => {
        const { PDFDocument } = await lib("pdflib");
        const merged = await PDFDocument.create();
        for (let i = 0; i < files.length; i++) {
            const { pdf } = await loadPdfLib(files[i]);
            const pages = await merged.copyPages(pdf, pdf.getPageIndices());
            pages.forEach(p => merged.addPage(p));
            progress(Math.round(((i + 1) / files.length) * 90), `${i + 1}/${files.length} PDF eklendi`);
        }
        return [{ name: "birlesmis_pdf.pdf", blob: pdfBlob(await merged.save()) }];
    };

    // ---------- PDF Böl ----------
    ops["split-pdf"] = async ({ files, progress }) => {
        const { PDFDocument } = await lib("pdflib");
        const { pdf } = await loadPdfLib(files[0]);
        const base = baseName(files[0].name);
        const out = [];
        const n = pdf.getPageCount();
        for (let i = 0; i < n; i++) {
            const single = await PDFDocument.create();
            const [p] = await single.copyPages(pdf, [i]);
            single.addPage(p);
            out.push({ name: `${base}_sayfa_${i + 1}.pdf`, blob: pdfBlob(await single.save()) });
            progress(Math.round(((i + 1) / n) * 90), `${i + 1}/${n} sayfa ayrıldı`);
        }
        return out;
    };

    // ---------- PDF Sayfa Sil ----------
    ops["delete-pdf-pages"] = async ({ files, options }) => {
        const { pdf } = await loadPdfLib(files[0]);
        const del = parsePages(options.pages, pdf.getPageCount());
        if (!del.length) throw new Error("Geçerli sayfa numarası bulunamadı.");
        if (del.length >= pdf.getPageCount()) throw new Error("Tüm sayfalar silinemez.");
        del.reverse().forEach(i => pdf.removePage(i));
        return [{ name: baseName(files[0].name) + "_sayfa_silindi.pdf", blob: pdfBlob(await pdf.save()) }];
    };

    // ---------- PDF Sayfa Döndür ----------
    ops["rotate-pdf-pages"] = async ({ files, options }) => {
        const { PDFLib, pdf } = await loadPdfLib(files[0]);
        const idx = parsePages(options.pages, pdf.getPageCount());
        if (!idx.length) throw new Error("Geçerli sayfa numarası bulunamadı.");
        const angle = parseInt(options.angle, 10) || 90;
        idx.forEach(i => {
            const page = pdf.getPage(i);
            page.setRotation(PDFLib.degrees((page.getRotation().angle + angle) % 360));
        });
        return [{ name: baseName(files[0].name) + "_donduruldu.pdf", blob: pdfBlob(await pdf.save()) }];
    };

    // ---------- PDF Sayfa Numarası ----------
    ops["add-page-numbers"] = async ({ files, options }) => {
        const { PDFLib, pdf } = await loadPdfLib(files[0]);
        await applyPageNumbers(PDFLib, pdf, options.position, options.textType);
        return [{ name: baseName(files[0].name) + "_sayfa_numarali.pdf", blob: pdfBlob(await pdf.save()) }];
    };

    // ---------- PDF Filigran ----------
    ops["add-watermark"] = async ({ files, options }) => {
        const { PDFLib, pdf } = await loadPdfLib(files[0]);
        await applyWatermark(PDFLib, pdf, options);
        return [{ name: baseName(files[0].name) + "_filigranli.pdf", blob: pdfBlob(await pdf.save()) }];
    };

    // ---------- PDF Düzenleme (iş akışı) ----------
    ops["apply-pdf-workflow"] = async ({ files, options, progress }) => {
        const { PDFLib, pdf } = await loadPdfLib(files[0]);
        if (options.rotateEnabled && options.rotatePages) {
            const angle = parseInt(options.rotateAngle, 10) || 90;
            parsePages(options.rotatePages, pdf.getPageCount()).forEach(i => {
                const page = pdf.getPage(i);
                page.setRotation(PDFLib.degrees((page.getRotation().angle + angle) % 360));
            });
        }
        progress(35, "Sayfalar düzenleniyor...");
        if (options.deleteEnabled && options.deletePages) {
            const del = parsePages(options.deletePages, pdf.getPageCount());
            if (del.length >= pdf.getPageCount()) throw new Error("Tüm sayfalar silinemez.");
            del.reverse().forEach(i => pdf.removePage(i));
        }
        if (options.watermarkEnabled && (options.watermark.text || options.watermark.logoFile)) {
            progress(55, "Filigran ekleniyor...");
            await applyWatermark(PDFLib, pdf, options.watermark);
        }
        if (options.pageNumberEnabled) {
            progress(75, "Sayfa numaraları ekleniyor...");
            await applyPageNumbers(PDFLib, pdf, options.pageNumberPosition, options.pageNumberType);
        }
        return [{ name: "pdf_duzenlendi.pdf", blob: pdfBlob(await pdf.save()) }];
    };

    // ---------- Resim → PDF ----------
    ops["image-to-pdf"] = async ({ files, progress }) => {
        const { PDFDocument } = await lib("pdflib");
        const out = [];
        const combined = await PDFDocument.create();
        for (let i = 0; i < files.length; i++) {
            const single = await PDFDocument.create();
            for (const doc of [single, combined]) {
                const img = await imageFileToPngOrJpg(doc, files[i]);
                const landscape = img.width > img.height;
                const pw = landscape ? 841.89 : 595.28;
                const ph = pw * img.height / img.width;
                const page = doc.addPage([pw, ph]);
                page.drawImage(img, { x: 0, y: 0, width: pw, height: ph });
            }
            out.push({ name: baseName(files[i].name) + ".pdf", blob: pdfBlob(await single.save()) });
            progress(Math.round(((i + 1) / files.length) * 90), `${i + 1}/${files.length} görsel PDF yapıldı`);
        }
        if (files.length > 1) out.push({ name: "tum_resimler_birlesik.pdf", blob: pdfBlob(await combined.save()) });
        return out;
    };

    async function imageOcrData(file, lang, progress, pctBase, pctSpan, label, wantPdf) {
        const img = await loadImageFromBlob(file);
        const canvas = imageToCanvas(img, 5000);
        const data = await ocrRecognize(canvas, lang, {
            pdf: wantPdf,
            onLog: m => { if (m.status === "recognizing text") progress(Math.round(pctBase + pctSpan * m.progress), label); }
        });
        return { data, canvas };
    }

    // ---------- Resim → Word ----------
    ops["image-to-word"] = async ({ files, options, progress }) => {
        const D = await lib("docx");
        progress(3, "OCR motoru hazırlanıyor...");
        await getOcrWorker(options.ocrLang);
        const out = [];
        for (let i = 0; i < files.length; i++) {
            const label = `${i + 1}/${files.length} görsel okunuyor (OCR)`;
            const { data } = await imageOcrData(files[i], options.ocrLang, progress, (i / files.length) * 90, 90 / files.length, label, false);
            const base = baseName(files[i].name);
            const { rows } = buildGrid(ocrWords(data));
            const children = [new D.Paragraph({ text: base, heading: D.HeadingLevel.HEADING_1 })];
            if (rows.length) children.push(...await blocksToDocxChildren(gridToBlocks(rows)));
            else children.push(new D.Paragraph("Bu görselden okunabilir metin çıkarılamadı."));
            out.push({ name: base + ".docx", blob: await packDocx([{ children }]) });
        }
        return out;
    };

    // ---------- Resim → Excel ----------
    ops["image-to-excel"] = async ({ files, options, progress }) => {
        const XLSX = await lib("xlsx");
        progress(3, "OCR motoru hazırlanıyor...");
        await getOcrWorker(options.ocrLang);
        const out = [];
        for (let i = 0; i < files.length; i++) {
            const label = `${i + 1}/${files.length} görsel okunuyor (OCR)`;
            const { data } = await imageOcrData(files[i], options.ocrLang, progress, (i / files.length) * 90, 90 / files.length, label, false);
            const { rows } = buildGrid(ocrWords(data));
            const aoa = rows.length ? rows.map(r => r.cells) : [["Bu görselden okunabilir veri çıkarılamadı."]];
            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(aoa.map(r => r.map(autoValue)));
            ws["!cols"] = colWidths(aoa);
            XLSX.utils.book_append_sheet(wb, ws, "OCR Verileri");
            out.push({ name: baseName(files[i].name) + ".xlsx", blob: await workbookBlob(XLSX, wb) });
        }
        return out;
    };

    // ---------- Resim → OCR (aranabilir PDF) ----------
    ops["image-to-ocr"] = async ({ files, options, progress }) => {
        const PDFLib = await lib("pdflib");
        progress(3, "OCR motoru hazırlanıyor...");
        await getOcrWorker(options.ocrLang);
        const out = [];
        for (let i = 0; i < files.length; i++) {
            const label = `${i + 1}/${files.length} görsel okunuyor (OCR)`;
            const img = await loadImageFromBlob(files[i]);
            const canvas = imageToCanvas(img, 5000);
            const outPdf = await PDFLib.PDFDocument.create();
            const pw = canvas.width > canvas.height ? 841.89 : 595.28;
            const ph = pw * canvas.height / canvas.width;
            const base = (i / files.length) * 90, span = 90 / files.length;
            await searchablePage(PDFLib, outPdf, canvas, options.ocrLang, pw, ph, m => {
                if (m.status === "recognizing text") progress(Math.round(base + span * m.progress), label);
            });
            out.push({ name: baseName(files[i].name) + "_aranabilir.pdf", blob: pdfBlob(await outPdf.save()) });
        }
        return out;
    };

    // ---------- Word → PDF / JPG ----------
    ops["word-to-pdf"] = async ({ files, progress }) => {
        const out = [];
        for (let i = 0; i < files.length; i++) {
            progress(Math.round((i / files.length) * 90) + 5, `${i + 1}/${files.length} Word belgesi işleniyor`);
            const pages = await wordToPageCanvases(files[i], f => progress(Math.round(((i + f * 0.8) / files.length) * 90), `${i + 1}/${files.length} Word sayfaları oluşturuluyor`));
            out.push({ name: baseName(files[i].name) + ".pdf", blob: await canvasesToPdf(pages) });
        }
        return out;
    };

    ops["word-to-jpg"] = async ({ files, progress }) => {
        const out = [];
        for (let i = 0; i < files.length; i++) {
            const pages = await wordToPageCanvases(files[i], f => progress(Math.round(((i + f) / files.length) * 90), `${i + 1}/${files.length} Word sayfaları oluşturuluyor`));
            for (let p = 0; p < pages.length; p++) {
                out.push({ name: `${baseName(files[i].name)}_sayfa_${p + 1}.jpg`, blob: await canvasToBlob(pages[p].canvas, "image/jpeg", 0.92) });
            }
        }
        return out;
    };

    // Word HTML (mammoth) okuma
    async function wordHtmlBody(file) {
        const mammoth = await lib("mammoth");
        let result;
        try {
            result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
        } catch (e) {
            throw new Error(file.name + ": Word dosyası okunamadı.");
        }
        return new DOMParser().parseFromString("<body>" + result.value + "</body>", "text/html").body;
    }

    // ---------- Word → Excel ----------
    ops["word-to-excel"] = async ({ files, progress }) => {
        const XLSX = await lib("xlsx");
        const out = [];
        for (let i = 0; i < files.length; i++) {
            const body = await wordHtmlBody(files[i]);
            const aoa = [];
            const walk = (el) => {
                for (const child of Array.from(el.children)) {
                    const tag = child.tagName.toLowerCase();
                    if (tag === "table") {
                        if (aoa.length) aoa.push([]);
                        for (const tr of Array.from(child.rows)) {
                            aoa.push(Array.from(tr.cells).map(td => td.innerText !== undefined ? td.textContent.trim() : ""));
                        }
                        aoa.push([]);
                    } else if (tag === "ul" || tag === "ol") {
                        walk(child);
                    } else {
                        const t = child.textContent.trim();
                        if (t) aoa.push([t]);
                    }
                }
            };
            walk(body);
            while (aoa.length && !aoa[aoa.length - 1].length) aoa.pop();
            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(aoa.length ? aoa.map(r => r.map(autoValue)) : [["Belgede veri bulunamadı."]]);
            ws["!cols"] = colWidths(aoa);
            XLSX.utils.book_append_sheet(wb, ws, "Word Verileri");
            out.push({ name: baseName(files[i].name) + ".xlsx", blob: await workbookBlob(XLSX, wb) });
            progress(Math.round(((i + 1) / files.length) * 90), `${i + 1}/${files.length} Word Excel'e çevrildi`);
        }
        return out;
    };

    // HTML → docx elemanları (Word birleştirme için)
    async function htmlToDocxChildren(body) {
        const D = await lib("docx");

        async function runsFrom(node, fmt = {}) {
            const runs = [];
            for (const n of Array.from(node.childNodes)) {
                if (n.nodeType === 3) {
                    if (n.textContent) runs.push(new D.TextRun({ text: n.textContent, bold: fmt.b, italics: fmt.i, underline: fmt.u ? {} : undefined }));
                } else if (n.nodeType === 1) {
                    const t = n.tagName.toLowerCase();
                    if (t === "br") runs.push(new D.TextRun({ text: "", break: 1 }));
                    else if (t === "img") {
                        const img = await imageRun(n);
                        if (img) runs.push(img);
                    } else {
                        runs.push(...await runsFrom(n, {
                            b: fmt.b || t === "strong" || t === "b",
                            i: fmt.i || t === "em" || t === "i",
                            u: fmt.u || t === "u"
                        }));
                    }
                }
            }
            return runs;
        }

        async function imageRun(imgEl) {
            const src = imgEl.getAttribute("src") || "";
            const m = src.match(/^data:([^;]+);base64,(.*)$/);
            if (!m) return null;
            const bin = atob(m[2]);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            const dims = await new Promise(r => {
                const im = new Image();
                im.onload = () => r({ w: im.naturalWidth, h: im.naturalHeight });
                im.onerror = () => r(null);
                im.src = src;
            });
            if (!dims) return null;
            const s = Math.min(1, 600 / dims.w);
            try {
                return new D.ImageRun({ data: bytes, transformation: { width: Math.round(dims.w * s), height: Math.round(dims.h * s) } });
            } catch (e) { return null; }
        }

        async function cellParagraphs(cell) {
            const blocks = Array.from(cell.children).filter(c => /^(p|h[1-6]|ul|ol)$/i.test(c.tagName));
            if (!blocks.length) return [new D.Paragraph({ children: await runsFrom(cell) })];
            const ps = [];
            for (const b of blocks) {
                if (/^(ul|ol)$/i.test(b.tagName)) {
                    for (const li of Array.from(b.children)) ps.push(new D.Paragraph({ children: await runsFrom(li), bullet: { level: 0 } }));
                } else ps.push(new D.Paragraph({ children: await runsFrom(b) }));
            }
            return ps.length ? ps : [new D.Paragraph("")];
        }

        const headings = { h1: D.HeadingLevel.HEADING_1, h2: D.HeadingLevel.HEADING_2, h3: D.HeadingLevel.HEADING_3, h4: D.HeadingLevel.HEADING_4, h5: D.HeadingLevel.HEADING_5, h6: D.HeadingLevel.HEADING_6 };
        const out = [];
        for (const el of Array.from(body.children)) {
            const tag = el.tagName.toLowerCase();
            if (headings[tag]) out.push(new D.Paragraph({ children: await runsFrom(el), heading: headings[tag] }));
            else if (tag === "ul" || tag === "ol") {
                let n = 1;
                for (const li of Array.from(el.children)) {
                    const runs = await runsFrom(li);
                    if (tag === "ol") runs.unshift(new D.TextRun(`${n++}. `));
                    out.push(new D.Paragraph(tag === "ul" ? { children: runs, bullet: { level: 0 } } : { children: runs }));
                }
            } else if (tag === "table") {
                const rows = [];
                for (const tr of Array.from(el.rows)) {
                    const cells = [];
                    for (const td of Array.from(tr.cells)) {
                        cells.push(new D.TableCell({
                            children: await cellParagraphs(td),
                            columnSpan: td.colSpan > 1 ? td.colSpan : undefined,
                            rowSpan: td.rowSpan > 1 ? td.rowSpan : undefined
                        }));
                    }
                    if (cells.length) rows.push(new D.TableRow({ children: cells }));
                }
                if (rows.length) {
                    out.push(new D.Table({ rows, width: { size: 100, type: D.WidthType.PERCENTAGE } }));
                    out.push(new D.Paragraph(""));
                }
            } else {
                out.push(new D.Paragraph({ children: await runsFrom(el) }));
            }
        }
        return out;
    }

    // ---------- Word Birleştir ----------
    ops["merge-word"] = async ({ files, progress }) => {
        const D = await lib("docx");
        const children = [];
        for (let i = 0; i < files.length; i++) {
            const body = await wordHtmlBody(files[i]);
            if (i > 0) children.push(new D.Paragraph({ children: [new D.PageBreak()] }));
            children.push(...await htmlToDocxChildren(body));
            progress(Math.round(((i + 1) / files.length) * 90), `${i + 1}/${files.length} Word belgesi eklendi`);
        }
        return [{ name: "birlesmis_word.docx", blob: await packDocx([{ children }]) }];
    };

    // ---------- Word Resimleri Çıkar ----------
    ops["word-extract-images"] = async ({ files, progress }) => {
        const JSZip = await lib("jszip");
        const out = [];
        for (let i = 0; i < files.length; i++) {
            let zip;
            try { zip = await JSZip.loadAsync(await files[i].arrayBuffer()); }
            catch (e) { throw new Error(files[i].name + ": Word dosyası okunamadı."); }
            const media = Object.keys(zip.files).filter(p => /^word\/media\//i.test(p) && !zip.files[p].dir);
            let n = 0;
            for (const p of media) {
                n++;
                const ext = extOf(p);
                const prefix = files.length > 1 ? baseName(files[i].name) + "_" : "";
                out.push({ name: `${prefix}resim_${n}.${ext}`, blob: await zip.files[p].async("blob") });
            }
            progress(Math.round(((i + 1) / files.length) * 90), `${i + 1}/${files.length} belge tarandı`);
        }
        if (!out.length) throw new Error("Word dosyasında resim bulunamadı.");
        return out;
    };

    // ---------- Excel → CSV ----------
    ops["excel-to-csv"] = async ({ files, progress }) => {
        const XLSX = await lib("xlsx");
        const out = [];
        for (let i = 0; i < files.length; i++) {
            const wb = await readWorkbook(files[i]);
            const ws = wb.Sheets[wb.SheetNames[0]];
            const csv = XLSX.utils.sheet_to_csv(ws, { FS: ";", blankrows: false });
            out.push({ name: baseName(files[i].name) + ".csv", blob: new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }) });
            progress(Math.round(((i + 1) / files.length) * 90), `${i + 1}/${files.length} Excel CSV yapıldı`);
        }
        return out;
    };

    // ---------- CSV → Excel ----------
    ops["csv-to-excel"] = async ({ files, progress }) => {
        const XLSX = await lib("xlsx");
        const out = [];
        for (let i = 0; i < files.length; i++) {
            let text = await files[i].text();
            if (text.includes("�")) {
                // UTF-8 değilse Windows-1254 (Türkçe) dene
                try { text = new TextDecoder("windows-1254").decode(await files[i].arrayBuffer()); } catch (e) {}
            }
            text = text.replace(/^﻿/, "");
            const sample = text.slice(0, 4096);
            const counts = { ";": (sample.match(/;/g) || []).length, ",": (sample.match(/,/g) || []).length, "\t": (sample.match(/\t/g) || []).length };
            const FS = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
            const wb = XLSX.read(text, { type: "string", FS, raw: true });
            wb.SheetNames[0] && (wb.Sheets[wb.SheetNames[0]]["!cols"] = colWidths(sheetRows(XLSX, wb.Sheets[wb.SheetNames[0]])));
            const outWb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(outWb, wb.Sheets[wb.SheetNames[0]], "CSV Verileri");
            out.push({ name: baseName(files[i].name) + ".xlsx", blob: await workbookBlob(XLSX, outWb) });
            progress(Math.round(((i + 1) / files.length) * 90), `${i + 1}/${files.length} CSV Excel'e çevrildi`);
        }
        return out;
    };

    // ---------- Excel → Word ----------
    ops["excel-to-word"] = async ({ files, progress }) => {
        const XLSX = await lib("xlsx");
        const D = await lib("docx");
        const out = [];
        for (let i = 0; i < files.length; i++) {
            const wb = await readWorkbook(files[i]);
            const children = [new D.Paragraph({ text: "Excel Verileri", heading: D.HeadingLevel.HEADING_1, alignment: D.AlignmentType.CENTER })];
            for (let s = 0; s < wb.SheetNames.length; s++) {
                const name = wb.SheetNames[s];
                children.push(new D.Paragraph({ text: name, heading: D.HeadingLevel.HEADING_2, pageBreakBefore: s > 0 }));
                const rows = sheetRows(XLSX, wb.Sheets[name]);
                if (!rows.length) { children.push(new D.Paragraph("Bu sayfa boş.")); continue; }
                children.push(await docxTable(rows, { fontSize: 16, boldHeader: true }));
            }
            const blob = await packDocx([{
                properties: {
                    page: {
                        size: { orientation: D.PageOrientation.LANDSCAPE },
                        margin: { top: 576, bottom: 576, left: 576, right: 576 }
                    }
                },
                children
            }]);
            out.push({ name: baseName(files[i].name) + ".docx", blob });
            progress(Math.round(((i + 1) / files.length) * 90), `${i + 1}/${files.length} Excel Word'e çevrildi`);
        }
        return out;
    };

    // ---------- Excel → PDF / JPG ----------
    ops["excel-to-pdf"] = async ({ files, options, progress }) => {
        const out = [];
        for (let i = 0; i < files.length; i++) {
            const pages = await excelToPageCanvases(files[i], options.orientation, f => progress(Math.round(((i + f * 0.8) / files.length) * 90), `${i + 1}/${files.length} Excel sayfaları hazırlanıyor`));
            out.push({ name: baseName(files[i].name) + ".pdf", blob: await canvasesToPdf(pages) });
        }
        return out;
    };

    ops["excel-to-jpg"] = async ({ files, options, progress }) => {
        const out = [];
        for (let i = 0; i < files.length; i++) {
            const pages = await excelToPageCanvases(files[i], options.orientation, f => progress(Math.round(((i + f) / files.length) * 90), `${i + 1}/${files.length} Excel sayfaları hazırlanıyor`));
            pages.forEach((p, k) => {
                // Tam sayfa görüntüsü (kenar boşluklu beyaz sayfa)
                const pxPerPt = 2;
                const c = document.createElement("canvas");
                c.width = Math.round(p.pageW * pxPerPt);
                c.height = Math.round(p.pageH * pxPerPt);
                const g = c.getContext("2d");
                g.fillStyle = "#fff";
                g.fillRect(0, 0, c.width, c.height);
                g.imageSmoothingQuality = "high";
                g.drawImage(p.canvas, p.margin * pxPerPt, p.margin * pxPerPt, p.drawW * pxPerPt, p.drawH * pxPerPt);
                out.push({ name: `${baseName(files[i].name)}_sayfa_${k + 1}.jpg`, canvas: c });
            });
        }
        for (const o of out) { o.blob = await canvasToBlob(o.canvas, "image/jpeg", 0.92); delete o.canvas; }
        return out;
    };

    // ------------------------------------------------------------------
    // Çıktıyı paketle (tek dosya → direkt, çoklu → ZIP)
    // ------------------------------------------------------------------
    async function packageOutputs(outputs, zipName) {
        if (!outputs.length) throw new Error("Çıktı oluşturulamadı.");
        if (outputs.length === 1) return outputs[0];
        const JSZip = await lib("jszip");
        const zip = new JSZip();
        const used = new Set();
        for (const o of outputs) {
            let name = o.name, n = 2;
            while (used.has(name.toLowerCase())) name = o.name.replace(/(\.[^.]+)?$/, `_${n++}$1`);
            used.add(name.toLowerCase());
            zip.file(name, o.blob);
        }
        const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
        return { name: zipName, blob };
    }

    async function run(endpoint, files, options, progress) {
        const op = ops[endpoint];
        if (!op) throw new Error("Bu işlem henüz desteklenmiyor.");
        const report = progress || (() => {});
        const outputs = await op({ files, options: options || {}, progress: report });
        report(95, "Çıktı hazırlanıyor...");
        return outputs;
    }

    function preload(names) {
        names.forEach(n => lib(n).catch(() => {}));
    }

    window.DocEngine = { run, packageOutputs, preload, supports: (e) => !!ops[e] };
})();
