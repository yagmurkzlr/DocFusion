// DocFusion masaüstü uygulaması (Electron)
// frontend/ klasöründeki siteyi kendi penceresinde, tamamen çevrimdışı çalıştırır.
const { app, BrowserWindow, protocol, net, shell, Menu, session } = require("electron");
const path = require("path");
const { pathToFileURL } = require("url");

// Dosyalar "app://docfusion/..." adresinden sunulur. file:// yerine bu özel adres
// kullanıldığı için OCR motoru (Web Worker) ve PDF araçları sorunsuz çalışır.
protocol.registerSchemesAsPrivileged([
    { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);

const ROOT = app.isPackaged
    ? path.join(process.resourcesPath, "frontend")
    : path.join(__dirname, "..", "frontend");

const START_URL = "app://docfusion/index.html";

function serveFile(request) {
    const url = new URL(request.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel === "/" || rel === "") rel = "/index.html";
    const filePath = path.normalize(path.join(ROOT, rel));
    if (!filePath.startsWith(ROOT)) {
        return new Response("Erişim reddedildi", { status: 403 });
    }
    return net.fetch(pathToFileURL(filePath).toString());
}

function isInternal(url) {
    return url.startsWith("app://docfusion/");
}

function createWindow(url = START_URL) {
    const win = new BrowserWindow({
        width: 1440,
        height: 920,
        minWidth: 1000,
        minHeight: 680,
        title: "DocFusion",
        icon: path.join(ROOT, "assets", "icon-512.png"),
        backgroundColor: "#04050f",
        autoHideMenuBar: true,
        show: false,
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            spellcheck: false
        }
    });

    win.once("ready-to-show", () => win.show());

    // Yeni pencere isteği: uygulama içi sayfalar (ör. Yardım) yeni pencerede,
    // dış bağlantılar (e-posta, web) varsayılan programda açılır.
    win.webContents.setWindowOpenHandler(({ url: target }) => {
        if (isInternal(target)) {
            createWindow(target);
        } else if (/^(https?:|mailto:)/i.test(target)) {
            shell.openExternal(target);
        }
        return { action: "deny" };
    });

    win.webContents.on("will-navigate", (event, target) => {
        if (!isInternal(target)) {
            event.preventDefault();
            if (/^(https?:|mailto:)/i.test(target)) shell.openExternal(target);
        }
    });

    win.loadURL(url);
    return win;
}

// Aynı anda yalnızca bir kopya çalışsın
if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on("second-instance", () => {
        const [win] = BrowserWindow.getAllWindows();
        if (win) {
            if (win.isMinimized()) win.restore();
            win.focus();
        }
    });

    app.whenReady().then(() => {
        Menu.setApplicationMenu(null);
        protocol.handle("app", serveFile);

        // İndirmeler: "Farklı kaydet" penceresi İndirilenler klasöründe açılır
        session.defaultSession.on("will-download", (_event, item) => {
            item.setSaveDialogOptions({
                title: "Dosyayı kaydet",
                defaultPath: path.join(app.getPath("downloads"), item.getFilename())
            });
        });

        createWindow();

        app.on("activate", () => {
            if (BrowserWindow.getAllWindows().length === 0) createWindow();
        });
    });

    app.on("window-all-closed", () => {
        if (process.platform !== "darwin") app.quit();
    });
}
