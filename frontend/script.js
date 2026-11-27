// Tüm dönüştürmeler tarayıcıda (engine.js) yapılır — sunucu bağlantısı gerekmez.

let selectedOperation = "";
let selectedEndpoint = "";
let selectedFiles = [];

const operationMap = {
    "PDF → JPG": "pdf-to-jpg",
    "PDF → PNG": "pdf-to-png",
    "PDF → Excel": "pdf-to-excel",
    "PDF → Word": "pdf-to-word",
    "PDF → PPT": "pdf-to-ppt",
    "PDF → TXT": "pdf-to-txt",
    "PDF → OCR": "pdf-to-ocr",

    "PDF Birleştir": "merge-pdf",
    "PDF Böl": "split-pdf",
    "PDF Sayfa Sil": "delete-pdf-pages",
    "PDF Sayfa Döndür": "rotate-pdf-pages",
    "PDF Sayfa Numarası Ekle": "add-page-numbers",
    "PDF Filigran Ekle": "add-watermark",

    "Resim → PDF": "image-to-pdf",
    "Resim → Word": "image-to-word",
    "Resim → Excel": "image-to-excel",
    "Resim → OCR": "image-to-ocr",

    "Word → PDF": "word-to-pdf",
    "Word → Excel": "word-to-excel",
    "Word Birleştir": "merge-word",
    "Word Metin Değiştir": "word-replace-text",
    "Word → JPG": "word-to-jpg",
    "Word Resimleri Çıkar": "word-extract-images",
    "Word Bilgi": "word-info",

    "Excel → CSV": "excel-to-csv",
    "CSV → Excel": "csv-to-excel",
    "Excel → Word": "excel-to-word",
    "Excel Bilgi": "excel-info",
    "Excel → PDF": "excel-to-pdf",
    "Excel → JPG": "excel-to-jpg"
};

const excelOptions = document.getElementById("excelOptions");
const ocrOptions = document.getElementById("ocrOptions");
const fileInput = document.getElementById("fileInput");
const uploadBox = document.getElementById("uploadBox");
const startBtn = document.getElementById("startBtn");
const clearBtn = document.getElementById("clearBtn");
const fileList = document.getElementById("fileList");
const outputList = document.getElementById("outputList");

const progressFill = document.getElementById("progressFill");
const progressText = document.getElementById("progressText");
const progressPercent = document.getElementById("progressPercent");

const selectedOperationTitle = document.getElementById("selectedOperation");
const summaryOperation = document.getElementById("summaryOperation");
const summaryCount = document.getElementById("summaryCount");
const summarySize = document.getElementById("summarySize");

const pdfOptions = document.getElementById("pdfOptions");
const splitOptions = document.getElementById("splitOptions");
const deleteOptions = document.getElementById("deleteOptions");
const rotateOptions = document.getElementById("rotateOptions");
const pageNumberOptions = document.getElementById("pageNumberOptions");
const watermarkOptions = document.getElementById("watermarkOptions");

const historyBtn = document.getElementById("historyBtn");
const historyPanel = document.getElementById("historyPanel");
const closeHistoryBtn = document.getElementById("closeHistoryBtn");
const historyList = document.getElementById("historyList");
const themeBtn = document.getElementById("themeBtn");
const pdfEditCard = document.getElementById("pdfEditCard");
const pdfWorkflowCard = document.getElementById("pdfWorkflowCard");

document.querySelectorAll("[data-operation]").forEach(item => {
    item.addEventListener("click", function (e) {
        e.preventDefault();

        selectedOperation = this.dataset.operation;
        selectedEndpoint = operationMap[selectedOperation] || "";

        document.querySelectorAll("[data-operation]").forEach(el => {
            el.classList.remove("active-tool");
        });

        this.classList.add("active-tool");

        selectedOperationTitle.innerText = selectedOperation;
        summaryOperation.innerText = selectedOperation;

        hideAllOptions();
        showOperationOptions(selectedOperation);
        updateRightSettingsPanel(selectedOperation);
        updateSummary();
        updateStartBtn();
    });
});

