document.addEventListener("DOMContentLoaded", function () {
    const infoModal = document.getElementById("infoModal");
    const closeInfoModal = document.getElementById("closeInfoModal");
    const infoOkBtn = document.getElementById("infoOkBtn");

    const infoIcon = document.getElementById("infoIcon");
    const infoTitle = document.getElementById("infoTitle");
    const infoDescription = document.getElementById("infoDescription");
    const infoList = document.getElementById("infoList");

    let activeCategory = "";

    const modalContents = {
        "PDF Düzenleme": {
            icon: "📄",
            title: "PDF Düzenleme",
            description: "PDF dosyalarınızı birleştirebilir, bölebilir, sayfa silebilir, döndürebilir, sayfa numarası ve filigran ekleyebilirsiniz.",
            items: [
                "PDF birleştirme",
                "PDF bölme",
                "Sayfa silme ve döndürme",
                "Sayfa numarası ekleme",
                "Yazı veya logo filigranı"
            ]
        },
        "Excel Dönüştürme": {
            icon: "📊",
            title: "Excel Dönüştürme",
            description: "Excel ve CSV dosyalarınızı farklı formatlara dönüştürebilir, PDF veya Word çıktısı alabilirsiniz.",
            items: [
                "Excel → PDF",
                "Excel → CSV",
                "CSV → Excel",
                "Excel → Word",
                "Excel → JPG"
            ]
        },
        "PDF Dönüştürme": {
            icon: "🔄",
            title: "PDF Dönüştürme",
            description: "PDF dosyalarınızı Word, Excel, PowerPoint, JPG, TXT ve OCR formatlarına hızlı şekilde dönüştürebilirsiniz.",
            items: [
                "PDF → Word",
                "PDF → Excel",
                "PDF → PowerPoint",
                "PDF → JPG / PNG",
                "PDF → TXT",
                "PDF → OCR aranabilir PDF"
        ]
    },
        "Görsel Dönüştürme": {
            icon: "🖼️",
            title: "Görsel Dönüştürme",
            description: "JPG, PNG ve diğer görsellerinizi PDF, Word, Excel veya OCR çıktısına dönüştürebilirsiniz.",
            items: [
                "Resim → PDF",
                "Resim → Word",
                "Resim → Excel",
                "Resim → OCR",
                "JPG / PNG / WEBP dönüşümleri"
            ]
        }
    };

    if (!infoModal) return;

    document.querySelectorAll(".category-card").forEach(card => {
        card.addEventListener("click", function () {
            const title = this.querySelector("h3")?.innerText.trim();

            if (!modalContents[title]) return;
            activeCategory = title;

            const data = modalContents[title];

            infoIcon.innerText = data.icon;
            infoTitle.innerText = data.title;
            infoDescription.innerText = data.description;

            infoList.innerHTML = data.items
                .map(item => `<div>✅ ${item}</div>`)
                .join("");

            infoModal.classList.add("active");
        });
    });

    closeInfoModal?.addEventListener("click", () => {
        infoModal.classList.remove("active");
    });

    infoOkBtn?.addEventListener("click", () => {
        infoModal.classList.remove("active");

        if (activeCategory === "PDF Düzenleme") {
            openPdfEditPanel();
        } else {
            closePdfEditPanel();
        }
    });

    infoModal.addEventListener("click", function (e) {
        if (e.target === infoModal) {
            infoModal.classList.remove("active");
        }
    });
});