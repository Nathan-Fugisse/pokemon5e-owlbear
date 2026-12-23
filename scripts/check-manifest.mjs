#!/usr/bin/env node
/**
 * Validador do manifest da extensão.
 *
 * O Owlbear Rodeo recusa a extensão inteira (o card mostra "Unable to load
 * extension") quando o manifest viola o esquema dele. O caso que quebrou a
 * versão 2.4.1 foi o `description` com 133 caracteres: o limite é 128.
 *
 * Este script roda antes do build (`npm run build`) e antes do `npm run check`,
 * então um manifest inválido derruba o deploy em vez de derrubar a extensão.
 *
 * Uso: node scripts/check-manifest.mjs
 */

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const profile = process.argv[2] === "--plain" ? "plain" : "color";
const paint = (code, text) => (profile === "plain" ? text : `\u001b[${code}m${text}\u001b[0m`);
const red = (text) => paint("31", text);
const yellow = (text) => paint("33", text);
const green = (text) => paint("32", text);

const errors = [];
const warnings = [];

/** Limite documentado do esquema do Owlbear Rodeo. */
const LIMITS = {
  description: 128,
  // Limites preventivos (o Owlbear não detalha todos na mensagem de erro).
  name: 50,
  author: 50,
  actionTitle: 32,
};

function readJson(path) {
  const full = join(root, path);
  if (!existsSync(full)) {
    errors.push(`arquivo inexistente: ${path}`);
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(full, "utf8"));
  } catch (error) {
    errors.push(`${path} não é JSON válido: ${error.message}`);
    return undefined;
  }
}

const manifest = readJson("public/manifest.json");
const pkg = readJson("package.json");

if (manifest) {
  const required = ["name", "version", "manifest_version", "author", "icon", "action"];
  for (const key of required) {
    if (manifest[key] === undefined) errors.push(`campo obrigatório ausente: "${key}"`);
  }

  if (manifest.manifest_version !== 1) {
    errors.push(`"manifest_version" deve ser 1 (encontrado: ${JSON.stringify(manifest.manifest_version)})`);
  }

  if (typeof manifest.version !== "string" || !/^\d+\.\d+\.\d+$/.test(manifest.version)) {
    errors.push(`"version" deve ser semver no formato x.y.z (encontrado: ${JSON.stringify(manifest.version)})`);
  }

  if (typeof manifest.description !== "string") {
    errors.push('"description" precisa ser string');
  } else {
    const length = manifest.description.length;
    if (length > LIMITS.description) {
      errors.push(`"description" tem ${length} caracteres; o Owlbear aceita no máximo ${LIMITS.description}.`);
    }
    if (length > LIMITS.description - 8) {
      warnings.push(`"description" com ${length} caracteres está muito perto do limite de ${LIMITS.description}.`);
    }
  }

  for (const [field, limit] of [["name", LIMITS.name], ["author", LIMITS.author]]) {
    const value = manifest[field];
    if (typeof value === "string" && value.length > limit) {
      warnings.push(`"${field}" tem ${value.length} caracteres (recomendado até ${limit}).`);
    }
  }

  const action = manifest.action;
  if (action && typeof action === "object") {
    if (typeof action.title === "string" && action.title.length > LIMITS.actionTitle) {
      warnings.push(`"action.title" tem ${action.title.length} caracteres (recomendado até ${LIMITS.actionTitle}).`);
    }
    if (action.icon === undefined) warnings.push('"action.icon" ausente; o Owlbear usa o ícone padrão.');
    if (typeof action.popover !== "string") errors.push('"action.popover" precisa ser uma URL string');
  }

  // URLs relativas à raiz precisam existir no build.
  const checkUrl = (value, label) => {
    if (typeof value !== "string" || !value) return errors.push(`"${label}" inválido`);
    if (/^https?:\/\//.test(value)) return; // URL externa: não dá para validar aqui
    const clean = value.split(/[?#]/)[0];
    const candidates = [
      join(root, "public", clean),
      join(root, "public", `${clean.replace(/\/$/, "")}/index.html`),
      join(root, clean),
      join(root, `${clean.replace(/\/$/, "")}/index.html`),
    ];
    if (!candidates.some((candidate) => existsSync(candidate))) {
      errors.push(`"${label}" aponta para "${value}", que não existe em public/ nem no projeto.`);
    }
  };
  checkUrl(manifest.icon, "icon");
  checkUrl(manifest.background_url, "background_url");
  if (action && typeof action.popover === "string") checkUrl(action.popover, "action.popover");

  if (pkg && pkg.version && manifest.version && pkg.version !== manifest.version) {
    errors.push(`versões divergentes: package.json "${pkg.version}" x manifest "${manifest.version}".`);
  }
}

const describe = (list, prefix) => list.map((item) => `  ${prefix} ${item}`).join("\n");

if (warnings.length) console.warn(yellow("manifest: avisos") + "\n" + describe(warnings, "·"));
if (errors.length) {
  console.error(red("manifest: INVÁLIDO — o Owlbear recusaria a extensão") + "\n" + describe(errors, "✗"));
  process.exit(1);
}
console.log(green(`manifest OK — versão ${manifest.version}, descrição com ${manifest.description.length}/${LIMITS.description} caracteres`));