function hideAllOptions() {
    if (pdfOptions) pdfOptions.style.display = "none";
    if (splitOptions) splitOptions.style.display = "none";
    if (deleteOptions) deleteOptions.style.display = "none";
    if (rotateOptions) rotateOptions.style.display = "none";
    if (pageNumberOptions) pageNumberOptions.style.display = "none";
    if (watermarkOptions) watermarkOptions.style.display = "none";
    if (excelOptions) excelOptions.style.display = "none";
    if (ocrOptions) ocrOptions.style.display = "none";
}

function showOperationOptions(operation) {
    if (operation === "PDF Böl") {
        if (pdfOptions) pdfOptions.style.display = "block";
        if (splitOptions) splitOptions.style.display = "block";
    }

    if (operation === "PDF Sayfa Sil") {
        if (pdfOptions) pdfOptions.style.display = "block";
        if (deleteOptions) deleteOptions.style.display = "block";
    }

    if (operation === "PDF Sayfa Döndür") {
        if (pdfOptions) pdfOptions.style.display = "block";
        if (rotateOptions) rotateOptions.style.display = "block";
    }

    if (operation === "PDF Sayfa Numarası Ekle") {
        if (pdfOptions) pdfOptions.style.display = "block";
        if (pageNumberOptions) pageNumberOptions.style.display = "block";
    }

    if (operation === "PDF Filigran Ekle") {
        if (pdfOptions) pdfOptions.style.display = "block";
        if (watermarkOptions) watermarkOptions.style.display = "block";
    }

    if (operation === "Excel → PDF" || operation === "Excel → JPG") {
        if (excelOptions) excelOptions.style.display = "block";
    }
    if (["PDF → OCR", "Resim → OCR", "Resim → Word", "Resim → Excel"].includes(operation)) {
        if (ocrOptions) ocrOptions.style.display = "block";
    }
}

fileInput.addEventListener("change", function () {
    selectedFiles = Array.from(fileInput.files);
    renderFileList();
    updateSummary();
    updateStartBtn();
    setProgress(0, "Dosyalar hazır");
});

uploadBox.addEventListener("dragover", function (e) {
    e.preventDefault();
    uploadBox.classList.add("drag-active");
});

uploadBox.addEventListener("dragleave", function () {
    uploadBox.classList.remove("drag-active");
});

uploadBox.addEventListener("drop", function (e) {
    e.preventDefault();
    uploadBox.classList.remove("drag-active");

    selectedFiles = Array.from(e.dataTransfer.files);
    renderFileList();
    updateSummary();
    updateStartBtn();
    setProgress(0, "Dosyalar hazır");
});

clearBtn.addEventListener("click", function () {
    selectedFiles = [];
    fileInput.value = "";
    renderFileList();
    updateSummary();
    updateStartBtn();
    outputList.innerHTML = `<p class="empty-text">Henüz çıktı oluşturulmadı.</p>`;
    setProgress(0, "Hazır");
});

function setStartBtnLoading(loading) {
    if (loading) {
        startBtn.disabled = true;
        startBtn.dataset.originalText = startBtn.innerText;
        startBtn.innerText = "⏳ İşleniyor...";
        startBtn.style.opacity = "0.75";
        startBtn.style.cursor = "not-allowed";
    } else {
        startBtn.innerText = startBtn.dataset.originalText || "▶ İşlemi Başlat";
        updateStartBtn();
    }
}

