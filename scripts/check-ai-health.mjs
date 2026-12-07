#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FALLBACK_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-flash-latest",
];

export function loadConfiguredModels() {
  const envModels = process.env.GEMINI_MODELS?.trim();
  if (envModels) {
    return Array.from(new Set(envModels.split(",").map((m) => m.trim()).filter(Boolean)));
  }

  try {
    const serverPath = path.resolve(process.cwd(), "server.ts");
    const content = fs.readFileSync(serverPath, "utf8");
    const match = content.match(/const\s+DEFAULT_AI_MODELS\s*=\s*\[([\s\S]*?)\];/);
    if (match) {
      const parsed = [...match[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
      if (parsed.length > 0) return parsed;
    }
  } catch {
    // Fallback sur la liste intégrée si server.ts est introuvable
  }

  return FALLBACK_MODELS;
}

function appendSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  try {
    fs.appendFileSync(summaryPath, markdown + "\n", "utf8");
  } catch (err) {
    console.warn("Impossible d'écrire GITHUB_STEP_SUMMARY:", err.message);
  }
}

async function sendOptionalWebhook(event, summary, details = {}) {
  const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim();
  if (!webhookUrl) return;
  const text = `[La Cave des Peress][CI AI Check:${event}] ${summary}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        app: "La Cave des Peress",
        source: "scripts/check-ai-health.mjs",
        event,
        timestamp: new Date().toISOString(),
        content: text,
        text,
        summary,
        ...details,
      }),
    });
    clearTimeout(timer);
  } catch (err) {
    console.warn("Webhook non envoyé:", err.message);
  }
}

async function checkViaAppEndpoint(baseUrl) {
  const trimmed = baseUrl.replace(/\/$/, "");
  const targetUrl = trimmed.endsWith("/api/ai-monitor")
    ? `${trimmed}?refresh=1`
    : `${trimmed}/api/ai-monitor?refresh=1`;

  console.log(`🔎 Mode 1 : interrogation de l'application en ligne (${targetUrl})...`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35_000);
  try {
    const res = await fetch(targetUrl, { signal: controller.signal });
    const data = await res.json();

    const lines = [
      `## Surveillance IA — La Cave des Peress (Endpoint Live)`,
      `- **Statut global** : \`${data.overallStatus}\``,
      `- **Modèle actif** : \`${data.activePrimaryModel || "aucun"}\``,
      `- **Résumé** : ${data.summary || "—"}`,
      `- **Horodatage** : ${data.checkedAt || new Date().toISOString()}`,
    ];

    if (Array.isArray(data.warnings) && data.warnings.length > 0) {
      lines.push("", "### Alertes détectées");
      for (const w of data.warnings) lines.push(`- ⚠️ ${w}`);
    }

    if (Array.isArray(data.recommendedModels) && data.recommendedModels.length > 0) {
      lines.push("", `**Modèles recommandés par Gemini** : ${data.recommendedModels.map((m) => `\`${m}\``).join(", ")}`);
    }

    const md = lines.join("\n");
    console.log(md);
    appendSummary(md);

    if (data.overallStatus === "healthy" && res.ok) {
      console.log("✅ Tout est nominal.");
      return 0;
    }

    await sendOptionalWebhook(`ci_${data.overallStatus || "alert"}`, data.summary || "Dégradation IA détectée", {
      warnings: data.warnings,
      recommendedModels: data.recommendedModels,
    });
    return 1;
  } finally {
    clearTimeout(timer);
  }
}

async function probeGeminiModelDirect(apiKey, modelId) {
  const genUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  let useThinking = true;

  for (let subTry = 0; subTry < 2; subTry++) {
    const generationConfig = {
      responseMimeType: "application/json",
      ...(useThinking ? { thinkingConfig: { thinkingLevel: "LOW" } } : {}),
    };

    const genRes = await fetch(genUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: 'Réponds uniquement en JSON valide : {"status":"ok"}' }] }],
        generationConfig,
      }),
    });

    if (genRes.ok) {
      const payload = await genRes.json().catch(() => null);
      const rawText = payload?.candidates?.[0]?.content?.parts
        ?.map((p) => p?.text || "")
        .join("")
        .trim();
      if (!rawText) {
        return { ok: false, status: 200, detail: "Réponse vide du modèle" };
      }
      try {
        JSON.parse(rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim());
        return { ok: true, status: 200 };
      } catch {
        return { ok: false, status: 200, detail: "Sortie JSON invalide" };
      }
    }

    const errBody = await genRes.text();
    const upper = errBody.toUpperCase();
    if (useThinking && genRes.status === 400 && (upper.includes("THINKING") || upper.includes("THINKINGLEVEL"))) {
      useThinking = false;
      continue;
    }
    return { ok: false, status: genRes.status, detail: errBody.slice(0, 140) };
  }

  return { ok: false, status: 500, detail: "Échec sonde directe" };
}

async function checkViaGeminiApi(apiKey, configuredModels) {
  console.log(`🔎 Mode 2 : vérification directe de l'API Gemini pour ${configuredModels.length} modèle(s)...`);
  const listUrl = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`;
  const listRes = await fetch(listUrl);
  if (!listRes.ok) {
    const errText = await listRes.text();
    const msg = `Erreur catalogue Gemini (HTTP ${listRes.status}) : ${errText.slice(0, 200)}`;
    console.error("❌", msg);
    appendSummary(`## Surveillance IA — Échec API\n❌ ${msg}`);
    await sendOptionalWebhook("ci_auth_error", msg);
    return 1;
  }

  const catalog = await listRes.json();
  const models = Array.isArray(catalog.models) ? catalog.models : [];
  const catalogIds = new Set(models.map((m) => String(m.name || "").replace(/^models\//, "")));
  const warnings = [];

  for (const [idx, modelId] of configuredModels.entries()) {
    const inCatalog = catalogIds.has(modelId) || modelId.endsWith("-latest");
    if (!inCatalog) {
      warnings.push(`Le modèle ${idx === 0 ? "principal" : "secours"} \`${modelId}\` est absent du catalogue Gemini.`);
    }
  }

  // Test réel JSON sur le modèle principal + vérification d'au moins 1 secours live
  let primaryOk = false;
  let workingModel = null;
  let backupModel = null;

  for (const [idx, modelId] of configuredModels.entries()) {
    if (workingModel && backupModel) break;
    const result = await probeGeminiModelDirect(apiKey, modelId);

    if (result.ok) {
      if (!workingModel) {
        workingModel = modelId;
        if (idx === 0) primaryOk = true;
        else warnings.push(`Le modèle principal \`${configuredModels[0]}\` a échoué ; secours actif sur \`${modelId}\`.`);
      } else if (!backupModel) {
        backupModel = modelId;
      }
    } else {
      warnings.push(`Échec \`${modelId}\` (HTTP ${result.status}) : ${result.detail}`);
      if (result.status === 401 || result.status === 403) break;
    }
  }

  if (workingModel && !backupModel) {
    warnings.push("Aucun modèle de secours supplémentaire n'a répondu lors du contrôle.");
  }

  const status = !workingModel ? "down" : warnings.length > 0 || !primaryOk ? "degraded" : "healthy";
  const md = [
    `## Surveillance IA — La Cave des Peress (API Gemini Directe)`,
    `- **Statut** : \`${status}\``,
    `- **Modèle principal configuré** : \`${configuredModels[0]}\``,
    `- **Premier modèle opérationnel** : \`${workingModel || "aucun"}\``,
    `- **Modèle de secours vérifié** : \`${backupModel || "aucun"}\``,
    warnings.length > 0 ? "\n### Alertes\n" + warnings.map((w) => `- ⚠️ ${w}`).join("\n") : "\n✅ Aucune alerte détectée.",
  ].join("\n");

  console.log(md);
  appendSummary(md);

  if (status !== "healthy") {
    await sendOptionalWebhook(`ci_${status}`, `Statut IA ${status} (actif: ${workingModel || "aucun"})`, { warnings });
    return 1;
  }
  return 0;
}

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ");
}

function cleanCellText(raw) {
  return decodeHtmlEntities(raw)
    .replace(/<[^>]+>/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractModelIdsFromCell(rawCell) {
  const decoded = decodeHtmlEntities(rawCell).replace(/<[^>]+>/g, " ");
  const backtickMatches = [...decoded.matchAll(/`([a-z0-9][a-z0-9._-]*)`/gi)].map((m) =>
    m[1].toLowerCase()
  );
  if (backtickMatches.length > 0) {
    return new Set(backtickMatches);
  }
  const cleaned = cleanCellText(decoded).toLowerCase();
  const firstToken = cleaned.split(/[(\s,;]/)[0]?.trim();
  return firstToken ? new Set([firstToken]) : new Set();
}

function parseMarkdocRowCells(rowBlock) {
  const cells = [];
  let currentIndex = -1;

  for (const line of String(rowBlock || "").split(/\r?\n/)) {
    const bulletMatch = line.match(/^\s*\*(?:[ \t]+(.*)|[ \t]*)$/);
    if (bulletMatch) {
      cells.push((bulletMatch[1] || "").trim());
      currentIndex = cells.length - 1;
    } else if (currentIndex >= 0) {
      const trimmed = line.trim();
      if (trimmed) {
        cells[currentIndex] = cells[currentIndex] ? `${cells[currentIndex]} ${trimmed}` : trimmed;
      }
    }
  }

  return cells;
}

function addParsedTableRows(rows, entries) {
  if (!Array.isArray(rows) || rows.length < 2) return;

  const headers = rows[0].map((h) => cleanCellText(h).toLowerCase());
  const modelCol = headers.findIndex((h) => h.includes("model") || h.includes("agent"));
  const shutdownCol = headers.findIndex(
    (h) => h.includes("shutdown") || h.includes("deprecat") || h.includes("retir")
  );
  const replacementCol = headers.findIndex(
    (h) => h.includes("replacement") || h.includes("alternative")
  );

  if (modelCol === -1 || shutdownCol === -1) return;

  for (const row of rows.slice(1)) {
    if (row.length <= Math.max(modelCol, shutdownCol)) continue;

    const modelIds = extractModelIdsFromCell(row[modelCol]);
    if (modelIds.size === 0) continue;

    const shutdownDate = cleanCellText(row[shutdownCol] || "");
    const replacement = replacementCol >= 0 ? cleanCellText(row[replacementCol] || "") : "";

    for (const id of modelIds) {
      if (!id || id === "model" || id === "agent") continue;
      if (!entries.has(id)) {
        entries.set(id, []);
      }
      entries.get(id).push({ shutdownDate, replacement });
    }
  }
}

export function parseDeprecationEntries(rawHtml) {
  const html = String(rawHtml || "");
  const entries = new Map();

  // Passe 1 : format live Markdoc ({% table %} ... {% /table %})
  const markdocTables = [...html.matchAll(/\{%\s*table\s*%\}([\s\S]*?)\{%\s*\/table\s*%\}/gi)];
  for (const match of markdocTables) {
    const rawRows = match[1].split(/\r?\n[ \t]*---[ \t]*(?:\r?\n|$)/);
    const parsedRows = rawRows.map(parseMarkdocRowCells).filter((cells) => cells.length > 0);
    addParsedTableRows(parsedRows, entries);
  }

  // Passe 2 (secours) : tableaux HTML <table> si aucun tableau Markdoc détecté
  if (entries.size === 0) {
    const htmlTables = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)];
    for (const tableMatch of htmlTables) {
      const trMatches = [...tableMatch[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
      const parsedRows = trMatches
        .map((tr) => [...tr[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((cell) => cell[1]))
        .filter((cells) => cells.length > 0);
      addParsedTableRows(parsedRows, entries);
    }
  }

  return entries;
}

export function evaluateDeprecationAlerts(configuredModels, entriesMap) {
  const alerts = [];

  for (const modelId of configuredModels) {
    if (modelId.endsWith("-latest")) continue;
    const entries = entriesMap.get(modelId.toLowerCase());
    if (!entries || entries.length === 0) continue;

    for (const { shutdownDate, replacement } of entries) {
      const shutdownLower = (shutdownDate || "").trim().toLowerCase();
      const hasNoShutdown =
        !shutdownLower ||
        /^no\s+shutdown\s+date\s+announced\b/.test(shutdownLower) ||
        shutdownLower === "none" ||
        shutdownLower === "-" ||
        shutdownLower === "—";
      const isNotApplicable = shutdownLower === "n/a";
      const replacementIndicatesDeprecation =
        /\b(is deprecated|no longer available|automatically routes?|routes? api requests|discontinued|retired)\b/i.test(
          replacement || ""
        );

      if ((!hasNoShutdown && !isNotApplicable) || replacementIndicatesDeprecation) {
        const statusLabel =
          !hasNoShutdown && !isNotApplicable
            ? `arrêt prévu : ${shutdownDate}`
            : "déprécié / redirigé automatiquement";
        const replacementNote = replacement
          ? ` (remplacement recommandé : ${replacement.slice(0, 180)})`
          : "";
        alerts.push(`Modèle \`${modelId}\` déprécié — ${statusLabel}${replacementNote}`);
        break;
      }
    }
  }

  return alerts;
}

async function checkPublicDeprecationsPage(configuredModels) {
  const url = "https://ai.google.dev/gemini-api/docs/deprecations";
  console.log(`🔎 Mode 3 : vérification publique des dépréciations Gemini (${url})...`);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "CaveDesPeress-AI-HealthCheck/1.0" },
    });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const html = await res.text();
    const pageChecked = html.toLowerCase().includes("gemini");
    const entriesMap = parseDeprecationEntries(html);

    if (entriesMap.size === 0) {
      const md = [
        `## Surveillance IA — Vérification publique des dépréciations`,
        `- **Page consultée** : ${url} (${pageChecked ? "valide" : "contenu inattendu"})`,
        `- **Modèles suivis** : ${configuredModels.map((m) => `\`${m}\``).join(", ")}`,
        `- ⚠️ Format de la page des dépréciations non reconnu (0 tableau analysé) — vérification publique ignorée.`,
        "\n> 💡 Pour activer le test API réel (quota & clé), ajoutez le secret `GEMINI_API_KEY` ou la variable `APP_HEALTH_URL` dans GitHub Actions.",
      ].join("\n");
      console.warn(md);
      appendSummary(md);
      return 0;
    }

    const alerts = evaluateDeprecationAlerts(configuredModels, entriesMap);
    const md = [
      `## Surveillance IA — Vérification publique des dépréciations`,
      `- **Page consultée** : ${url} (${pageChecked ? "valide" : "contenu inattendu"})`,
      `- **Entrées analysées** : ${entriesMap.size} modèles/agents`,
      `- **Modèles suivis** : ${configuredModels.map((m) => `\`${m}\``).join(", ")}`,
      alerts.length > 0
        ? "\n### Alertes de dépréciation\n" + alerts.map((a) => `- ⚠️ ${a}`).join("\n")
        : "\n✅ Aucun modèle configuré n'apparaît comme déprécié/retiré dans la documentation publique.",
      "\n> 💡 Pour activer le test API réel (quota & clé), ajoutez le secret `GEMINI_API_KEY` ou la variable `APP_HEALTH_URL` dans GitHub Actions.",
    ].join("\n");

    console.log(md);
    appendSummary(md);

    if (alerts.length > 0) {
      await sendOptionalWebhook("ci_deprecation_detected", `${alerts.length} alerte(s) de dépréciation détectée(s)`, { alerts });
      return 1;
    }
    return 0;
  } catch (err) {
    const md = [
      `## Surveillance IA — Vérification publique impossible`,
      `- **Modèles suivis** : ${configuredModels.map((m) => `\`${m}\``).join(", ")}`,
      `- ⚠️ Impossible de joindre ${url} (${err.message}).`,
      `- Mode dégradé hors-ligne : aucun secret \`GEMINI_API_KEY\` ni \`APP_HEALTH_URL\` configuré.`,
    ].join("\n");
    console.warn(md);
    appendSummary(md);
    return 0;
  }
}

async function main() {
  const configuredModels = loadConfiguredModels();
  console.log("Modèles surveillés :", configuredModels.join(", "));

  const appUrl = process.env.APP_HEALTH_URL?.trim();
  if (appUrl) {
    const code = await checkViaAppEndpoint(appUrl);
    process.exit(code);
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (apiKey) {
    const code = await checkViaGeminiApi(apiKey, configuredModels);
    process.exit(code);
  }

  const code = await checkPublicDeprecationsPage(configuredModels);
  process.exit(code);
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  main().catch((err) => {
    console.error("Erreur fatale script check-ai-health :", err);
    process.exit(1);
  });
}
