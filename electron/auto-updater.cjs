const { app, dialog } = require("electron");
const { autoUpdater } = require("electron-updater");

const INITIAL_CHECK_DELAY_MS = 15 * 1000;
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

let initialCheckTimer = null;
let updateCheckTimer = null;
let installPromptedVersion = "";

function showMessageBox(getMainWindow, options) {
  const parent = getMainWindow();
  return parent && !parent.isDestroyed()
    ? dialog.showMessageBox(parent, options)
    : dialog.showMessageBox(options);
}

async function offerRestartAndInstall(info, getMainWindow) {
  const version = String(info?.version || "new");
  if (installPromptedVersion === version) return;
  installPromptedVersion = version;

  const result = await showMessageBox(getMainWindow, {
    type: "info",
    title: "更新已就绪",
    message: `Knowledge Browser ${version} 已下载完成`,
    detail: "可以立即重启并安装，也可以在本次退出应用时自动安装。",
    buttons: ["立即重启更新", "退出时安装"],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  });

  if (result.response === 0) {
    autoUpdater.quitAndInstall(false, true);
  }
}

function checkForUpdates() {
  void autoUpdater.checkForUpdates().catch((error) => {
    console.warn("[auto-update] Update check failed:", error);
  });
}

function startAutoUpdates(getMainWindow) {
  if (!app.isPackaged || initialCheckTimer || updateCheckTimer) return;
  if (!process.env.GH_TOKEN) {
    console.info("[auto-update] Disabled: private GitHub releases require GH_TOKEN.");
    return;
  }

  autoUpdater.logger = console;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("error", (error) => {
    console.warn("[auto-update] Updater error:", error);
  });

  autoUpdater.on("update-downloaded", (info) => {
    void offerRestartAndInstall(info, getMainWindow);
  });

  initialCheckTimer = setTimeout(() => {
    initialCheckTimer = null;
    checkForUpdates();
  }, INITIAL_CHECK_DELAY_MS);
  initialCheckTimer.unref?.();

  updateCheckTimer = setInterval(checkForUpdates, CHECK_INTERVAL_MS);
  updateCheckTimer.unref?.();
}

function stopAutoUpdates() {
  if (initialCheckTimer) {
    clearTimeout(initialCheckTimer);
    initialCheckTimer = null;
  }

  if (updateCheckTimer) {
    clearInterval(updateCheckTimer);
    updateCheckTimer = null;
  }
}

module.exports = {
  startAutoUpdates,
  stopAutoUpdates
};