startBtn.addEventListener("click", async function () {
    if (selectedFiles.length === 0) {
        showErrorModal("Dosya Seçilmedi", "Lütfen önce bir dosya seçin.");
        return;
    }

    if (!selectedOperation) {
        showErrorModal("İşlem Seçilmedi", "Lütfen soldaki menüden bir işlem seçin.");
        return;
    }

    if (selectedOperation.startsWith("PDF") && selectedOperation !== "PDF Düzenleme" &&
        !selectedFiles.every(file => file.name.toLowerCase().endsWith(".pdf"))) {
        showErrorModal("Yanlış Dosya Türü", "Bu işlem için yalnızca PDF dosyası yükleyebilirsiniz.");
        return;
    }

    if (selectedOperation.startsWith("Word") &&
        !selectedFiles.every(file => file.name.toLowerCase().endsWith(".docx"))) {
        showErrorModal("Yanlış Dosya Türü", "Bu işlem için yalnızca Word (.docx) dosyası yükleyebilirsiniz.");
        return;
    }

    if (selectedOperation === "CSV → Excel") {
        if (!selectedFiles.every(file => file.name.toLowerCase().endsWith(".csv"))) {
            showErrorModal("Yanlış Dosya Türü", "Bu işlem için yalnızca CSV dosyası yükleyebilirsiniz.");
            return;
        }
    } else if (selectedOperation.startsWith("Excel") &&
        !selectedFiles.every(file =>
            file.name.toLowerCase().endsWith(".xlsx") ||
            file.name.toLowerCase().endsWith(".xlsm") ||
            file.name.toLowerCase().endsWith(".xls")
        )) {
        showErrorModal("Yanlış Dosya Türü", "Bu işlem için yalnızca Excel (.xlsx, .xlsm, .xls) dosyası yükleyebilirsiniz.");
        return;
    }

    if (selectedOperation === "Resim → PDF" || selectedOperation === "Resim → Word" ||
        selectedOperation === "Resim → Excel" || selectedOperation === "Resim → OCR") {
        const allowed = ["jpg","jpeg","png","webp","bmp","tiff","tif","gif"];
        if (!selectedFiles.every(f => allowed.includes(f.name.split(".").pop().toLowerCase()))) {
            showErrorModal("Yanlış Dosya Türü", "Bu işlem için yalnızca görsel dosyası (JPG, PNG, WEBP vb.) yükleyebilirsiniz.");
            return;
        }
    }

    if (selectedOperation === "PDF Düzenleme") {
        await applyPdfWorkflow();
        return;
    }
    await normalConvert();
});

const extColors = {
    PDF: "#ef4444", DOCX: "#2563eb", DOC: "#2563eb",
    XLSX: "#16a34a", XLS: "#16a34a", XLSM: "#16a34a",
    CSV: "#0891b2", JPG: "#d97706", JPEG: "#d97706",
    PNG: "#7c3aed", WEBP: "#7c3aed", TXT: "#64748b",
    PPTX: "#ea580c", PPT: "#ea580c"
};

const extIcons = {
    PDF: "📄", DOCX: "📘", DOC: "📘", XLSX: "📗", XLS: "📗", XLSM: "📗",
    CSV: "📊", JPG: "🖼️", JPEG: "🖼️", PNG: "🖼️", WEBP: "🖼️",
    TXT: "📝", PPTX: "📑", PPT: "📑"
};

function renderFileList() {
    if (selectedFiles.length === 0) {
        fileList.innerHTML = `<p class="empty-text">Henüz dosya seçilmedi.</p>`;
        return;
    }

    fileList.innerHTML = selectedFiles.map((file, index) => {
        const ext = file.name.split(".").pop().toUpperCase();
        const color = extColors[ext] || "#64748b";
        const icon = extIcons[ext] || "📎";
        const shortName = file.name.length > 38 ? file.name.slice(0, 35) + "…" : file.name;

        return `
            <div class="file-item">
                <div class="file-icon-name">
                    <span class="file-type-icon">${icon}</span>
                    <span class="file-name" title="${file.name}">${shortName}</span>
                </div>
                <span class="file-badge" style="background:${color}15;color:${color};border:1px solid ${color}40">${ext}</span>
                <span class="file-size">${formatSize(file.size)}</span>
                <span class="file-status ready">Hazır</span>
                <button class="file-remove-btn" onclick="removeFile(${index})" title="Kaldır">✕</button>
            </div>
        `;
    }).join("");
}

