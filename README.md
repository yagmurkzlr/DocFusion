# 🚀 DocFusion

İnternet bağlantısı gerektirmeyen, tek tıkla açılan belge dönüştürme ve PDF düzenleme uygulaması.
Tüm işlemler bilgisayarınızda yapılır; dosyalarınız internete gönderilmez.

## 📋 Özellikler

### PDF İşlemleri
- PDF → Word
- PDF → Excel
- PDF → PowerPoint
- PDF → JPG
- PDF → PNG
- PDF → TXT
- PDF → OCR (aranabilir PDF)

### PDF Düzenleme
- PDF Birleştirme
- PDF Bölme
- Sayfa Silme
- Sayfa Döndürme
- Sayfa Numarası Ekleme
- Filigran Ekleme (metin veya logo)

### Word İşlemleri
- Word → PDF
- Word → Excel
- Word → JPG
- Word Birleştirme
- Word Resimlerini Çıkarma

### Excel İşlemleri
- Excel → PDF
- Excel → Word
- Excel → JPG
- Excel → CSV
- CSV → Excel

### Görsel İşlemleri
- Görsel → PDF
- Görsel → Word
- Görsel → Excel
- Görsel → OCR (aranabilir PDF)

### ⚡ Ek Özellikler
- Türkçe ve İngilizce OCR
- Tamamen çevrimdışı çalışma
- Toplu dosya işleme
- İşlem geçmişi
- Gerçek zamanlı ilerleme takibi
- Açık / koyu tema
- Ayarlar (varsayılan OCR dili, Excel sayfa yönü)

## 🛠 Kullanılan Teknolojiler

- HTML, CSS, JavaScript
- Electron (masaüstü uygulaması)
- PDF.js ve pdf-lib (PDF okuma ve düzenleme)
- Tesseract.js (OCR)
- SheetJS (Excel)
- docx, Mammoth, docx-preview (Word)
- PptxGenJS (PowerPoint)
- JSZip, html2canvas

## 📁 Klasör Yapısı

- `frontend/`: uygulamanın arayüzü ve tüm dönüştürme kodu
- `desktop/`: Windows masaüstü uygulaması (Electron)
- `backend/`: önceki sürümün Python (FastAPI) sunucu kodu, artık kullanılmıyor

## ▶️ Kurulum

1. Sağdaki **Releases** bölümünden `DocFusion-Kurulum-1.0.0.exe` dosyasını indirin.
2. Dosyayı çalıştırıp kurun.
3. Masaüstündeki **DocFusion** simgesinden açın.

> Windows "bilgisayarınızı korudu" uyarısı verirse **Ek bilgi → Yine de çalıştır** deyin.

### Geliştiriciler için

Kurulum dosyasını koddan üretmek için [Node.js](https://nodejs.org/) gerekir:

    cd desktop
    npm install
    npm run dist

Kurulum dosyası `desktop/dist/` klasöründe oluşur.

## 🎯 Proje Amacı

PDF, Word, Excel ve görsel dosyalar üzerinde dönüştürme, OCR ve düzenleme işlemlerini tek bir uygulamada, internet bağlantısı olmadan, hızlı ve kullanıcı dostu bir şekilde yapmak.

## 💻 Geliştirici

Yağmur Kızıler

Başkent Üniversitesi  
Yönetim Bilişim Sistemleri
