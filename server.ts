import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type, ThinkingLevel, createPartFromUri, FileState } from "@google/genai";

const DEFAULT_AI_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
  "gemini-flash-latest",
];

const INLINE_LIMIT_BYTES = 12 * 1024 * 1024; // 12 Mo
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 Mo
const ATTEMPT_TIMEOUT_MS = 35_000;
const COOLDOWN_NOT_FOUND_MS = 6 * 60 * 60 * 1000; // 6 h
const COOLDOWN_TRANSIENT_MS = 60 * 1000; // 60 s
const DISCOVERY_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 h

type CooldownEntry = { until: number; reason: string };
const modelCooldowns = new Map<string, CooldownEntry>();

let discoveredModelsCache: { models: string[]; fetchedAt: number } | null = null;

function getConfiguredModels(): string[] {
  const envModels = process.env.GEMINI_MODELS;
  if (envModels && envModels.trim().length > 0) {
    const parsed = envModels
      .split(",")
      .map((m) => m.trim())
      .filter(Boolean);
    if (parsed.length > 0) return Array.from(new Set(parsed));
  }
  return [...DEFAULT_AI_MODELS];
}

function pruneExpiredCooldowns(now = Date.now()): void {
  for (const [model, entry] of modelCooldowns.entries()) {
    if (entry.until <= now) {
      modelCooldowns.delete(model);
    }
  }
}

function isModelInCooldown(model: string, now = Date.now()): boolean {
  const entry = modelCooldowns.get(model);
  if (!entry) return false;
  if (entry.until <= now) {
    modelCooldowns.delete(model);
    return false;
  }
  return true;
}

function setModelCooldown(model: string, durationMs: number, reason: string): void {
  modelCooldowns.set(model, { until: Date.now() + durationMs, reason });
}

type ErrorCategory = "fatal_auth" | "fatal_payload" | "not_found" | "thinking_unsupported" | "transient";

function extractErrorInfo(err: unknown): { status?: number; message: string } {
  const anyErr = err as any;
  const status =
    typeof anyErr?.status === "number"
      ? anyErr.status
      : typeof anyErr?.statusCode === "number"
        ? anyErr.statusCode
        : typeof anyErr?.code === "number"
          ? anyErr.code
          : undefined;
  const message = anyErr?.message ? String(anyErr.message) : String(err || "Unknown error");
  return { status, message };
}

function classifyGeminiError(err: unknown): ErrorCategory {
  const { status, message } = extractErrorInfo(err);
  const upper = message.toUpperCase();

  // Erreur de configuration thinkingLevel sur un modèle spécifique
  if (
    (status === 400 || upper.includes("INVALID_ARGUMENT")) &&
    (upper.includes("THINKING") || upper.includes("THINKING_LEVEL") || upper.includes("THINKINGLEVEL"))
  ) {
    return "thinking_unsupported";
  }

  // Erreurs fatales d'authentification / droits / facturation
  if (
    status === 401 ||
    status === 403 ||
    upper.includes("API_KEY_INVALID") ||
    upper.includes("API KEY NOT VALID") ||
    upper.includes("PERMISSION_DENIED") ||
    upper.includes("UNAUTHENTICATED") ||
    upper.includes("CONSUMER_SUSPENDED") ||
    upper.includes("FREE_TIER_VERIFICATION_REQUIRED")
  ) {
    return "fatal_auth";
  }

  // Erreurs liées au document envoyé (payload trop lourd, format invalide/corrompu)
  if (
    status === 413 ||
    upper.includes("REQUEST ENTITY TOO LARGE") ||
    upper.includes("PAYLOAD TOO LARGE") ||
    upper.includes("DOCUMENT HAS NO PAGES") ||
    upper.includes("UNABLE TO PROCESS INPUT") ||
    upper.includes("INVALID_ARGUMENT") && (upper.includes("MIME") || upper.includes("CORRUPT") || upper.includes("PDF"))
  ) {
    return "fatal_payload";
  }

  // Modèle retiré / inexistant
  if (status === 404 || upper.includes("NOT_FOUND") || upper.includes("IS NOT FOUND FOR API VERSION")) {
    return "not_found";
  }

  return "transient";
}