window.removeFile = function(index) {
    selectedFiles.splice(index, 1);
    renderFileList();
    updateSummary();
};

function updateSummary() {
    summaryOperation.innerText = selectedOperation || "—";
    summaryCount.innerText = selectedFiles.length;

    const totalSize = selectedFiles.reduce((total, file) => total + file.size, 0);
    summarySize.innerText = formatSize(totalSize);
}

function setProgress(percent, text) {
    progressFill.style.width = percent + "%";
    progressPercent.innerText = percent + "%";
    progressText.innerText = text;

    const note = document.querySelector(".progress-note");
    if (!note) return;
    if (percent === 0 && text === "Hazır") {
        note.innerText = "Hazır durumda. İşlem başlatmak için dosya seçin ve bir işlem belirleyin.";
    } else if (percent === 0 && text === "Dosyalar hazır") {
        note.innerText = "Dosyalar yüklendi. Sol panelden bir işlem seçin, ardından başlatın.";
    } else if (percent > 0 && percent < 100) {
        note.innerText = "İşlem devam ediyor, lütfen bekleyin...";
    } else if (percent === 100) {
        note.innerText = "İşlem başarıyla tamamlandı. Dosya indirildi.";
    }
}

function formatSize(bytes) {
    if (!bytes) return "0 B";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function collectOptions() {
    const ocrLang = document.getElementById("ocrLang")?.value || "tur+eng";
    const orientationRadio = document.querySelector('input[name="excelOrientation"]:checked');
    return {
        ocrLang,
        orientation: orientationRadio ? orientationRadio.value : "portrait"
    };
}

function downloadBlob(blob, fileName) {
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => window.URL.revokeObjectURL(url), 4000);
}

function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

let isProcessing = false;

async function runLocalJob(endpoint, options, operationLabel) {
    if (isProcessing) return;
    if (!window.DocEngine) {
        showErrorModal("Hata", "Dönüştürme motoru yüklenemedi. Sayfayı yenileyip tekrar deneyin.");
        return;
    }

    isProcessing = true;
    setStartBtnLoading(true);
    setProgress(3, "İşlem başlatılıyor...");
    outputList.innerHTML = `<p>${escapeHtml(operationLabel)} işlemi yapılıyor...</p>`;

    const files = selectedFiles.slice();

    try {
        let lastPct = 3;
        const outputs = await window.DocEngine.run(endpoint, files, options, (pct, msg) => {
            pct = Math.max(lastPct, Math.min(99, Math.round(pct)));
            lastPct = pct;
            setProgress(pct, msg || "İşleniyor...");
        });

        const result = await window.DocEngine.packageOutputs(outputs, getOutputFileName(endpoint));
        downloadBlob(result.blob, result.name);

        addLocalHistory(operationLabel, files.map(f => f.name), result.name);
        setProgress(100, "Tamamlandı");
        showNotification(`${escapeHtml(result.name)} başarıyla indirildi.`, "success");

        const detail = outputs.length > 1
            ? `${outputs.length} dosya · ${formatSize(result.blob.size)}`
            : formatSize(result.blob.size);
        outputList.innerHTML = `
            <div class="output-item success-item" style="cursor:pointer" title="Tekrar indirmek için tıklayın">
                <div class="output-check">✅</div>
                <div>
                    <strong>İşlem Tamamlandı</strong>
                    <p>${escapeHtml(operationLabel)}</p>
                    <small>${escapeHtml(result.name)} — ${detail}</small>
                </div>
            </div>
        `;
        outputList.querySelector(".output-item").addEventListener("click", () => downloadBlob(result.blob, result.name));
    } catch (error) {
        console.error(error);
        const msg = (error && error.message) ? error.message : "İşlem sırasında beklenmeyen bir hata oluştu.";
        showNotification(escapeHtml(msg), "error");
        outputList.innerHTML = `<p class="empty-text">${escapeHtml(msg)}</p>`;
        setProgress(0, "Hata oluştu");
    } finally {
        isProcessing = false;
        setStartBtnLoading(false);
    }
}

