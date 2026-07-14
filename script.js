const API_URL = (window.APP_CONFIG && window.APP_CONFIG.API_URL) || "http://127.0.0.1:8001";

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

const progressEndpoints = {
    "pdf-to-jpg": "pdf-to-jpg-start",
    "pdf-to-png": "pdf-to-png-start",
    "pdf-to-word": "pdf-to-word-start",
    "pdf-to-excel": "pdf-to-excel-start",
    "pdf-to-ocr": "pdf-to-ocr-start",

    "excel-to-pdf": "excel-to-pdf-start",
    "excel-to-word": "excel-to-word-start",
    "excel-to-csv": "excel-to-csv-start",
    "excel-to-jpg": "excel-to-jpg-start",

    "image-to-word": "image-to-word-start",
    "image-to-excel": "image-to-excel-start"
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

    if (operation === "Excel → PDF") {
        if (excelOptions) excelOptions.style.display = "block";
    }
    if (operation === "PDF → OCR") {
        if (ocrOptions) ocrOptions.style.display = "block";
    }
    if (operation === "Resim → OCR") {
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

let activeProgressTimer = null;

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
    if (progressEndpoints[selectedEndpoint]) {
        await startProgressJob();
    } else {
        await normalConvert();
    }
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

async function startProgressJob() {
    const formData = new FormData();

    selectedFiles.forEach(file => {
        formData.append("files", file);
    });


    if (selectedEndpoint === "excel-to-pdf" || selectedEndpoint === "excel-to-jpg") {
        const orientationRadio = document.querySelector('input[name="excelOrientation"]:checked');
        const selectedOrientation = orientationRadio ? orientationRadio.value : "portrait";
        formData.append("orientation", selectedOrientation);
}

    if (selectedEndpoint === "pdf-to-ocr") {
        const ocrLang = document.getElementById("ocrLang")?.value || "tur";
        formData.append("ocr_lang", ocrLang);
    }



    setStartBtnLoading(true);
    setProgress(5, "İşlem başlatılıyor...");
    outputList.innerHTML = `<p>${selectedOperation} işlemi başlatıldı...</p>`;

    try {
        const response = await fetch(`${API_URL}/${progressEndpoints[selectedEndpoint]}`, {
            method: "POST",
            body: formData
        });

        const data = await response.json();

        if (!data.job_id) {
            showErrorModal("Hata", "İşlem başlatılamadı. Sunucu yanıt vermedi.");
            setProgress(0, "Hata oluştu");
            setStartBtnLoading(false);
            return;
        }

        checkProgress(data.job_id);

    } catch (error) {
        showNotification("İşlem başlatılamadı. Sunucu bağlantısını kontrol edin.", "error");
        setProgress(0, "Hata oluştu");
        setStartBtnLoading(false);
    }
}



async function checkProgress(jobId) {
    if (activeProgressTimer) clearInterval(activeProgressTimer);

    activeProgressTimer = setInterval(async function () {
        try {
            let progressUrl = `${API_URL}/progress/${jobId}`;

            if (selectedEndpoint.startsWith("excel-")) {
                progressUrl = `${API_URL}/excel-progress/${jobId}`;
            } else if (selectedEndpoint.startsWith("image-")) {
                progressUrl = `${API_URL}/image-progress/${jobId}`;
            }

            const response = await fetch(progressUrl);
            const data = await response.json();

            setProgress(data.progress || 0, data.message || "İşleniyor...");

            if (data.status === "done") {
                clearInterval(activeProgressTimer);
                activeProgressTimer = null;
                setStartBtnLoading(false);

                if (data.download_url) {
                    const a = document.createElement("a");
                    a.href = data.download_url;
                    a.download = "";
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                }

                const fname = getOutputFileName(selectedEndpoint);
                showNotification(`${fname} başarıyla indirildi.`, "success");
                outputList.innerHTML = `
                    <div class="output-item success-item">
                        <div class="output-check">✅</div>
                        <div>
                            <strong>İşlem Tamamlandı</strong>
                            <p>${selectedOperation}</p>
                            <small>${fname}</small>
                        </div>
                    </div>
                `;
                setProgress(100, "Tamamlandı");
            }

            if (data.status === "error") {
                clearInterval(activeProgressTimer);
                activeProgressTimer = null;
                setStartBtnLoading(false);
                showNotification("İşlem sırasında bir hata oluştu. Lütfen dosyalarınızı kontrol edip tekrar deneyin.", "error");
                setProgress(0, "Hata oluştu");
            }

        } catch (error) {
            clearInterval(activeProgressTimer);
            activeProgressTimer = null;
            setStartBtnLoading(false);
            showNotification("Sunucu ile bağlantı kurulamadı.", "error");
            setProgress(0, "Hata oluştu");
        }
    }, 1200);
}

async function normalConvert() {
    const formData = new FormData();

    if (
        selectedEndpoint === "split-pdf" ||
        selectedEndpoint === "delete-pdf-pages" ||
        selectedEndpoint === "rotate-pdf-pages" ||
        selectedEndpoint === "add-page-numbers" ||
        selectedEndpoint === "add-watermark"
    ) {
        if (selectedFiles.length > 1) {
            alert("Bu işlem için sadece 1 PDF seçmelisin.");
            return;
        }

        formData.append("file", selectedFiles[0]);

        if (selectedEndpoint === "delete-pdf-pages") {
            const pages = document.getElementById("deletePages").value.trim();
            if (!pages) {
                alert("Lütfen silinecek sayfa numaralarını yaz.");
                return;
            }
            formData.append("pages", pages);
        }

        if (selectedEndpoint === "rotate-pdf-pages") {
            const pages = document.getElementById("rotatePages").value.trim();
            const angle = document.getElementById("rotateAngle").value;

            if (!pages) {
                alert("Lütfen döndürülecek sayfa numaralarını yaz.");
                return;
            }

            formData.append("pages", pages);
            formData.append("angle", angle);
        }

        if (selectedEndpoint === "add-page-numbers") {
            formData.append("position", document.getElementById("pageNumberPosition").value);
            formData.append("text_type", document.getElementById("pageNumberType").value);
        }

        if (selectedEndpoint === "add-watermark") {
            const text = document.getElementById("watermarkText").value.trim();
            const logoInput = document.getElementById("watermarkLogo");

            if (!text && logoInput.files.length === 0) {
                alert("Lütfen filigran metni yaz veya logo seç.");
                return;
            }

            formData.append("watermark_text", text);
            formData.append("position", document.getElementById("watermarkPosition").value);
            formData.append("angle", document.getElementById("watermarkAngle").value);
            formData.append("font_size", document.getElementById("watermarkFontSize").value);
            formData.append("opacity", document.getElementById("watermarkOpacity").value);
            formData.append("color", document.getElementById("watermarkColor").value);

            if (logoInput.files.length > 0) {
                formData.append("logo_file", logoInput.files[0]);
            }
        }

    } else {
        const singleFileEndpoints = [
            "word-to-pdf", "word-to-excel", "word-to-jpg",
            "word-extract-images", "word-info",
            "excel-to-csv", "csv-to-excel", "excel-to-pdf",
            "excel-to-word", "excel-to-jpg", "excel-info"
        ];

        if (singleFileEndpoints.includes(selectedEndpoint)) {
            formData.append("file", selectedFiles[0]);
        } else {
            selectedFiles.forEach(file => {
                formData.append("files", file);
            });
        }
    }

    // Excel -> PDF için dikey/yatay seçimini dinamik alan yer (SABİT LANDSCAPE KALDIRILDI)
    if (selectedEndpoint === "excel-to-pdf") {
        const orientationRadio = document.querySelector('input[name="excelOrientation"]:checked');
        const selectedOrientation = orientationRadio ? orientationRadio.value : "portrait";
        formData.append("orientation", selectedOrientation);
    }

    setProgress(20, "Dosyalar yükleniyor...");
    outputList.innerHTML = `<p>İşlem yapılıyor...</p>`;

    try {
        const response = await fetch(`${API_URL}/${selectedEndpoint}`, {
            method: "POST",
            body: formData
        });

        setProgress(80, "Çıktı hazırlanıyor...");

        if (!response.ok) {
            const errorData = await response.json();
            showNotification(
                errorData.error || "İşlem başarısız oldu.",
                "error"
            );
            setProgress(0, "Hata oluştu");
            return;
        }

        const blob = await response.blob();
        const downloadUrl = window.URL.createObjectURL(blob);
        const fileName = getOutputFileName(selectedEndpoint);

        const a = document.createElement("a");
        a.href = downloadUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();

        window.URL.revokeObjectURL(downloadUrl);

        setProgress(100, "Tamamlandı");

        showNotification(`${fileName} başarıyla indirildi.`, "success");
        outputList.innerHTML = `
            <div class="output-item success-item">
                <div class="output-check">✅</div>
                <div>
                    <strong>İşlem Tamamlandı</strong>
                    <p>${selectedOperation}</p>
                    <small>${fileName}</small>
                </div>
            </div>
        `;

    } catch (error) {
        showNotification(
            "İşlem sırasında beklenmeyen bir hata oluştu.",
            "error"
        );
        setProgress(0, "Hata oluştu");
}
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
        "merge-word": "birlesmis_word.zip",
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

async function loadHistory() {
    try {
        const response = await fetch(`${API_URL}/history`);
        const history = await response.json();

        if (!history || history.length === 0) {
            historyList.innerHTML = `<p class="empty-text">Henüz geçmiş yok.</p>`;
            return;
        }

        historyList.innerHTML = history.reverse().map(item => {
            const outName = item.output_file
                ? item.output_file.replace(/\\/g, "/").split("/").pop()
                : "—";
            const inputs = item.input_files.map(f =>
                f.replace(/\\/g, "/").split("/").pop()
            ).join(", ");
            return `
            <div class="history-item">
                <h3>${item.operation}</h3>
                <p><b>Tarih:</b> ${item.date}</p>
                <p><b>Girdi:</b> ${inputs}</p>
                <p><b>Çıktı:</b> ${outName}</p>
            </div>
        `}).join("");

    } catch (error) {
        historyList.innerHTML = `<p class="empty-text">Geçmiş yüklenemedi.</p>`;
    }
}

if (themeBtn) {
    if (localStorage.getItem("theme") === "light") {
        document.body.classList.add("light");
        themeBtn.innerText = "☽";
    }
    themeBtn.addEventListener("click", function () {
        document.body.classList.toggle("light");
        const isLight = document.body.classList.contains("light");
        themeBtn.innerText = isLight ? "☽" : "☀";
        localStorage.setItem("theme", isLight ? "light" : "dark");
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
        if (infoModal?.classList.contains("active")) infoModal.classList.remove("active");
        if (errorModal?.style.display === "flex") errorModal.style.display = "none";
    }
});

async function applyPdfWorkflow() {
    if (selectedFiles.length !== 1) {
        alert("PDF düzenleme işlemleri için sadece 1 PDF seçmelisin.");
        return;
    }

    const file = selectedFiles[0];

    if (!file.name.toLowerCase().endsWith(".pdf")) {
        alert("PDF düzenleme işlemleri için PDF dosyası seçmelisin.");
        return;
    }

    const formData = new FormData();
    formData.append("file", file);

    const checkDeletePages = document.getElementById("checkDeletePages");
    const checkRotatePages = document.getElementById("checkRotatePages");
    const checkPageNumbers = document.getElementById("checkPageNumbers");
    const checkWatermark = document.getElementById("checkWatermark");

    formData.append("delete_enabled", checkDeletePages.checked ? "true" : "false");
    formData.append("delete_pages", document.getElementById("deletePages").value.trim());

    formData.append("rotate_enabled", checkRotatePages.checked ? "true" : "false");
    formData.append("rotate_pages", document.getElementById("rotatePages").value.trim());
    formData.append("rotate_angle", document.getElementById("rotateAngle").value);

    formData.append("page_number_enabled", checkPageNumbers.checked ? "true" : "false");
    formData.append("page_number_type", document.getElementById("pageNumberType").value);
    formData.append("page_number_position", document.getElementById("pageNumberPosition").value);

    formData.append("watermark_enabled", checkWatermark.checked ? "true" : "false");
    formData.append("watermark_text", document.getElementById("watermarkText").value.trim());
    formData.append("watermark_position", document.getElementById("watermarkPosition").value);
    formData.append("watermark_angle", document.getElementById("watermarkAngle").value);
    formData.append("watermark_font_size", document.getElementById("watermarkFontSize").value);
    formData.append("watermark_opacity", document.getElementById("watermarkOpacity").value);
    formData.append("watermark_color", document.getElementById("watermarkColor").value);
    const logoInput = document.getElementById("watermarkLogo");

    if (logoInput.files.length > 0) {
        formData.append("logo_file", logoInput.files[0]);
    }

    if (checkDeletePages.checked && !document.getElementById("deletePages").value.trim()) {
        alert("Sayfa Sil seçiliyse silinecek sayfaları yazmalısın.");
        return;
    }

    if (checkRotatePages.checked && !document.getElementById("rotatePages").value.trim()) {
        alert("Sayfa Döndür seçiliyse döndürülecek sayfaları yazmalısın.");
        return;
    }

    if (checkWatermark.checked && !document.getElementById("watermarkText").value.trim()) {
        alert("Filigran seçiliyse filigran metni yazmalısın.");
        return;
    }

    setProgress(20, "PDF düzenleme işlemleri uygulanıyor...");
    outputList.innerHTML = `<p>PDF düzenleme işlemleri uygulanıyor...</p>`;

    try {
        const response = await fetch(`${API_URL}/apply-pdf-workflow`, {
            method: "POST",
            body: formData
        });

        setProgress(80, "Çıktı hazırlanıyor...");

        if (!response.ok) {
            const errorData = await response.json();
            showNotification(
                errorData.error || "PDF düzenleme işlemi başarısız oldu.",
                "error"
            );
            setProgress(0, "Hata oluştu");
            return;
        }

        const blob = await response.blob();
        const downloadUrl = window.URL.createObjectURL(blob);

        const a = document.createElement("a");
        a.href = downloadUrl;
        a.download = "pdf_duzenlendi.pdf";
        document.body.appendChild(a);
        a.click();
        a.remove();

        window.URL.revokeObjectURL(downloadUrl);

        setProgress(100, "Tamamlandı");

        outputList.innerHTML = `
            <div class="output-item">
                <strong>✅ PDF düzenleme tamamlandı</strong><br>
                <small>İndirilen dosya: pdf_duzenlendi.pdf</small>
            </div>
        `;

    } catch (error) {
        alert("Hata detayı: " + error.message);
        setProgress(0, "Hata oluştu");
    }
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

checkSystemStatus();

async function checkSystemStatus() {
    const dot = document.getElementById("systemStatusDot");
    const title = document.getElementById("systemStatusTitle");
    const text = document.getElementById("systemStatusText");

    const backendStatus = document.getElementById("backendStatus");
    const ocrStatus = document.getElementById("ocrStatus");
    const pdfStatus = document.getElementById("pdfStatus");
    const wordStatus = document.getElementById("wordStatus");
    const excelStatus = document.getElementById("excelStatus");

    try {
        const response = await fetch(`${API_URL}/system-status`);
        const data = await response.json();

        if (response.ok) {
            dot.style.background = "#22c55e";
            title.innerText = "Sistem Hazır";
            text.innerText = "Tüm sistemler kontrol edildi";

            backendStatus.innerText = data.backend ? "🟢 Backend" : "🔴 Backend";
            ocrStatus.innerText = data.ocr ? "🟢 OCR" : "🔴 OCR";
            pdfStatus.innerText = data.pdf ? "🟢 PDF Engine" : "🔴 PDF Engine";
            wordStatus.innerText = data.word ? "🟢 Word Engine" : "🔴 Word Engine";
            excelStatus.innerText = data.excel ? "🟢 Excel Engine" : "🔴 Excel Engine";
        }

    } catch (error) {
        dot.style.background = "#ef4444";
        title.innerText = "Sistem Kapalı";
        text.innerText = "Backend bağlantısı yok";

        if (backendStatus) backendStatus.innerText = "🔴 Backend";
        if (ocrStatus) ocrStatus.innerText = "⚪ OCR";
        if (pdfStatus) pdfStatus.innerText = "⚪ PDF Engine";
        if (wordStatus) wordStatus.innerText = "⚪ Word Engine";
        if (excelStatus) excelStatus.innerText = "⚪ Excel Engine";
    }
}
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

