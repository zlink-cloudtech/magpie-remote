const MODEL_PREFIX = "magpie/";
const CHAT_DEFAULT_MODEL_KEY = "chat.defaultModel";
const GROUP_NAME = "magpie";
const GROUP_VENDOR = "customendpoint";
export const REMOTE_SETTINGS_PATH = "~/.vscode-server/data/Machine/settings.json";
export const REMOTE_MODELS_PATH = "~/.vscode-server/data/Machine/chatLanguageModels.json";

export class UncertainMechanismError extends Error {
  constructor(message, details = {}) { super(message); this.name = "UncertainMechanismError"; this.details = details; }
}

function assertObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(label + " must be an object");
}

export function normalizeModelId(modelId, catalog) {
  if (typeof modelId !== "string") throw new TypeError("modelId must be a string");
  const raw = modelId.trim();
  const id = raw.startsWith(MODEL_PREFIX) ? raw.slice(MODEL_PREFIX.length) : raw;
  if (!id || /\s/.test(id) || id.startsWith("/") || id.endsWith("/") || id.split("/").includes("..") || !/^[A-Za-z0-9._/@-]+$/.test(id)) throw new Error("Invalid Magpie model id");
  if (catalog) { const known = catalog instanceof Set ? catalog : new Set(catalog); if (!known.has(id)) throw new Error("Model is not in the Magpie catalog: " + id); }
  return id;
}

function lexJsonc(text) {
  const tokens = []; let i = 0;
  while (i < text.length) {
    const c = text[i], n = text[i + 1];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "/" && n === "/") { i += 2; while (i < text.length && text[i] !== "\n" && text[i] !== "\r") i++; continue; }
    if (c === "/" && n === "*") { const end = text.indexOf("*/", i + 2); if (end < 0) throw new Error("Unterminated JSONC block comment"); i = end + 2; continue; }
    if (c === "\"") { const start = i++; let escaped = false; for (; i < text.length; i++) { const ch = text[i]; if (escaped) escaped = false; else if (ch === "\\") escaped = true; else if (ch === "\"") { i++; break; } } if (text[i - 1] !== "\"") throw new Error("Unterminated JSONC string"); const raw = text.slice(start, i); tokens.push({ type: "string", value: JSON.parse(raw), start, end: i }); continue; }
    if ("{}[]:,".includes(c)) { tokens.push({ type: "punct", value: c, start: i, end: i + 1 }); i++; continue; }
    const start = i; while (i < text.length && !/[\s{}\[\]:,]/.test(text[i]) && !(text[i] === "/" && (text[i + 1] === "/" || text[i + 1] === "*"))) i++; if (i === start) throw new Error("Invalid JSONC token at offset " + i); tokens.push({ type: "primitive", value: text.slice(start, i), start, end: i });
  }
  return tokens;
}

function stripJsonc(text) {
  let out="", state="normal", escaped=false;
  for(let i=0;i<text.length;i++){const c=text[i],n=text[i+1];
    if(state==="string"){out+=c;if(escaped)escaped=false;else if(c==="\\")escaped=true;else if(c===String.fromCharCode(34))state="normal";continue}
    if(state==="line"){if(c==="\n"||c==="\r"){out+=c;state="normal"}else out+=" ";continue}
    if(state==="block"){if(c==="*"&&n==="/"){out+="  ";i++;state="normal"}else out+=c==="\n"||c==="\r"?c:" ";continue}
    if(c===String.fromCharCode(34)){out+=c;state="string";continue}
    if(c==="/"&&n==="/"){out+="  ";i++;state="line";continue}
    if(c==="/"&&n==="*"){out+="  ";i++;state="block";continue}
    out+=c
  }
  if(state==="block")throw new Error("Unterminated JSONC block comment")
  let clean="";state="normal";escaped=false;
  for(let i=0;i<out.length;i++){const c=out[i];if(state==="string"){clean+=c;if(escaped)escaped=false;else if(c==="\\")escaped=true;else if(c===String.fromCharCode(34))state="normal";continue}if(c===String.fromCharCode(34)){clean+=c;state="string";continue}if(c===","){let j=i+1;while(j<out.length&&/\s/.test(out[j]))j++;if(out[j]==="}"||out[j]==="]")continue}clean+=c}
  return clean.replace(/^\uFEFF/,"")
}
export function parseJsonc(text){if(typeof text!=="string")throw new TypeError("settings JSONC must be a string");const value=JSON.parse(stripJsonc(text));assertObject(value,"settings");return value}

