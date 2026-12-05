import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  ImageIcon,
  Save,
  Upload,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  Building2,
  Landmark,
  Bell,
  ShieldCheck,
} from 'lucide-react';
import { Wine, Domain, Invoice, StockMovement, Client, Expense, ExpenseCategory, Asset } from '../types';
import {
  DEFAULT_LOGO_URL,
  CompanyPrintSettings,
  DEFAULT_COMPANY_SETTINGS,
  getCompanySettings,
  saveCompanySettings,
} from '../utils';
import { useFeedback } from './FeedbackProvider';

type AiModelHealth = {
  model: string;
  role: 'primary' | 'fallback';
  inCatalog: boolean | null;
  inCooldown: boolean;
  cooldownReason?: string;
  cooldownUntil?: string;
  probeStatus: 'ok' | 'failed' | 'skipped' | 'deprecated';
  latencyMs?: number;
  detail?: string;
};

type AiMonitorReport = {
  checkedAt: string;
  overallStatus: 'healthy' | 'degraded' | 'down';
  configured: boolean;
  summary: string;
  activePrimaryModel: string | null;
  warnings: string[];
  recommendedModels: string[];
  models: AiModelHealth[];
  webhookConfigured: boolean;
  lastRuntimeFallback?: {
    at: string;
    primaryModel: string;
    usedModel: string;
  } | null;
};

