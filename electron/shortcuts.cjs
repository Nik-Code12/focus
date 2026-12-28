// The installed app has no installer, so it looks after its own shortcuts: the first start puts one
// on the desktop and one in the Start menu, and later starts correct old ones. Windows also needs
// the Start menu entry, with the app's id, to show notifications.
const fs = require("node:fs");
const path = require("node:path");

/**
 * @param {object} options
 * @param {{ readShortcutLink: Function, writeShortcutLink: Function }} options.shell
 * @param {string} options.exe path of the running program
 * @param {string} options.icon
 * @param {string} options.appId
 * @param {string} options.startMenu folder of the user's Start menu programs
 * @param {string} options.desktop folder of the desktop
 */
function keepShortcuts({ shell, exe, icon, appId, startMenu, desktop }) {
  const link = {
    target: exe,
    args: "",
    cwd: path.dirname(exe),
    description: "Focus",
    icon,
    iconIndex: 0,
    appUserModelId: appId,
  };
  const inMenu = path.join(startMenu, "Focus.lnk");
  const onDesktop = path.join(desktop, "Focus.lnk");
  const same = (file) => {
    try {
      const { target, args, appUserModelId } = shell.readShortcutLink(file);
      return (
        target.toLowerCase() === exe.toLowerCase() &&
        !args &&
        appUserModelId === link.appUserModelId
      );
    } catch {
      return false;
    }
  };
  const write = (file) =>
    shell.writeShortcutLink(file, fs.existsSync(file) ? "replace" : "create", link);

  const firstStart = !fs.existsSync(inMenu);
  if (!same(inMenu)) write(inMenu);
  // Someone who deleted the desktop icon doesn't get it back.
  if ((firstStart || fs.existsSync(onDesktop)) && !same(onDesktop)) write(onDesktop);
}

module.exports = { keepShortcuts };