async function normalConvert() {
    const options = collectOptions();
    const singlePdfOps = ["split-pdf", "delete-pdf-pages", "rotate-pdf-pages", "add-page-numbers", "add-watermark"];

    if (singlePdfOps.includes(selectedEndpoint) && selectedFiles.length > 1) {
        showErrorModal("Tek Dosya Seçin", "Bu işlem için sadece 1 PDF seçmelisin.");
        return;
    }

    if (selectedEndpoint === "merge-pdf" && selectedFiles.length < 2) {
        showErrorModal("En Az 2 PDF", "Birleştirmek için en az 2 PDF dosyası seçin.");
        return;
    }

    if (selectedEndpoint === "merge-word" && selectedFiles.length < 2) {
        showErrorModal("En Az 2 Belge", "Birleştirmek için en az 2 Word dosyası seçin.");
        return;
    }

    if (selectedEndpoint === "delete-pdf-pages") {
        options.pages = document.getElementById("deletePages").value.trim();
        if (!options.pages) {
            showErrorModal("Sayfa Numarası", "Lütfen silinecek sayfa numaralarını yaz (ör. 1,3,5 veya 2-4).");
            return;
        }
    }

    if (selectedEndpoint === "rotate-pdf-pages") {
        options.pages = document.getElementById("rotatePages").value.trim();
        options.angle = document.getElementById("rotateAngle").value;
        if (!options.pages) {
            showErrorModal("Sayfa Numarası", "Lütfen döndürülecek sayfa numaralarını yaz (ör. 1,3,5 veya 2-4).");
            return;
        }
    }

    if (selectedEndpoint === "add-page-numbers") {
        options.position = document.getElementById("pageNumberPosition").value;
        options.textType = document.getElementById("pageNumberType").value;
    }

    if (selectedEndpoint === "add-watermark") {
        const wm = readWatermarkOptions();
        if (!wm.text && !wm.logoFile) {
            showErrorModal("Filigran", "Lütfen filigran metni yaz veya logo seç.");
            return;
        }
        Object.assign(options, wm);
    }

    await runLocalJob(selectedEndpoint, options, selectedOperation);
}

function readWatermarkOptions() {
    const logoInput = document.getElementById("watermarkLogo");
    return {
        text: document.getElementById("watermarkText").value.trim(),
        position: document.getElementById("watermarkPosition").value,
        angle: document.getElementById("watermarkAngle").value,
        fontSize: document.getElementById("watermarkFontSize").value,
        opacity: document.getElementById("watermarkOpacity").value,
        color: document.getElementById("watermarkColor").value,
        logoFile: logoInput && logoInput.files.length > 0 ? logoInput.files[0] : null
    };
}

function getOutputFileName(endpoint) {
    const names = {
        "pdf-to-jpg": "pdf_to_jpg_ciktilar.zip",
        "pdf-to-png": "pdf_to_png_ciktilar.zip",
        "pdf-to-word": "pdf_to_word_ciktilar.zip",
        "pdf-to-excel": "pdf_to_excel_ciktilar.zip",
        "pdf-to-ppt": "pdf_to_ppt_ciktilar.zip",
        "pdf-to-txt": "pdf_to_txt_ciktilar.zip",
        "pdf-to-ocr": "pdf_to_ocr_ciktilar.zip",
        "merge-pdf": "birlesmis_pdf.pdf",
        "merge-word": "birlesmis_word.docx",
        "split-pdf": "pdf_bolunmus.zip",
        "delete-pdf-pages": "sayfa_silindi.pdf",
        "rotate-pdf-pages": "pdf_donduruldu.pdf",
        "add-page-numbers": "sayfa_numarali.pdf",
        "add-watermark": "filigranli_pdf.pdf",
        "images-to-pdf": "resimler_pdf.pdf",
        "word-to-pdf": "word_pdf_cikti.zip",
        "word-to-excel": "word_excel_cikti.zip",
        "word-to-jpg": "word_jpg_cikti.zip",
        "word-extract-images": "word_resimler.zip",
        "excel-to-csv": "excel_csv_cikti.zip",
        "csv-to-excel": "csv_excel_cikti.zip",
        "excel-to-pdf": "excel_pdf_cikti.zip",
        "excel-to-word": "excel_word_cikti.zip",
        "excel-to-jpg": "excel_jpg_cikti.zip",
        "image-to-pdf": "resim_pdf_cikti.zip",
        "apply-pdf-workflow": "pdf_duzenlendi.pdf",
        "image-to-word": "resim_word_cikti.zip",
        "image-to-excel": "resim_excel_cikti.zip",
        "image-to-ocr": "resim_ocr_cikti.zip"
    };

    return names[endpoint] || "cikti.zip";
}