function propertyValueToken(tokens, key) {
  const stack = []; let found = null, hasProperties = false;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (stack.length === 1 && stack[0] === "{" && token.type === "string" && tokens[i + 1]?.value === ":") {
      hasProperties = true; if (token.value === key) found = { keyToken: token, valueToken: tokens[i + 2], valueIndex: i + 2 };
    }
    if (token.type === "punct" && (token.value === "{" || token.value === "[")) stack.push(token.value);
    else if (token.type === "punct" && (token.value === "}" || token.value === "]")) stack.pop();
  }
  return { found, hasProperties, rootOpen: tokens.find(t => t.value === "{") };
}
function valueEnd(tokens, startIndex) {
  const first = tokens[startIndex]; if (!first) throw new Error("Missing JSONC property value");
  if (first.value !== "{" && first.value !== "[") return first.end;
  const stack = [first.value === "{" ? "}" : "]"];
  for (let i = startIndex + 1; i < tokens.length; i++) { const t = tokens[i]; if (t.type !== "punct") continue; if (t.value === "{" || t.value === "[") stack.push(t.value === "{" ? "}" : "]"); else if (t.value === "}" || t.value === "]") { if (stack.pop() !== t.value) throw new Error("Mismatched JSONC brackets"); if (!stack.length) return t.end; } }
  throw new Error("Unclosed JSONC property value");
}

export function updateSettingsJsonc(text, modelId, catalog) {
  const source = typeof text === "string" && text.trim() ? text : "{}";
  const before = parseJsonc(source), modelValue = normalizeModelId(modelId, catalog);
  const tokens = lexJsonc(source), { found, hasProperties, rootOpen } = propertyValueToken(tokens, CHAT_DEFAULT_MODEL_KEY);
  if (!rootOpen) throw new Error("VS Code settings must be a JSONC object");
  let json, noOp = false;
  if (found) { const currentToken = found.valueToken; const current = currentToken?.type === "string" ? currentToken.value : undefined; noOp = current === modelValue; json = noOp ? source : source.slice(0, currentToken.start) + JSON.stringify(modelValue) + source.slice(valueEnd(tokens, found.valueIndex)); }
  else { const eol = source.includes("\r\n") ? "\r\n" : "\n"; const lineStart = source.lastIndexOf("\n", rootOpen.end) + 1; const next = tokens.find(t => t.start >= rootOpen.end && t.type === "string"); const indent = next ? source.slice(source.lastIndexOf("\n", next.start - 1) + 1, next.start) : "    "; const spaces = /^[ \t]*$/.test(indent) ? indent : "    "; const inserted = eol + spaces + JSON.stringify(CHAT_DEFAULT_MODEL_KEY) + ": " + JSON.stringify(modelValue) + (hasProperties ? "," : ""); json = source.slice(0, rootOpen.end) + inserted + source.slice(rootOpen.end); }
  const after = parseJsonc(json); if (after[CHAT_DEFAULT_MODEL_KEY] !== modelValue) throw new Error("Failed to update VS Code default model");
  return { json, before, after, changedKey: CHAT_DEFAULT_MODEL_KEY, modelValue, noOp };
}

