/**
 * Versão exibida na interface.
 *
 * O valor real é injetado pelo Vite (`define: __APP_VERSION__`) a partir do
 * `package.json` no momento do build, então basta atualizar a versão em
 * `package.json` e `public/manifest.json` — a interface acompanha sozinha.
 */
declare const __APP_VERSION__: string;

export const APP_VERSION: string = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