if (historyBtn) {
    historyBtn.addEventListener("click", async function (e) {
        e.preventDefault();
        historyPanel.classList.add("active");
        await loadHistory();
    });
}

if (closeHistoryBtn) {
    closeHistoryBtn.addEventListener("click", function () {
        historyPanel.classList.remove("active");
    });
}

const HISTORY_KEY = "docfusion_history";

function readLocalHistory() {
    try {
        const raw = localStorage.getItem(HISTORY_KEY);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list : [];
    } catch (e) {
        return [];
    }
}

function addLocalHistory(operation, inputFiles, outputFile) {
    try {
        const list = readLocalHistory();
        const now = new Date();
        const pad = n => String(n).padStart(2, "0");
        list.push({
            date: `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
            operation,
            input_files: inputFiles,
            output_file: outputFile
        });
        localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(-100)));
    } catch (e) { /* depolama kapalıysa geçmiş tutulmaz */ }
}

async function loadHistory() {
    const history = readLocalHistory();

    if (!history.length) {
        historyList.innerHTML = `<p class="empty-text">Henüz geçmiş yok.</p>`;
        return;
    }

    historyList.innerHTML = history.slice().reverse().map(item => `
        <div class="history-item">
            <h3>${escapeHtml(item.operation)}</h3>
            <p><b>Tarih:</b> ${escapeHtml(item.date)}</p>
            <p><b>Girdi:</b> ${escapeHtml((item.input_files || []).join(", "))}</p>
            <p><b>Çıktı:</b> ${escapeHtml(item.output_file || "—")}</p>
        </div>
    `).join("");
}

function safeGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function safeSet(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* depolama kapalı */ } }

function applyTheme(theme) {
    const isLight = theme === "light";
    document.body.classList.toggle("light", isLight);
    if (themeBtn) themeBtn.innerText = isLight ? "☽" : "☀";
    safeSet("theme", isLight ? "light" : "dark");
    const sel = document.getElementById("settingTheme");
    if (sel) sel.value = isLight ? "light" : "dark";
}

if (themeBtn) {
    if (safeGet("theme") === "light") applyTheme("light");
    themeBtn.addEventListener("click", function () {
        applyTheme(document.body.classList.contains("light") ? "dark" : "light");
    });
}

// ---------------- Ayarlar ----------------
const SETTINGS_KEY = "docfusion_settings";
const settingsPanel = document.getElementById("settingsPanel");

function readSettings() {
    try {
        return Object.assign({ ocrLang: "tur+eng", orientation: "portrait" }, JSON.parse(safeGet(SETTINGS_KEY) || "{}"));
    } catch (e) {
        return { ocrLang: "tur+eng", orientation: "portrait" };
    }
}

function saveSettings(patch) {
    safeSet(SETTINGS_KEY, JSON.stringify(Object.assign(readSettings(), patch)));
}

// Kayıtlı varsayılanları işlem ayarlarına uygula
function applyDefaultSettings() {
    const s = readSettings();
    const ocrSelect = document.getElementById("ocrLang");
    if (ocrSelect) ocrSelect.value = s.ocrLang;
    const radio = document.querySelector(`input[name="excelOrientation"][value="${s.orientation}"]`);
    if (radio) radio.checked = true;
}

function refreshSettingsPanel() {
    const s = readSettings();
    document.getElementById("settingTheme").value = document.body.classList.contains("light") ? "light" : "dark";
    document.getElementById("settingOcrLang").value = s.ocrLang;
    document.getElementById("settingOrientation").value = s.orientation;
    const count = readLocalHistory().length;
    document.getElementById("settingHistoryCount").innerText = count ? `(${count} kayıt)` : "(boş)";
}

if (settingsPanel) {
    applyDefaultSettings();

    document.getElementById("settingsBtn")?.addEventListener("click", function (e) {
        e.preventDefault();
        historyPanel?.classList.remove("active");
        refreshSettingsPanel();
        settingsPanel.classList.add("active");
    });

    document.getElementById("closeSettingsBtn").addEventListener("click", function () {
        settingsPanel.classList.remove("active");
    });

    document.getElementById("settingTheme").addEventListener("change", function () {
        applyTheme(this.value);
    });

    document.getElementById("settingOcrLang").addEventListener("change", function () {
        saveSettings({ ocrLang: this.value });
        applyDefaultSettings();
        showNotification("Varsayılan OCR dili kaydedildi.", "success");
    });

    document.getElementById("settingOrientation").addEventListener("change", function () {
        saveSettings({ orientation: this.value });
        applyDefaultSettings();
        showNotification("Varsayılan Excel sayfa yönü kaydedildi.", "success");
    });

    document.getElementById("clearHistoryBtn").addEventListener("click", function () {
        if (!readLocalHistory().length) {
            showNotification("Geçmiş zaten boş.", "info");
            return;
        }
        if (!confirm("Tüm işlem geçmişi silinsin mi? Bu işlem geri alınamaz.")) return;
        try { localStorage.removeItem(HISTORY_KEY); } catch (e) {}
        refreshSettingsPanel();
        loadHistory();
        showNotification("İşlem geçmişi temizlendi.", "success");
    });

    historyBtn?.addEventListener("click", function () {
        settingsPanel.classList.remove("active");
    });
}

updateSummary();
updateRightSettingsPanel("");
updateStartBtn();

function updateStartBtn() {
    const ready = selectedOperation && selectedFiles.length > 0;
    startBtn.disabled = !ready;
    startBtn.style.opacity = ready ? "1" : "0.5";
    startBtn.style.cursor = ready ? "pointer" : "not-allowed";
}

document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
        const histPanel = document.getElementById("historyPanel");
        const infoModal = document.getElementById("infoModal");
        const errorModal = document.getElementById("errorModal");
        if (histPanel?.classList.contains("active")) histPanel.classList.remove("active");
        document.getElementById("settingsPanel")?.classList.remove("active");
        if (infoModal?.classList.contains("active")) infoModal.classList.remove("active");
        if (errorModal?.style.display === "flex") errorModal.style.display = "none";
    }
});

async function applyPdfWorkflow() {
    if (selectedFiles.length !== 1) {
        showErrorModal("Tek Dosya Seçin", "PDF düzenleme işlemleri için sadece 1 PDF seçmelisin.");
        return;
    }

    if (!selectedFiles[0].name.toLowerCase().endsWith(".pdf")) {
        showErrorModal("Yanlış Dosya Türü", "PDF düzenleme işlemleri için PDF dosyası seçmelisin.");
        return;
    }

    const checkDeletePages = document.getElementById("checkDeletePages");
    const checkRotatePages = document.getElementById("checkRotatePages");
    const checkPageNumbers = document.getElementById("checkPageNumbers");
    const checkWatermark = document.getElementById("checkWatermark");

    const options = {
        deleteEnabled: checkDeletePages.checked,
        deletePages: document.getElementById("deletePages").value.trim(),
        rotateEnabled: checkRotatePages.checked,
        rotatePages: document.getElementById("rotatePages").value.trim(),
        rotateAngle: document.getElementById("rotateAngle").value,
        pageNumberEnabled: checkPageNumbers.checked,
        pageNumberType: document.getElementById("pageNumberType").value,
        pageNumberPosition: document.getElementById("pageNumberPosition").value,
        watermarkEnabled: checkWatermark.checked,
        watermark: readWatermarkOptions()
    };

    if (!options.deleteEnabled && !options.rotateEnabled && !options.pageNumberEnabled && !options.watermarkEnabled) {
        showErrorModal("İşlem Seçilmedi", "En az bir düzenleme işlemi işaretlemelisin.");
        return;
    }

    if (options.deleteEnabled && !options.deletePages) {
        showErrorModal("Sayfa Numarası", "Sayfa Sil seçiliyse silinecek sayfaları yazmalısın.");
        return;
    }

    if (options.rotateEnabled && !options.rotatePages) {
        showErrorModal("Sayfa Numarası", "Sayfa Döndür seçiliyse döndürülecek sayfaları yazmalısın.");
        return;
    }

    if (options.watermarkEnabled && !options.watermark.text && !options.watermark.logoFile) {
        showErrorModal("Filigran", "Filigran seçiliyse filigran metni yazmalı veya logo seçmelisin.");
        return;
    }

    await runLocalJob("apply-pdf-workflow", options, "PDF Düzenleme");
}

function updateRightSettingsPanel(operation) {
    const panel = document.getElementById("pdfWorkflowCard");
    if (!panel) return;

    panel.style.display = operation === "PDF Düzenleme" ? "block" : "none";
}

document.addEventListener("DOMContentLoaded", function () {
    const pdfEditCard = document.getElementById("pdfEditCard");

    updateRightSettingsPanel("");

    if (pdfEditCard) {
        pdfEditCard.addEventListener("click", function () {
            selectedOperation = "PDF Düzenleme";
            selectedEndpoint = "apply-pdf-workflow";

            selectedOperationTitle.innerText = "PDF Düzenleme";
            summaryOperation.innerText = "PDF Düzenleme";

            updateRightSettingsPanel("PDF Düzenleme");
            updateSummary();
        });
    }
});

function showNotification(message, type = "info") {
    let container = document.getElementById("toastContainer");
    if (!container) {
        container = document.createElement("div");
        container.id = "toastContainer";
        document.body.appendChild(container);
    }

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
        <span class="toast-icon">${type === "error" ? "❌" : type === "success" ? "✅" : "ℹ️"}</span>
        <span class="toast-msg">${message}</span>
        <button class="toast-close" onclick="this.parentElement.remove()">✕</button>
    `;
    container.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add("toast-show"));
    setTimeout(() => {
        toast.classList.remove("toast-show");
        setTimeout(() => toast.remove(), 300);
    }, 4500);
}
function showErrorModal(title, message) {
    let modal = document.getElementById("errorModal");

    if (!modal) {
        modal = document.createElement("div");
        modal.id = "errorModal";
        modal.className = "error-modal-overlay";
        modal.innerHTML = `
            <div class="error-modal">
                <div class="error-icon">⚠️</div>
                <h2 id="errorModalTitle"></h2>
                <p id="errorModalMessage"></p>
                <button onclick="closeErrorModal()">Tamam</button>
            </div>
        `;
        document.body.appendChild(modal);
    }

    document.getElementById("errorModalTitle").innerText = title;
    document.getElementById("errorModalMessage").innerText = message;
    modal.style.display = "flex";
}

function closeErrorModal() {
    const modal = document.getElementById("errorModal");
    if (modal) modal.style.display = "none";
}




function closePdfEditPanel() {
    const panel = document.getElementById("pdfWorkflowCard");
    if (panel) {
        panel.style.display = "none";
    }
}
function openPdfEditPanel() {
    selectedOperation = "PDF Düzenleme";
    selectedEndpoint = "apply-pdf-workflow";

    selectedOperationTitle.innerText = "PDF Düzenleme";
    summaryOperation.innerText = "PDF Düzenleme";

    updateRightSettingsPanel("PDF Düzenleme");
    updateSummary();
}