export function buildMagpieGroup({ models, gatewayUrl, apiKey, catalog }) {
  if (!Array.isArray(models) || !models.length) throw new Error("At least one Magpie model is required");
  if (typeof gatewayUrl !== "string" || /\s/.test(gatewayUrl)) throw new Error("Invalid Magpie gateway URL");
  let parsed; try { parsed = new URL(gatewayUrl); } catch { throw new Error("Invalid Magpie gateway URL"); }
  if (!new Set(["http:", "https:"]).has(parsed.protocol)) throw new Error("Magpie gateway must use HTTP(S)");
  if (typeof apiKey !== "string" || !apiKey) throw new Error("A Magpie LAN key is required for VS Code Custom Endpoint");
  const url = gatewayUrl.replace(/\/+$/, "") + "/chat/completions", seen = new Set();
  const entries = models.map((model) => {
    const id = normalizeModelId(model.id || model.slug, catalog); if (seen.has(id)) throw new Error("Duplicate VS Code model id: " + id); seen.add(id);
    const contextWindow = Number(model.contextWindow || model.context_window || model.context); const maxOutputTokens = Number(model.maxOutputTokens || model.max_output_tokens);
    if (!Number.isSafeInteger(contextWindow) || contextWindow <= 0 || !Number.isSafeInteger(maxOutputTokens) || maxOutputTokens <= 0) throw new Error("Invalid token limits for model " + id);
    const result = { id, name: model.name || model.display_name || id, url, toolCalling: model.toolCalling ?? model.tool_call ?? true, vision: model.vision ?? false, contextWindow, maxOutputTokens: Math.min(maxOutputTokens, Math.floor(contextWindow / 4)), requestHeaders: { Authorization: "Bearer " + apiKey } };
    const efforts = model.efforts || model.reasoningEfforts || model.reasoning_levels; if (Array.isArray(efforts) && efforts.length) { result.supportsReasoningEffort = efforts.slice(); result.reasoningEffortFormat = "chat-completions"; }
    return result;
  });
  return { name: GROUP_NAME, vendor: GROUP_VENDOR, apiType: "chat-completions", models: entries };
}

export function updateChatLanguageModels(existing, group) {
  let groups = existing; if (typeof groups === "string") groups = JSON.parse(groups); if (groups == null || groups === "") groups = [];
  if (!Array.isArray(groups)) throw new TypeError("chatLanguageModels.json must contain an array"); assertObject(group, "Magpie model group");
  const indices = []; groups.forEach((item, index) => { if (item?.name === GROUP_NAME && item?.vendor === GROUP_VENDOR) indices.push(index); });
  let next; if (indices.length) { const first = indices[0]; next = groups.filter((_, index) => !indices.includes(index)); next.splice(first, 0, group); } else { next = groups.concat(group); }
  const noOp = JSON.stringify(groups) === JSON.stringify(next);
  return { json: JSON.stringify(next, null, 2) + "\n", groups: next, replaced: indices.length > 0, index: indices[0] ?? next.length - 1, noOp };
}

export const BOUNDARY = [
  "Remote-SSH host settings are stored under ~/.vscode-server/data/Machine and override local User settings.",
  "Only chat.defaultModel is changed in settings.json; comments and unrelated JSONC content are preserved.",
  "The Magpie group is replaced in chatLanguageModels.json while other provider groups are retained.",
  "The LAN bearer key appears only in each Magpie model requestHeaders.Authorization field; remote model files must have mode 600.",
  "A VS Code 1.122+ Copilot Chat Custom Endpoint provider is required.",
];
export function planRemoteUpdate({ target, modelId, settingsText, languageModelsText, models, gatewayUrl, apiKey, catalog }) {
  if (typeof target !== "string" || !target.trim() || /\s/.test(target) || target.startsWith("-")) throw new Error("Invalid SSH target");
  if (typeof settingsText === "string" && apiKey && settingsText.includes(apiKey)) throw new Error("Magpie key must not be present in settings.json");
  const settings = updateSettingsJsonc(settingsText, modelId, catalog);
  const group = buildMagpieGroup({ models, gatewayUrl, apiKey, catalog });
  const languageModels = updateChatLanguageModels(languageModelsText || "[]", group);
  return { target, settingsPath: REMOTE_SETTINGS_PATH, modelsPath: REMOTE_MODELS_PATH, settingsBefore: settings.json === "" ? "" : (settingsText || "{}"), settingsJson: settings.json, languageModelsBefore: languageModelsText || "[]", languageModelsJson: languageModels.json, modelValue: settings.modelValue, changedKey: settings.changedKey, noOp: settings.noOp && languageModels.noOp, replaced: languageModels.replaced, modelCount: models.length, boundary: BOUNDARY.slice() };
}