function isSuitableDiscoveredModel(modelId: string, supportedActions?: string[]): boolean {
  if (!modelId.startsWith("gemini-")) return false;
  if (supportedActions && !supportedActions.includes("generateContent")) return false;
  const excludedKeywords = [
    "tts",
    "live",
    "audio",
    "image",
    "embedding",
    "robotics",
    "veo",
    "imagen",
    "aqa",
    "gemma",
    "omni",
    "genie",
    "cyber",
    "transcribe",
    "lyria",
    "deep-research",
  ];
  const lower = modelId.toLowerCase();
  return !excludedKeywords.some((kw) => lower.includes(kw));
}

function scoreDiscoveredModel(modelId: string): number {
  const lower = modelId.toLowerCase();
  let score = 0;
  if (lower.includes("hydrogen")) score += 50;
  if (lower.includes("flash")) score += 30;
  if (lower.includes("neon")) score += 25;
  if (lower.includes("lite")) score += 15;
  if (lower.includes("latest")) score += 10;
  if (lower.includes("preview") || lower.includes("exp")) score -= 20;
  const verMatch = lower.match(/gemini-(\d+(?:\.\d+)?)/);
  if (verMatch) {
    score += parseFloat(verMatch[1]) * 10;
  }
  return score;
}

async function discoverFallbackModels(ai: GoogleGenAI, alreadyTried: Set<string>): Promise<string[]> {
  const now = Date.now();
  if (discoveredModelsCache && now - discoveredModelsCache.fetchedAt < DISCOVERY_CACHE_TTL_MS) {
    return discoveredModelsCache.models.filter((m) => !alreadyTried.has(m));
  }

  try {
    const pager = await ai.models.list({ config: { queryBase: true, pageSize: 100 } });
    const candidates: string[] = [];
    for await (const model of pager) {
      const rawName = model.name || "";
      const modelId = rawName.replace(/^models\//, "");
      if (modelId && isSuitableDiscoveredModel(modelId, model.supportedActions)) {
        candidates.push(modelId);
      }
    }
    const uniqueSorted = Array.from(new Set(candidates)).sort(
      (a, b) => scoreDiscoveredModel(b) - scoreDiscoveredModel(a)
    );
    discoveredModelsCache = { models: uniqueSorted, fetchedAt: now };
    return uniqueSorted.filter((m) => !alreadyTried.has(m));
  } catch (err) {
    console.warn("[Invoice AI] Échec de l'auto-découverte de modèles:", extractErrorInfo(err).message);
    return [];
  }
}

function safeParseInvoiceJson(rawText: string): any {
  let cleaned = (rawText || "").trim();
  if (!cleaned) {
    throw new Error("Réponse IA vide");
  }

  // Retirer d'éventuelles balises markdown ```json ... ```
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

  // Si du texte encadre l'objet JSON, extraire le bloc principal {...}
  if (!cleaned.startsWith("{")) {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1);
    }
  }

  const parsed = JSON.parse(cleaned);
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.items) || parsed.items.length === 0) {
    throw new Error("Structure JSON incomplète ou aucune ligne de facture extraite");
  }
  return parsed;
}

