// Généré par Design Code pour l'éditeur visuel (aperçu uniquement, jamais en build).
// Ajoute data-dc-loc="fichier:ligne:colonne" aux éléments HTML des fichiers JSX/TSX du projet
// et injecte le script de sélection dans la page. Les fichiers du projet ne sont pas modifiés.
import path from "node:path";

const OVERLAY = __DC_OVERLAY__;

const KEYWORDS = new Set([
  "return", "yield", "await", "default", "case", "else", "do", "in", "of",
  "typeof", "void", "delete", "new", "throw", "extends",
]);
const IDENT_START = /[A-Za-z_$]/;
const IDENT = /[\w$]/;
const HOST_TAG = /^[a-z][a-z0-9-]*$/;

class Bail extends Error {}

/**
 * Renvoie `code` avec un attribut `data-dc-loc` sur chaque élément HTML (balise en minuscules),
 * ou `null` si le fichier n'a pas pu être analysé (il est alors servi tel quel).
 */
export function instrument(code, file) {
  const lineStarts = [0];
  for (let k = 0; k < code.length; k++) if (code[k] === "\n") lineStarts.push(k + 1);
  const position = (offset) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return `${lo + 1}:${offset - lineStarts[lo] + 1}`;
  };

  const inserts = [];
  const n = code.length;
  let i = 0;

  const fail = () => {
    throw new Bail();
  };
  const skipString = (q) => {
    i++;
    while (i < n) {
      const c = code[i];
      if (c === "\\") i += 2;
      else if (c === q) return void i++;
      else if (c === "\n") fail();
      else i++;
    }
    fail();
  };
  const skipTemplate = () => {
    i++;
    while (i < n) {
      const c = code[i];
      if (c === "\\") i += 2;
      else if (c === "`") return void i++;
      else if (c === "$" && code[i + 1] === "{") {
        i += 2;
        js(true);
        i++;
      } else i++;
    }
    fail();
  };
  const skipRegex = () => {
    i++;
    let inClass = false;
    while (i < n) {
      const c = code[i];
      if (c === "\\") i += 2;
      else if (c === "\n") fail();
      else if (c === "[") (inClass = true), i++;
      else if (c === "]") (inClass = false), i++;
      else if (c === "/" && !inClass) {
        i++;
        while (i < n && /[a-z]/.test(code[i])) i++;
        return;
      } else i++;
    }
    fail();
  };
  const skipComment = () => {
    if (code[i + 1] === "/") {
      while (i < n && code[i] !== "\n") i++;
      return true;
    }
    if (code[i + 1] === "*") {
      const end = code.indexOf("*/", i + 2);
      if (end < 0) fail();
      i = end + 2;
      return true;
    }
    return false;
  };

  // Code JavaScript/TypeScript, jusqu'à l'accolade fermante non appariée si `inBraces`.
  function js(inBraces) {
    let depth = 0;
    let last = null; // dernier caractère significatif ("a" : identifiant, "0" : nombre)
    let word = "";
    const exprStart = () => last === null || "(,=:[!&|?{};>+-*%~^".includes(last) || (last === "a" && KEYWORDS.has(word));
    while (i < n) {
      const c = code[i];
      if (c === " " || c === "\t" || c === "\n" || c === "\r") i++;
      else if (c === "/") {
        if (skipComment()) continue;
        if (exprStart()) skipRegex();
        else i++;
        last = "/";
      } else if (c === "'" || c === '"') {
        skipString(c);
        last = "s";
      } else if (c === "`") {
        skipTemplate();
        last = "s";
      } else if (c === "{") {
        depth++;
        i++;
        last = "{";
      } else if (c === "}") {
        if (depth === 0) {
          if (inBraces) return;
          fail();
        }
        depth--;
        i++;
        last = "}";
      } else if (c === "<" && exprStart() && /[A-Za-z_$>]/.test(code[i + 1] ?? "")) {
        const start = i;
        if (element()) last = ")";
        else {
          i = start + 1;
          last = "<";
        }
      } else if (IDENT_START.test(c)) {
        const s = i;
        while (i < n && IDENT.test(code[i])) i++;
        word = code.slice(s, i);
        last = "a";
      } else if (/[0-9]/.test(c)) {
        while (i < n && /[\w.]/.test(code[i])) i++;
        last = "0";
      } else {
        last = c;
        i++;
      }
    }
    if (inBraces) fail();
  }

  // Élément JSX à partir de « < » ; `false` si ce n'en est pas un (générique TypeScript…).
  function element() {
    const open = i;
    i++;
    if (code[i] === ">") {
      i++;
      children("");
      return true;
    }
    const s = i;
    while (i < n && /[\w$.:-]/.test(code[i])) i++;
    const name = code.slice(s, i);
    if (!/[\s/>]/.test(code[i] ?? "")) {
      i = open;
      return false;
    }
    if (HOST_TAG.test(name)) inserts.push([i, ` data-dc-loc="${file}:${position(open)}"`]);
    for (;;) {
      while (i < n && /\s/.test(code[i])) i++;
      const c = code[i];
      if (c === undefined) fail();
      if (c === "/" && code[i + 1] === ">") {
        i += 2;
        return true;
      }
      if (c === ">") {
        i++;
        children(name);
        return true;
      }
      if (c === "{") {
        i++;
        js(true);
        i++;
        continue;
      }
      if (!/[A-Za-z_$]/.test(c)) fail();
      while (i < n && /[\w$:-]/.test(code[i])) i++;
      while (i < n && /\s/.test(code[i])) i++;
      if (code[i] !== "=") continue;
      i++;
      while (i < n && /\s/.test(code[i])) i++;
      const v = code[i];
      if (v === '"' || v === "'") {
        // Chaîne d'attribut JSX : pas d'échappement.
        const end = code.indexOf(v, i + 1);
        if (end < 0) fail();
        i = end + 1;
      } else if (v === "{") {
        i++;
        js(true);
        i++;
      } else if (v === "<") {
        if (!element()) fail();
      } else fail();
    }
  }

  // Contenu d'un élément jusqu'à sa balise fermante.
  function children(name) {
    while (i < n) {
      const c = code[i];
      if (c === "{") {
        i++;
        js(true);
        i++;
      } else if (c === "<") {
        if (code[i + 1] === "/") {
          const end = code.indexOf(">", i);
          if (end < 0) fail();
          if (code.slice(i + 2, end).trim() !== name) fail();
          i = end + 1;
          return;
        }
        if (!element()) fail();
      } else i++;
    }
    fail();
  }

  try {
    js(false);
  } catch (e) {
    if (e instanceof Bail) return null;
    throw e;
  }
  if (inserts.length === 0) return code;
  let out = "";
  let from = 0;
  for (const [at, text] of inserts) {
    out += code.slice(from, at) + text;
    from = at;
  }
  return out + code.slice(from);
}

export function designCode() {
  let root = process.cwd();
  return {
    name: "design-code:visual-editor",
    apply: "serve",
    enforce: "pre",
    configResolved(config) {
      root = config.root;
    },
    transform(code, id) {
      const file = id.split("?")[0];
      if (!/\.[jt]sx$/.test(file) || file.includes("/node_modules/") || id.includes("?")) return null;
      const rel = path.relative(root, file).split(path.sep).join("/");
      if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
      const out = instrument(code, rel);
      if (out === null) {
        this.warn(`Design Code : ${rel} non instrumenté (syntaxe non reconnue), sélection visuelle indisponible dans ce fichier.`);
        return null;
      }
      return out === code ? null : { code: out, map: null };
    },
    transformIndexHtml() {
      return [{ tag: "script", attrs: { type: "module" }, children: OVERLAY, injectTo: "body" }];
    },
  };
}
