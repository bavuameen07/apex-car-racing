// File names that are keys or credentials. The public/ folder is served to
// every player and copied into the build, so nothing matching this may be in it.
// Used by the dev server, the build and the game server.
export const SECRET_FILE = /(\.(pem|key|p12|pfx|ppk|keystore|jks)$)|(^|\/)(id_rsa|id_ed25519|\.env)([^/]*)$/i;

export function isSecretFile(name) {
  return SECRET_FILE.test(String(name).replace(/\\/g, '/'));
}
