/**
 * dsh-plugin-image-wallpaper — host half.
 *
 * Browser-only plugin: the wallpaper UI lives in lib/client.js (Settings →
 * 自定义主题). The host row exists so the package becomes an entry of the
 * composed tree and the client-modules scan picks up its `dsh.client`
 * declaration; nothing is registered host-side.
 */
const name = "dsh-plugin-image-wallpaper";
const inject = [];

function apply() {
  // client-only plugin: nothing to register host-side
}

export { apply, inject, name };