async function withAttemptTimeout<T>(
  run: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number
): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`Délai dépassé (${Math.round(timeoutMs / 1000)}s) lors de l'appel au modèle IA`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([run(controller.signal), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const MONITOR_CACHE_TTL_MS = 10 * 60 * 1000; // 10 min
const ALERT_COOLDOWN_MS = 15 * 60 * 1000; // 15 min par type d'alerte
const alertLastSentAt = new Map<string, number>();

export type AiModelHealthStatus = {
  model: string;
  role: "primary" | "fallback";
  inCatalog: boolean | null;
  inCooldown: boolean;
  cooldownReason?: string;
  cooldownUntil?: string;
  probeStatus: "ok" | "failed" | "skipped" | "deprecated";
  latencyMs?: number;
  detail?: string;
};

export type AiMonitorReport = {
  checkedAt: string;
  overallStatus: "healthy" | "degraded" | "down";
  configured: boolean;
  summary: string;
  activePrimaryModel: string | null;
  warnings: string[];
  recommendedModels: string[];
  models: AiModelHealthStatus[];
  webhookConfigured: boolean;
  lastRuntimeFallback?: {
    at: string;
    primaryModel: string;
    usedModel: string;
  } | null;
};

let aiMonitorCache: { report: AiMonitorReport; expiresAt: number } | null = null;
let lastRuntimeFallback: { at: string; primaryModel: string; usedModel: string } | null = null;

async function sendAlertWebhook(event: string, payload: Record<string, unknown>): Promise<void> {
  const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim();
  if (!webhookUrl) return;

  const now = Date.now();
  const lastSent = alertLastSentAt.get(event) || 0;
  if (now - lastSent < ALERT_COOLDOWN_MS) return;
  alertLastSentAt.set(event, now);

  const summaryLine = `[La Cave des Peress][IA Alert:${event}] ${String(payload.summary || payload.message || payload.error || "Anomalie détectée")}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        app: "La Cave des Peress",
        event,
        timestamp: new Date().toISOString(),
        content: summaryLine, // Compatible Discord
        text: summaryLine,    // Compatible Slack / Mattermost
        ...payload,
      }),
    });
  } catch (err) {
    console.warn(`[Invoice AI] Échec envoi webhook (${event}):`, extractErrorInfo(err).message);
  } finally {
    clearTimeout(timer);
  }
}

async function runAiHealthCheck(force = false): Promise<AiMonitorReport> {
  const now = Date.now();
  if (!force && aiMonitorCache && aiMonitorCache.expiresAt > now) {
    return aiMonitorCache.report;
  }

  pruneExpiredCooldowns(now);
  const configuredModels = getConfiguredModels();
  const webhookConfigured = Boolean(process.env.ALERT_WEBHOOK_URL?.trim());
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!apiKey) {
    const report: AiMonitorReport = {
      checkedAt: new Date().toISOString(),
      overallStatus: "down",
      configured: false,
      summary: "Clé API Gemini manquante (GEMINI_API_KEY non configurée sur le serveur).",
      activePrimaryModel: null,
      warnings: ["Configurez GEMINI_API_KEY dans les variables d'environnement du serveur."],
      recommendedModels: [],
      models: configuredModels.map((model, idx) => ({
        model,
        role: idx === 0 ? "primary" : "fallback",
        inCatalog: null,
        inCooldown: isModelInCooldown(model, now),
        probeStatus: "skipped",
        detail: "Clé API manquante",
      })),
      webhookConfigured,
      lastRuntimeFallback,
    };
    aiMonitorCache = { report, expiresAt: now + MONITOR_CACHE_TTL_MS };
    return report;
  }

  const ai = new GoogleGenAI({ apiKey });
  const warnings: string[] = [];
  const catalogIds = new Set<string>();
  const catalogMeta = new Map<string, { displayName?: string; description?: string; supportedActions?: string[] }>();
  let catalogLoaded = false;

  try {
    const pager = await withAttemptTimeout(
      () => ai.models.list({ config: { queryBase: true, pageSize: 100 } }),
      15_000
    );
    const suitable: string[] = [];
    for await (const model of pager) {
      const id = (model.name || "").replace(/^models\//, "");
      if (!id) continue;
      catalogIds.add(id);
      catalogMeta.set(id, {
        displayName: model.displayName,
        description: model.description,
        supportedActions: model.supportedActions,
      });
      if (isSuitableDiscoveredModel(id, model.supportedActions)) {
        suitable.push(id);
      }
    }
    catalogLoaded = true;
    const uniqueSorted = Array.from(new Set(suitable)).sort(
      (a, b) => scoreDiscoveredModel(b) - scoreDiscoveredModel(a)
    );
    discoveredModelsCache = { models: uniqueSorted, fetchedAt: now };
  } catch (err) {
    const { status, message } = extractErrorInfo(err);
    const category = classifyGeminiError(err);
    if (category === "fatal_auth") {
      const report: AiMonitorReport = {
        checkedAt: new Date().toISOString(),
        overallStatus: "down",
        configured: true,
        summary: `Clé API Gemini invalide ou expirée (${status || "auth"}): ${message.substring(0, 140)}`,
        activePrimaryModel: null,
        warnings: ["Authentification Gemini refusée. Renouvelez GEMINI_API_KEY immédiatement."],
        recommendedModels: [],
        models: configuredModels.map((model, idx) => ({
          model,
          role: idx === 0 ? "primary" : "fallback",
          inCatalog: null,
          inCooldown: isModelInCooldown(model, now),
          probeStatus: "failed",
          detail: message.substring(0, 140),
        })),
        webhookConfigured,
        lastRuntimeFallback,
      };
      aiMonitorCache = { report, expiresAt: now + 60_000 };
      void sendAlertWebhook("monitor_fatal_auth", { summary: report.summary, status });
      return report;
    }
    warnings.push(`Impossible de lister le catalogue Gemini (${message.substring(0, 100)}).`);
  }

  const recommendedModels = (discoveredModelsCache?.models || []).slice(0, 5);
  const statuses: AiModelHealthStatus[] = [];
  let activePrimaryModel: string | null = null;
  let primaryFailed = false;

  const probeModel = async (modelName: string): Promise<{ ok: boolean; latencyMs: number; detail?: string }> => {
    const start = Date.now();
    try {
      await withAttemptTimeout(
        (signal) =>
          ai.models.generateContent({
            model: modelName,
            contents: "Réponds uniquement OK",
            config: { maxOutputTokens: 32, temperature: 0, abortSignal: signal },
          }),
        12_000
      );
      return { ok: true, latencyMs: Date.now() - start, detail: "Réponse valide" };
    } catch (err) {
      const { status, message } = extractErrorInfo(err);
      return {
        ok: false,
        latencyMs: Date.now() - start,
        detail: `${status ? `HTTP ${status}: ` : ""}${message.substring(0, 140)}`,
      };
    }
  };

  for (let idx = 0; idx < configuredModels.length; idx++) {
    const modelName = configuredModels[idx];
    const role: "primary" | "fallback" = idx === 0 ? "primary" : "fallback";
    const cooldown = modelCooldowns.get(modelName);
    const inCatalog = catalogLoaded ? catalogIds.has(modelName) : null;
    const meta = catalogMeta.get(modelName);
    const descLower = `${meta?.description || ""} ${meta?.displayName || ""}`.toLowerCase();
    const looksDeprecated =
      descLower.includes("deprecated") ||
      descLower.includes("discontinued") ||
      descLower.includes("legacy") ||
      descLower.includes("shut down");

    if (catalogLoaded && inCatalog === false && !modelName.endsWith("-latest")) {
      warnings.push(`Le modèle configuré "${modelName}" (${role}) n'apparaît plus dans le catalogue Gemini.`);
      if (role === "primary") primaryFailed = true;
    }
    if (looksDeprecated) {
      warnings.push(`Le modèle "${modelName}" indique une dépréciation dans ses métadonnées.`);
      if (role === "primary") primaryFailed = true;
    }

    // Sonder le modèle principal, puis les fallbacks uniquement tant qu'aucun modèle sain n'est trouvé
    if (!activePrimaryModel && (inCatalog !== false || modelName.endsWith("-latest"))) {
      const res = await probeModel(modelName);
      if (res.ok) {
        activePrimaryModel = modelName;
        statuses.push({
          model: modelName,
          role,
          inCatalog,
          inCooldown: Boolean(cooldown),
          cooldownReason: cooldown?.reason,
          cooldownUntil: cooldown ? new Date(cooldown.until).toISOString() : undefined,
          probeStatus: looksDeprecated ? "deprecated" : "ok",
          latencyMs: res.latencyMs,
          detail: looksDeprecated ? "Répond encore mais marqué déprécié" : res.detail,
        });
      } else {
        if (role === "primary") primaryFailed = true;
        warnings.push(`Échec du test live sur "${modelName}" : ${res.detail}`);
        statuses.push({
          model: modelName,
          role,
          inCatalog,
          inCooldown: Boolean(cooldown),
          cooldownReason: cooldown?.reason,
          cooldownUntil: cooldown ? new Date(cooldown.until).toISOString() : undefined,
          probeStatus: "failed",
          latencyMs: res.latencyMs,
          detail: res.detail,
        });
      }
    } else {
      statuses.push({
        model: modelName,
        role,
        inCatalog,
        inCooldown: Boolean(cooldown),
        cooldownReason: cooldown?.reason,
        cooldownUntil: cooldown ? new Date(cooldown.until).toISOString() : undefined,
        probeStatus: looksDeprecated ? "deprecated" : inCatalog === false ? "failed" : "skipped",
        detail: inCatalog === false ? "Absent du catalogue API" : cooldown ? `En pause (${cooldown.reason})` : "Non sondé (secours prêt)",
      });
    }
  }

  // Dernier recours : si aucun modèle configuré n'a répondu, tester le meilleur modèle découvert dynamiquement
  if (!activePrimaryModel && recommendedModels.length > 0) {
    const candidate = recommendedModels.find((m) => !configuredModels.includes(m)) || recommendedModels[0];
    if (candidate) {
      const res = await probeModel(candidate);
      if (res.ok) {
        activePrimaryModel = candidate;
        warnings.push(`Aucun modèle configuré n'a répondu ; bascule d'urgence possible via "${candidate}".`);
        statuses.push({
          model: candidate,
          role: "fallback",
          inCatalog: true,
          inCooldown: false,
          probeStatus: "ok",
          latencyMs: res.latencyMs,
          detail: "Modèle de secours découvert automatiquement",
        });
      }
    }
  }

  let overallStatus: AiMonitorReport["overallStatus"] = "healthy";
  let summary = `Moteur principal opérationnel (${activePrimaryModel}).`;

  if (!activePrimaryModel) {
    overallStatus = "down";
    summary = "Aucun modèle Gemini disponible actuellement pour l'import de factures.";
  } else if (primaryFailed || warnings.length > 0 || activePrimaryModel !== configuredModels[0]) {
    overallStatus = "degraded";
    summary = `Service opérationnel en mode dégradé sur "${activePrimaryModel}" (${warnings.length} alerte(s)).`;
  }

  const report: AiMonitorReport = {
    checkedAt: new Date().toISOString(),
    overallStatus,
    configured: true,
    summary,
    activePrimaryModel,
    warnings,
    recommendedModels,
    models: statuses,
    webhookConfigured,
    lastRuntimeFallback,
  };

  aiMonitorCache = {
    report,
    expiresAt: now + (overallStatus === "healthy" ? MONITOR_CACHE_TTL_MS : 2 * 60 * 1000),
  };

  if (overallStatus !== "healthy") {
    void sendAlertWebhook(`monitor_${overallStatus}`, {
      summary: report.summary,
      warnings: report.warnings,
      recommendedModels: report.recommendedModels,
    });
  }

  return report;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Increase JSON / urlencoded limits for base64 PDF uploads (25 MB binary ~= 34 MB base64)
  app.use(express.json({ limit: "40mb" }));
  app.use(express.urlencoded({ extended: true, limit: "40mb" }));

  // API routes FIRST
  app.get("/api/health", (req, res) => {
    pruneExpiredCooldowns();
    const cooledDownModels = Array.from(modelCooldowns.entries()).map(([model, info]) => ({
      model,
      reason: info.reason,
      until: new Date(info.until).toISOString(),
    }));

    res.json({
      status: "ok",
      ai: {
        configured: Boolean(process.env.GEMINI_API_KEY),
        webhookConfigured: Boolean(process.env.ALERT_WEBHOOK_URL?.trim()),
        primaryModels: getConfiguredModels(),
        cooledDownModels,
        lastCheck: aiMonitorCache?.report
          ? {
              checkedAt: aiMonitorCache.report.checkedAt,
              overallStatus: aiMonitorCache.report.overallStatus,
              activePrimaryModel: aiMonitorCache.report.activePrimaryModel,
            }
          : null,
      },
    });
  });

  app.get("/api/ai-monitor", async (req, res) => {
    const force = req.query.refresh === "1" || req.query.force === "1";
    const report = await runAiHealthCheck(force);
    const httpStatus = report.overallStatus === "down" ? 503 : 200;
    res.status(httpStatus).json(report);
  });

  // POST /api/parse-invoice-pdf
  app.post("/api/parse-invoice-pdf", async (req, res) => {
    const startedAt = Date.now();
    let uploadedFileName: string | undefined;
    let aiClient: GoogleGenAI | null = null;

    try {
      const { fileBase64, mimeType } = req.body || {};
      if (!fileBase64 || typeof fileBase64 !== "string") {
        return res.status(400).json({ error: "Fichier manquant (base64 requis)" });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: "Clé API Gemini non configurée sur le serveur (GEMINI_API_KEY manquante)." });
      }

      const cleanedBase64 = fileBase64.includes(",") ? fileBase64.split(",").pop() || "" : fileBase64;
      const fileBuffer = Buffer.from(cleanedBase64, "base64");
      if (fileBuffer.length === 0) {
        return res.status(400).json({ error: "Le fichier fourni est vide ou corrompu." });
      }
      if (fileBuffer.length > MAX_UPLOAD_BYTES) {
        return res.status(413).json({
          error: `Le document dépasse la taille maximale autorisée (${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} Mo).`,
        });
      }

      aiClient = new GoogleGenAI({ apiKey });
      const effectiveMimeType = mimeType || "application/pdf";

      const prompt = `Tu es un expert comptable et sommelier spécialisé dans le traitement des factures et bons de livraison de vins/champagnes/spiritueux.
Analyse ce document (facture d'achat ou bon de livraison de fournisseur de vin) et extrais fidèlement :
1. Le nom du fournisseur / domaine / négociant (ex: "Domaine Leflaive", "Maison Joseph Drouhin", "SARL Vins Fins", etc.).
2. Le numéro de facture ou de document (ex: "FA-2024-00123", "BL-9921"). Si absent, laisse vide.
3. La date du document au format YYYY-MM-DD. Si absente, utilise la date du jour.
4. Les frais de port ou transport HT (number, 0 si non spécifié ou inclus).
5. La liste de toutes les lignes d'achat de vin / boisson :
   - rawText: Le texte brut de la désignation dans la facture (ex: "2022 Chassagne Montrachet 1er Cru Morgeot 75cl")
   - domainName: Le nom du producteur / domaine / château extrait de la ligne ou de l'en-tête (ex: "Domaine Ramonet")
   - wineName: Le nom précis de la cuvée / appellation / climat (sans le millésime ni le domaine, ex: "Chassagne-Montrachet 1er Cru Morgeot")
   - vintage: Le millésime (ex: "2022", "2020", "NV", "Sans Année")
   - format: Le format de conditionnement (ex: "Bouteille (75cl)", "Magnum (1.5L)", "Demi-bouteille (37.5cl)", "Jéroboam (3L)", etc.)
   - color: La couleur ("Rouge", "Blanc", "Rosé", "Effervescent", "Autre")
   - quantity: Le nombre total de bouteilles / unités achetées (nombre entier positif)
   - unitPriceHT: Le prix unitaire d'achat HT par bouteille/unité en euros (nombre positif)
   - vatRate: Le taux de TVA applicable en pourcentage (ex: 20 pour 20%, 5.5 pour 5.5%, etc.)
   - totalHT: Le montant total HT de la ligne (quantity * unitPriceHT)

Fais très attention à bien décomposer la désignation : sépare bien le domaine, le nom de la cuvée et le millésime pour faciliter le rapprochement automatique.
Sois précis sur les quantités et les prix unitaires.`;

      const baseRequestConfig = {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            provider: { type: Type.STRING, description: "Nom du fournisseur ou domaine émetteur de la facture" },
            invoiceNumber: { type: Type.STRING, description: "Numéro de facture ou bon de livraison" },
            invoiceDate: { type: Type.STRING, description: "Date au format YYYY-MM-DD" },
            shippingCostHT: { type: Type.NUMBER, description: "Montant des frais de port HT en euros" },
            totalHT: { type: Type.NUMBER, description: "Total HT de la facture" },
            totalTTC: { type: Type.NUMBER, description: "Total TTC de la facture" },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  rawText: { type: Type.STRING, description: "Libellé brut de la ligne" },
                  domainName: { type: Type.STRING, description: "Nom du domaine ou producteur" },
                  wineName: { type: Type.STRING, description: "Nom de la cuvée ou appellation" },
                  vintage: { type: Type.STRING, description: "Millésime (ex: 2022 ou NV)" },
                  format: { type: Type.STRING, description: "Format (ex: Bouteille (75cl))" },
                  color: { type: Type.STRING, description: "Couleur (Rouge, Blanc, Rosé, Effervescent, Autre)" },
                  quantity: { type: Type.INTEGER, description: "Quantité reçue" },
                  unitPriceHT: { type: Type.NUMBER, description: "Prix unitaire d'achat HT" },
                  vatRate: { type: Type.NUMBER, description: "Taux de TVA en %" },
                  totalHT: { type: Type.NUMBER, description: "Total HT de la ligne" },
                },
                required: ["rawText", "domainName", "wineName", "quantity", "unitPriceHT"],
              },
            },
          },
          required: ["provider", "items"],
        },
      };

      // Préparer la pièce jointe (inlineData <= 12 Mo, Gemini Files API > 12 Mo)
      let documentPart: any;
      if (fileBuffer.length > INLINE_LIMIT_BYTES) {
        console.log(`[Invoice AI] Fichier volumineux (${(fileBuffer.length / (1024 * 1024)).toFixed(2)} Mo) -> upload via Gemini Files API`);
        const blob = new Blob([fileBuffer], { type: effectiveMimeType });
        let uploaded = await withAttemptTimeout(
          (signal) =>
            aiClient!.files.upload({
              file: blob,
              config: { mimeType: effectiveMimeType, abortSignal: signal },
            }),
          ATTEMPT_TIMEOUT_MS
        );
        uploadedFileName = uploaded.name;

        // Attendre si le fichier est encore en cours de traitement côté Gemini
        let pollAttempts = 0;
        while (uploaded.state === FileState.PROCESSING && uploadedFileName && pollAttempts < 8) {
          await sleep(1000);
          uploaded = await aiClient.files.get({ name: uploadedFileName });
          pollAttempts++;
        }
        if (uploaded.state === FileState.FAILED || !uploaded.uri) {
          throw new Error("Impossible de préparer le fichier PDF volumineux pour l'analyse IA.");
        }
        documentPart = createPartFromUri(uploaded.uri, uploaded.mimeType || effectiveMimeType);
      } else {
        documentPart = {
          inlineData: {
            mimeType: effectiveMimeType,
            data: cleanedBase64,
          },
        };
      }

      const contents = {
        parts: [documentPart, { text: prompt }],
      };

      const configuredModels = getConfiguredModels();
      const modelsTried = new Set<string>();
      let parsedData: any = null;
      let modelUsed = "";
      let attempts = 0;
      let lastError: unknown = null;
      let fatalAbortError: { status: number; message: string } | null = null;

      const trySingleModel = async (modelName: string): Promise<boolean> => {
        attempts++;
        modelsTried.add(modelName);
        let useThinking = true;

        for (let subTry = 0; subTry < 2; subTry++) {
          try {
            console.log(`[Invoice AI] Tentative #${attempts} avec ${modelName}${useThinking ? " (thinking=LOW)" : " (sans thinkingConfig)"}...`);
            const config: any = { ...baseRequestConfig };
            if (useThinking) {
              config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
            }

            const response = await withAttemptTimeout(
              (signal) =>
                aiClient!.models.generateContent({
                  model: modelName,
                  contents,
                  config: { ...config, abortSignal: signal },
                }),
              ATTEMPT_TIMEOUT_MS
            );

            parsedData = safeParseInvoiceJson(response?.text || "");
            modelUsed = modelName;
            console.log(`[Invoice AI] Succès avec ${modelName} (${parsedData.items.length} lignes)`);
            return true;
          } catch (err: any) {
            lastError = err;
            const { status, message } = extractErrorInfo(err);
            const category = classifyGeminiError(err);
            console.warn(`[Invoice AI] Échec ${modelName} [${category}${status ? ` HTTP ${status}` : ""}]: ${message.substring(0, 160)}`);

            if (category === "thinking_unsupported" && useThinking) {
              useThinking = false;
              continue; // retenter immédiatement le même modèle sans thinkingConfig
            }

            if (category === "fatal_auth") {
              void sendAlertWebhook("fatal_auth", {
                model: modelName,
                status,
                summary: `Authentification Gemini refusée (${status || "auth"}): ${message.substring(0, 140)}`,
              });
              fatalAbortError = {
                status: 502,
                message:
                  "Authentification ou droits refusés par l'API Gemini (clé invalide, expirée ou compte restreint). Vérifiez la variable GEMINI_API_KEY.",
              };
              return false;
            }

            if (category === "fatal_payload") {
              fatalAbortError = {
                status: status === 413 ? 413 : 400,
                message:
                  "Le document PDF/image est illisible, corrompu ou dépasse les limites acceptées par le service d'analyse.",
              };
              return false;
            }

            if (category === "not_found") {
              setModelCooldown(modelName, COOLDOWN_NOT_FOUND_MS, "404 / modèle indisponible");
            } else {
              setModelCooldown(modelName, COOLDOWN_TRANSIENT_MS, message.substring(0, 80));
            }
            return false;
          }
        }
        return false;
      };

      // Tour 1 et Tour 2 sur les modèles configurés
      for (let pass = 1; pass <= 2; pass++) {
        pruneExpiredCooldowns();
        const available = configuredModels.filter((m) => !isModelInCooldown(m));
        // Si tous les modèles configurés sont en cooldown, tenter ceux dont le cooldown expire le plus tôt en dernier recours
        const passCandidates =
          available.length > 0
            ? available
            : [...configuredModels].sort((a, b) => {
                const ta = modelCooldowns.get(a)?.until ?? 0;
                const tb = modelCooldowns.get(b)?.until ?? 0;
                return ta - tb;
              });

        for (const modelName of passCandidates) {
          const ok = await trySingleModel(modelName);
          if (ok || fatalAbortError) break;
        }

        if (parsedData || fatalAbortError) break;

        if (pass < 2) {
          const baseDelay = pass === 1 ? 1500 : 3000;
          const jitter = Math.floor(Math.random() * 400);
          console.log(`[Invoice AI] Pause ${baseDelay + jitter}ms avant le tour ${pass + 1}/2...`);
          await sleep(baseDelay + jitter);
        }
      }

      // Auto-découverte dynamique de secours si tous les modèles configurés ont échoué sur indisponibilité/404
      if (!parsedData && !fatalAbortError) {
        const discovered = await discoverFallbackModels(aiClient, modelsTried);
        for (const fallbackModel of discovered.slice(0, 2)) {
          const ok = await trySingleModel(fallbackModel);
          if (ok || fatalAbortError) break;
        }
      }

      if (fatalAbortError) {
        return res.status(fatalAbortError.status).json({
          error: fatalAbortError.message,
          isTemporary: false,
        });
      }

      if (!parsedData) {
        throw (
          lastError ||
          new Error("Le service d'analyse IA est temporairement indisponible. Veuillez réessayer dans quelques instants.")
        );
      }

      if (modelUsed && modelUsed !== configuredModels[0]) {
        lastRuntimeFallback = {
          at: new Date().toISOString(),
          primaryModel: configuredModels[0],
          usedModel: modelUsed,
        };
        void sendAlertWebhook("model_fallback", {
          primaryModel: configuredModels[0],
          usedModel: modelUsed,
          summary: `Bascule automatique vers "${modelUsed}" (modèle principal "${configuredModels[0]}" indisponible).`,
        });
      }

      res.json({
        success: true,
        data: parsedData,
        meta: {
          modelUsed,
          durationMs: Date.now() - startedAt,
          attempts,
        },
      });
    } catch (error: any) {
      console.error("Erreur lors de l'analyse de la facture PDF:", error);
      const { status, message } = extractErrorInfo(error);
      const upper = message.toUpperCase();
      const isOverloaded =
        status === 429 ||
        status === 503 ||
        upper.includes("503") ||
        upper.includes("429") ||
        upper.includes("HIGH DEMAND") ||
        upper.includes("UNAVAILABLE") ||
        upper.includes("RESOURCE_EXHAUSTED") ||
        upper.includes("OVERLOADED") ||
        upper.includes("DÉLAI DÉPASSÉ");

      const userMessage = isOverloaded
        ? "Les moteurs d'intelligence artificielle sont momentanément saturés ou ralentis malgré la bascule automatique. Veuillez cliquer sur 'Réessayer l'analyse' dans quelques secondes."
        : message || "Erreur lors de l'analyse IA de la facture";

      void sendAlertWebhook("ai_down", {
        status,
        isOverloaded,
        summary: `Échec complet d'analyse facture: ${userMessage}`,
        error: message.substring(0, 200),
      });

      res.status(500).json({ error: userMessage, isTemporary: isOverloaded });
    } finally {
      if (uploadedFileName && aiClient) {
        try {
          await aiClient.files.delete({ name: uploadedFileName });
        } catch (cleanupErr) {
          console.warn(`[Invoice AI] Nettoyage fichier Gemini échoué (${uploadedFileName}):`, extractErrorInfo(cleanupErr).message);
        }
      }
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*all", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();