const SettingsView = ({
  wines,
  domains,
  invoices,
  clients = [],
  stockMovements,
  expenses = [],
  expenseCategories = [],
  assets = [],
  facCount,
  proCount,
  logo,
  onLogoUpdate,
}: {
  wines: Wine[];
  domains: Domain[];
  invoices: Invoice[];
  clients?: Client[];
  stockMovements: StockMovement[];
  expenses?: Expense[];
  expenseCategories?: ExpenseCategory[];
  assets?: Asset[];
  facCount: number;
  proCount: number;
  logo: string;
  onLogoUpdate: (newLogo: string) => void;
}) => {
  const { notify } = useFeedback();
  const logoInputRef = useRef<HTMLInputElement>(null);

  // --- AI Monitoring State ---
  const [aiReport, setAiReport] = useState<AiMonitorReport | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiFetchError, setAiFetchError] = useState<string | null>(null);

  // --- Company & RIB Print Settings State ---
  const [companySettings, setCompanySettings] = useState<CompanyPrintSettings>(() => getCompanySettings());

  const fetchAiMonitor = useCallback(async (forceRefresh = false) => {
    setAiLoading(true);
    setAiFetchError(null);
    try {
      const res = await fetch(forceRefresh ? '/api/ai-monitor?refresh=1' : '/api/ai-monitor');
      const data = await res.json().catch(() => null);
      if (data && typeof data === 'object' && 'overallStatus' in data) {
        setAiReport(data as AiMonitorReport);
        if (forceRefresh) {
          if (data.overallStatus === 'healthy') {
            notify('Diagnostic IA : tous les modèles répondent correctement.', 'success');
          } else if (data.overallStatus === 'degraded') {
            notify('Diagnostic IA : mode dégradé (modèle de secours actif).', 'warning');
          } else {
            notify('Diagnostic IA : service indisponible.', 'error');
          }
        }
      } else {
        setAiFetchError(`Réponse inattendue du serveur (${res.status}).`);
      }
    } catch (err: any) {
      setAiFetchError(err?.message || 'Impossible de joindre /api/ai-monitor.');
    } finally {
      setAiLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    fetchAiMonitor(false);
  }, [fetchAiMonitor]);

  const handleFullBackup = () => {
    const now = new Date();
    const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const backupData = {
      exportedAt: now.toISOString(),
      wines,
      domains,
      invoices,
      clients,
      stockMovements,
      expenses,
      expenseCategories,
      assets,
      facCount,
      proCount,
      companySettings,
      logo,
    };
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute('href', url);
    downloadAnchorNode.setAttribute('download', `BACKUP_CAVE_PERESS_${localDate}.json`);
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
    URL.revokeObjectURL(url);
    notify('Sauvegarde complète (.json) téléchargée.', 'success');
  };

  const handleLogoUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      if (file.size > 500000) {
        notify("L'image est trop volumineuse (Max 500Ko). Veuillez la réduire.", 'warning');
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const result = e.target?.result as string;
        onLogoUpdate(result);
        notify('Logo mis à jour.', 'success');
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSaveCompanySettings = (e: React.FormEvent) => {
    e.preventDefault();
    saveCompanySettings(companySettings);
    notify('Coordonnées & RIB enregistrés pour les impressions.', 'success');
  };

  const handleResetCompanySettings = () => {
    setCompanySettings(DEFAULT_COMPANY_SETTINGS);
    saveCompanySettings(DEFAULT_COMPANY_SETTINGS);
    notify('Coordonnées par défaut restaurées.', 'info');
  };

  const statusConfig =
    aiReport?.overallStatus === 'healthy'
      ? {
          badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
          label: 'Opérationnelle',
          Icon: CheckCircle2,
          iconColor: 'text-emerald-600',
        }
      : aiReport?.overallStatus === 'degraded'
        ? {
            badge: 'bg-amber-100 text-amber-800 border-amber-200',
            label: 'Dégradée (Secours actif)',
            Icon: AlertTriangle,
            iconColor: 'text-amber-600',
          }
        : {
            badge: 'bg-red-100 text-red-800 border-red-200',
            label: 'Hors service',
            Icon: XCircle,
            iconColor: 'text-red-600',
          };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* SURVEILLANCE & DIAGNOSTIC IA */}
      <div className="bg-white rounded-xl shadow-sm border border-stone-200 p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
              <Sparkles size={20} className="text-[#722f37]" />
              Surveillance & Diagnostic IA (Import Factures)
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              Détection proactive des dépréciations de modèles Gemini, quotas et bascules de secours
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {aiReport && (
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${statusConfig.badge}`}>
                <statusConfig.Icon size={14} className={statusConfig.iconColor} />
                {statusConfig.label}
              </span>
            )}
            <button
              type="button"
              onClick={() => fetchAiMonitor(true)}
              disabled={aiLoading}
              className="px-3.5 py-2 bg-[#722f37] hover:bg-[#5b252c] disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center gap-2 shadow-sm transition-colors"
            >
              <RefreshCw size={14} className={aiLoading ? 'animate-spin' : ''} />
              {aiLoading ? 'Test en cours...' : "Tester l'IA maintenant"}
            </button>
          </div>
        </div>

        {aiFetchError ? (
          <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800 flex items-start gap-2">
            <AlertTriangle size={18} className="shrink-0 mt-0.5 text-red-600" />
            <div>
              <p className="font-semibold">Impossible d'interroger le diagnostic serveur</p>
              <p className="text-xs text-red-700 mt-0.5">{aiFetchError}</p>
            </div>
          </div>
        ) : !aiReport ? (
          <div className="p-6 text-center text-sm text-gray-500 flex items-center justify-center gap-2">
            <RefreshCw size={16} className="animate-spin text-[#722f37]" />
            Chargement de l'état des modèles IA...
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="text-gray-700">
                <span className="font-semibold text-gray-900">{aiReport.summary}</span>
                {aiReport.activePrimaryModel && (
                  <span className="ml-2 inline-block px-2 py-0.5 rounded bg-white border border-stone-200 font-mono text-[11px] text-[#722f37]">
                    Actif : {aiReport.activePrimaryModel}
                  </span>
                )}
              </div>
              <div className="text-gray-500 flex items-center gap-1.5 shrink-0">
                <Clock size={12} />
                Vérifié le {new Date(aiReport.checkedAt).toLocaleString('fr-FR')}
              </div>
            </div>

            {aiReport.lastRuntimeFallback && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-600" />
                <div>
                  <strong>Bascule récente constatée :</strong> le modèle principal{' '}
                  <code className="font-mono bg-white px-1 rounded">{aiReport.lastRuntimeFallback.primaryModel}</code> a
                  basculé vers{' '}
                  <code className="font-mono bg-white px-1 rounded">{aiReport.lastRuntimeFallback.usedModel}</code> le{' '}
                  {new Date(aiReport.lastRuntimeFallback.at).toLocaleString('fr-FR')}.
                </div>
              </div>
            )}

            {aiReport.warnings.length > 0 && (
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg space-y-1">
                <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle size={14} className="text-amber-600" /> Alertes détectées
                </div>
                <ul className="list-disc pl-5 text-xs text-amber-800 space-y-0.5">
                  {aiReport.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="overflow-x-auto border border-stone-200 rounded-lg">
              <table className="w-full text-left text-xs min-w-[560px]">
                <thead className="bg-stone-50 border-b border-stone-200 text-gray-500 uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Modèle</th>
                    <th className="px-4 py-2.5">Rôle</th>
                    <th className="px-4 py-2.5">Statut</th>
                    <th className="px-4 py-2.5">Catalogue</th>
                    <th className="px-4 py-2.5 text-right">Latence</th>
                    <th className="px-4 py-2.5">Détail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {aiReport.models.map((m) => (
                    <tr key={m.model} className="hover:bg-stone-50/70">
                      <td className="px-4 py-2.5 font-mono font-semibold text-gray-900">{m.model}</td>
                      <td className="px-4 py-2.5">
                        <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${m.role === 'primary' ? 'bg-[#722f37]/10 text-[#722f37]' : 'bg-stone-100 text-gray-600'}`}>
                          {m.role === 'primary' ? 'Principal' : 'Secours'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            m.probeStatus === 'ok'
                              ? 'bg-emerald-100 text-emerald-800'
                              : m.probeStatus === 'deprecated' || m.probeStatus === 'failed'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {m.probeStatus === 'ok'
                            ? 'OK'
                            : m.probeStatus === 'deprecated'
                              ? 'Déprécié / Absent'
                              : m.probeStatus === 'failed'
                                ? 'Erreur'
                                : 'Ignoré'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-gray-600">
                        {m.inCatalog === true ? 'Présent' : m.inCatalog === false ? 'Absent' : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-gray-600">
                        {m.latencyMs !== undefined ? `${m.latencyMs} ms` : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-gray-500">
                        {m.inCooldown ? (
                          <span className="text-amber-700 font-medium">
                            Cooldown ({m.cooldownReason || 'temporaire'})
                          </span>
                        ) : (
                          m.detail || '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {aiReport.recommendedModels.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
                <span className="font-semibold">Modèles recommandés détectés :</span>
                {aiReport.recommendedModels.map((model) => (
                  <span key={model} className="px-2 py-0.5 bg-stone-100 border border-stone-200 rounded font-mono text-[11px] text-gray-800">
                    {model}
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-stone-100 text-[11px] text-gray-500">
              <div className="flex items-center gap-1.5">
                <Bell size={13} className={aiReport.webhookConfigured ? 'text-emerald-600' : 'text-gray-400'} />
                <span>
                  Alertes webhook temps réel (<code>ALERT_WEBHOOK_URL</code>) :{' '}
                  <strong className={aiReport.webhookConfigured ? 'text-emerald-700' : 'text-gray-600'}>
                    {aiReport.webhookConfigured ? 'Activées' : 'Non configurées'}
                  </strong>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <ShieldCheck size={13} className="text-[#722f37]" />
                <span>Vérification hebdomadaire automatique le lundi à 07h30 UTC (GitHub Actions + Issue auto).</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* COORDONNÉES & RIB FACTURATION */}
      <form onSubmit={handleSaveCompanySettings} className="bg-white rounded-xl shadow-sm border border-stone-200 p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
              <Building2 size={20} className="text-[#722f37]" />
              Coordonnées & RIB Facturation
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              Informations affichées sur les factures, pro formas et cartes des vins imprimées
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetCompanySettings}
              className="px-3 py-1.5 border border-stone-300 text-gray-600 hover:bg-stone-50 rounded-lg text-xs font-medium flex items-center gap-1.5"
            >
              <RotateCcw size={14} /> Défaut
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 bg-[#722f37] hover:bg-[#5b252c] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-sm"
            >
              <Save size={14} /> Enregistrer
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <div>
            <label className="block text-xs font-semibold text-gray-600 uppercase mb-1">Nom de la société</label>
            <input
              type="text"
              value={companySettings.companyName}
              onChange={(e) => setCompanySettings({ ...companySettings, companyName: e.target.value })}
              className="w-full px-3 py-2 border border-stone-300 rounded-lg outline-none focus:ring-2 focus:ring-[#722f37]/30"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 uppercase mb-1">Pays</label>
            <input
              type="text"
              value={companySettings.country}
              onChange={(e) => setCompanySettings({ ...companySettings, country: e.target.value })}
              className="w-full px-3 py-2 border border-stone-300 rounded-lg outline-none focus:ring-2 focus:ring-[#722f37]/30"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 uppercase mb-1">Adresse (Ligne 1)</label>
            <input
              type="text"
              value={companySettings.addressLine1}
              onChange={(e) => setCompanySettings({ ...companySettings, addressLine1: e.target.value })}
              className="w-full px-3 py-2 border border-stone-300 rounded-lg outline-none focus:ring-2 focus:ring-[#722f37]/30"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 uppercase mb-1">Code postal & Ville</label>
            <input
              type="text"
              value={companySettings.addressLine2}
              onChange={(e) => setCompanySettings({ ...companySettings, addressLine2: e.target.value })}
              className="w-full px-3 py-2 border border-stone-300 rounded-lg outline-none focus:ring-2 focus:ring-[#722f37]/30"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 uppercase mb-1">Téléphone</label>
            <input
              type="text"
              value={companySettings.phone}
              onChange={(e) => setCompanySettings({ ...companySettings, phone: e.target.value })}
              className="w-full px-3 py-2 border border-stone-300 rounded-lg outline-none focus:ring-2 focus:ring-[#722f37]/30"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 uppercase mb-1">Email</label>
            <input
              type="email"
              value={companySettings.email}
              onChange={(e) => setCompanySettings({ ...companySettings, email: e.target.value })}
              className="w-full px-3 py-2 border border-stone-300 rounded-lg outline-none focus:ring-2 focus:ring-[#722f37]/30"
            />
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-stone-200">
          <h3 className="text-xs font-bold uppercase text-gray-500 flex items-center gap-1.5 mb-3">
            <Landmark size={14} className="text-[#722f37]" /> Coordonnées Bancaires (RIB)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Banque</label>
              <input
                type="text"
                value={companySettings.bankName}
                onChange={(e) => setCompanySettings({ ...companySettings, bankName: e.target.value })}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg outline-none focus:ring-2 focus:ring-[#722f37]/30"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">IBAN</label>
              <input
                type="text"
                value={companySettings.iban}
                onChange={(e) => setCompanySettings({ ...companySettings, iban: e.target.value })}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono text-xs outline-none focus:ring-2 focus:ring-[#722f37]/30"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">BIC</label>
              <input
                type="text"
                value={companySettings.bic}
                onChange={(e) => setCompanySettings({ ...companySettings, bic: e.target.value })}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono text-xs outline-none focus:ring-2 focus:ring-[#722f37]/30"
              />
            </div>
          </div>

          <label className="mt-3 inline-flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={companySettings.showRibWarning}
              onChange={(e) => setCompanySettings({ ...companySettings, showRibWarning: e.target.checked })}
              className="rounded border-stone-300 text-[#722f37] focus:ring-[#722f37]"
            />
            Afficher l'alerte « Attention Nouveau RIB » sur les factures imprimées
          </label>
        </div>

        <div className="mt-4">
          <label className="block text-xs font-semibold text-gray-600 uppercase mb-1">Pied de page légal (Mentions légales / SIREN / TVA)</label>
          <textarea
            rows={2}
            value={companySettings.legalFooter}
            onChange={(e) => setCompanySettings({ ...companySettings, legalFooter: e.target.value })}
            className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs outline-none focus:ring-2 focus:ring-[#722f37]/30"
          />
        </div>
      </form>

      {/* LOGO */}
      <div className="bg-white rounded-xl shadow-sm border border-stone-200 p-6">
        <h2 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
          <ImageIcon size={20} className="text-[#722f37]" /> Personnalisation Logo
        </h2>
        <div className="p-4 border border-stone-100 bg-stone-50 rounded-lg flex flex-col sm:flex-row sm:items-center gap-6">
          <div className="shrink-0 w-36 h-24 bg-white rounded-lg border border-stone-200 flex items-center justify-center p-2 overflow-hidden shadow-xs">
            <img
              src={logo && logo.length > 50 ? logo : DEFAULT_LOGO_URL}
              alt="Logo de l'entreprise"
              className="w-full h-full object-contain"
            />
          </div>
          <div className="flex-1">
            <h4 className="font-semibold text-gray-900 mb-1">Logo de l'entreprise</h4>
            <p className="text-sm text-gray-500 mb-4">
              Ce logo apparaîtra en haut à gauche de toutes vos factures et devis. (Format conseillé: PNG transparent ou JPG, max 500Ko)
            </p>
            <input
              type="file"
              accept="image/png, image/jpeg"
              ref={logoInputRef}
              className="hidden"
              onChange={handleLogoUpload}
            />
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="px-4 py-2 bg-white border border-stone-300 text-gray-700 rounded-lg hover:bg-stone-100 transition-colors text-sm font-medium"
              >
                Choisir un fichier...
              </button>
              {logo && (
                <button
                  type="button"
                  onClick={() => {
                    onLogoUpdate('');
                    notify('Logo réinitialisé par défaut.', 'info');
                  }}
                  className="px-4 py-2 text-[#722f37] hover:bg-[#722f37]/5 rounded-lg text-sm font-medium flex items-center gap-2"
                >
                  <RotateCcw size={16} /> Réinitialiser (Défaut)
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* SAUVEGARDE JSON COMPLÈTE */}
      <div className="bg-white rounded-xl shadow-sm border border-stone-200 p-6">
        <h2 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
          <Save size={20} className="text-[#722f37]" /> Sauvegarde Locale Complète (Sécurité)
        </h2>
        <div className="p-4 border border-stone-200 bg-stone-50 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h4 className="font-semibold text-gray-900 mb-1">Export JSON intégral (8 collections)</h4>
            <p className="text-xs text-gray-600">
              Télécharge une copie complète de toutes vos données ({wines.length} vins, {domains.length} domaines, {invoices.length} documents, {clients.length} clients, {stockMovements.length} mouvements, {expenses.length} dépenses, {assets.length} immobilisations).
            </p>
          </div>
          <button
            type="button"
            onClick={handleFullBackup}
            className="shrink-0 px-5 py-2.5 bg-[#722f37] text-white rounded-lg hover:bg-[#5b252c] transition-colors text-sm font-semibold flex items-center justify-center gap-2 shadow-sm"
          >
            <Upload size={16} className="rotate-180" /> Télécharger Sauvegarde (.json)
          </button>
        </div>
      </div>
    </div>
  );
};

export default SettingsView;
