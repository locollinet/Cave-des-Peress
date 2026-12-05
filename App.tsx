
import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useAppController } from './hooks';
import { Domain, Wine, Client } from './types';
import { Menu, Loader2 } from 'lucide-react';
import { DEFAULT_LOGO_URL, isPurchaseInvoice } from './utils';
import { useFeedback } from './components/FeedbackProvider';

// Eager shell & main view
import Sidebar from './components/Sidebar';
import Dashboard from './components/Dashboard';
import DomainModal from './components/DomainModal';
import WineModal from './components/WineModal';
import ClientModal from './components/ClientModal';
import AdjustmentModal from './components/AdjustmentModal';

// Lazy-loaded secondary views
const Inventory = lazy(() => import('./components/Inventory'));
const Cart = lazy(() => import('./components/Cart'));
const Purchases = lazy(() => import('./components/Purchases'));
const Accounting = lazy(() => import('./components/Accounting'));
const WineMenu = lazy(() => import('./components/WineMenu'));
const SettingsView = lazy(() => import('./components/SettingsView'));
const Clients = lazy(() => import('./components/Clients'));
const Domains = lazy(() => import('./components/Domains'));
const GeneralAccounting = lazy(() => import('./components/GeneralAccounting'));
const VatReport = lazy(() => import('./components/VatReport'));
const MobileInventory = lazy(() => import('./components/MobileInventory'));
const StrategicAnalysis = lazy(() => import('./components/StrategicAnalysis'));
const StockLog = lazy(() => import('./components/StockLog').then((m) => ({ default: m.StockLog })));

const VALID_VIEWS = new Set([
  'dashboard',
  'projection',
  'inventory',
  'stock_log',
  'purchases',
  'domains',
  'sales',
  'clients',
  'accounting',
  'bilan',
  'vat_report',
  'wine_menu',
  'mobile_inventory',
  'settings',
]);

const HASH_ALIASES: Record<string, string> = {
  'mobile-inventory': 'mobile_inventory',
  'stock-log': 'stock_log',
  'general-accounting': 'bilan',
  'vat-report': 'vat_report',
  'wine-menu': 'wine_menu',
  'strategic-analysis': 'projection',
};

function parseHashToView(): string {
  if (typeof window === 'undefined') return 'dashboard';
  const raw = window.location.hash.replace(/^#/, '').trim();
  if (!raw) return 'dashboard';
  const mapped = HASH_ALIASES[raw] || raw;
  return VALID_VIEWS.has(mapped) ? mapped : 'dashboard';
}

const VIEW_TITLES: Record<string, string> = {
  dashboard: "Vue d'ensemble",
  projection: 'Pilotage & Analyse Stratégique',
  inventory: 'Gestion du Stock',
  stock_log: 'Journal des Mouvements de Stock',
  purchases: 'Achats & Réception',
  domains: 'Gestion des Domaines',
  sales: 'Point de Vente',
  clients: 'Clients & Stocks Déportés',
  accounting: 'Facturation',
  bilan: 'Bilan & Gestion',
  vat_report: 'Bilan TVA & Déclarations',
  wine_menu: 'Carte des Vins',
  mobile_inventory: '',
  settings: 'Paramètres',
};

function App() {
  const { notify } = useFeedback();
  const [currentView, setCurrentViewState] = useState<string>(() => parseHashToView());
  const [accountingTab, setAccountingTab] = useState<'proforma' | 'invoice' | 'cancelled' | 'drm'>('proforma');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const { data, isLoading, actions } = useAppController();

  const setCurrentView = (view: string) => {
    const next = VALID_VIEWS.has(view) ? view : 'dashboard';
    setCurrentViewState(next);
    if (typeof window !== 'undefined' && window.location.hash !== `#${next}`) {
      window.history.replaceState(null, '', `#${next}`);
    }
  };

  useEffect(() => {
    const handleHashChange = () => {
      const next = parseHashToView();
      setCurrentViewState(next);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const pendingInvoicesCount = useMemo(
    () =>
      data.invoices.filter(
        (inv) => !isPurchaseInvoice(inv) && inv.status === 'Validated'
      ).length,
    [data.invoices]
  );

  // --- ÉTATS POUR LE TRANSFERT (Inventaire -> Vente/Achat) ---
  const [transferSelection, setTransferSelection] = useState<string[]>([]);

  // --- ÉTATS GLOBAUX POUR LES MODALES ---
  const [domainToEdit, setDomainToEdit] = useState<Domain | null>(null);
  const [isDomainModalOpen, setIsDomainModalOpen] = useState(false);

  const [wineToEdit, setWineToEdit] = useState<Wine | null>(null);
  const [wineInitialData, setWineInitialData] = useState<Partial<Wine> | undefined>(undefined);
  const [isWineModalOpen, setIsWineModalOpen] = useState(false);

  const [clientToEdit, setClientToEdit] = useState<Client | null>(null);
  const [isClientModalOpen, setIsClientModalOpen] = useState(false);

  const [wineToAdjust, setWineToAdjust] = useState<Wine | null>(null);
  const [isAdjustmentModalOpen, setIsAdjustmentModalOpen] = useState(false);

  // --- HANDLERS D'OUVERTURE ---
  const handleEditDomain = (domainId: string) => {
    const domain = data.domains.find(d => d.id === domainId);
    if (domain) {
      setDomainToEdit(domain);
      setIsDomainModalOpen(true);
    } else if (domainId === 'new') {
      setDomainToEdit(null);
      setIsDomainModalOpen(true);
    }
  };

  const handleEditWine = (wineId: string | null, initialData?: Partial<Wine>) => {
    if (wineId) {
      const wine = data.wines.find(w => w.id === wineId);
      if (wine) {
        setWineToEdit(wine);
        setWineInitialData(undefined);
        setIsWineModalOpen(true);
      } else {
        notify("Cette référence n'existe plus dans le catalogue.", 'warning');
      }
    } else {
      setWineToEdit(null);
      setWineInitialData(initialData);
      setIsWineModalOpen(true);
    }
  };

  const handleEditClient = (clientId: string | null) => {
    if (clientId) {
      const client = data.clients.find(c => c.id === clientId);
      if (client) {
        setClientToEdit(client);
        setIsClientModalOpen(true);
      }
    } else {
      setClientToEdit(null);
      setIsClientModalOpen(true);
    }
  };

  // --- HANDLERS DE SAUVEGARDE (Intermédiaires vers actions) ---
  const handleSaveDomain = (domainData: Partial<Domain>) => {
    if (domainToEdit) {
      actions.handleUpdateDomain(domainToEdit.id, domainData);
    } else {
      actions.handleAddDomain({
        id: `d_${Date.now()}`,
        name: domainData.name!,
        region: domainData.region!,
        coefficient: domainData.coefficient!,
        isArchived: false
      });
    }
  };

  const handleSaveWine = (wineData: Wine, domainName?: string, domainCoef?: number, domainRegion?: string) => {
    if (wineToEdit) {
      actions.handleUpdateProduct(wineData);
    } else {
      actions.handleAddProduct(wineData, domainName, domainCoef, domainRegion);
    }
  };

  const handleSaveClient = (clientData: Client) => {
    if (clientToEdit) {
      actions.handleClientUpdate(clientData);
    } else {
      actions.handleAddClient(clientData);
    }
  };

  // --- HANDLER TRANSFERT INVENTAIRE ---
  const handleTransferTo = (wineIds: string[], destination: 'sales' | 'purchases') => {
    setTransferSelection(wineIds);
    setCurrentView(destination);
  };

  const clearTransferSelection = () => {
    setTransferSelection([]);
  };

  const isInitialBlockingLoad = isLoading && data.wines.length === 0 && data.invoices.length === 0;
  const pageTitle = VIEW_TITLES[currentView] ?? '';

  return (
    <div className="flex min-h-screen bg-[#f8f7f4] flex-col md:flex-row">
      <Sidebar 
        currentView={currentView} 
        onViewChange={setCurrentView} 
        logo={data.logo}
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
        pendingInvoicesCount={pendingInvoicesCount}
      />

      {/* Mobile Header - Bandeau sombre avec logo officiel */}
      <div className="md:hidden bg-slate-900 border-b border-slate-800 px-4 py-2.5 flex items-center justify-between sticky top-0 z-10 shadow-sm text-white print:hidden">
        <div className="flex items-center gap-3">
          <button onClick={() => setIsMobileMenuOpen(true)} className="text-slate-300 hover:text-white focus:outline-none p-1.5 rounded-md hover:bg-slate-800 transition-colors" aria-label="Menu">
            <Menu size={22} />
          </button>
          <div className="bg-white rounded-md px-2 py-1 flex items-center justify-center shadow-sm">
            <img 
              src={data.logo && data.logo.length > 50 ? data.logo : DEFAULT_LOGO_URL} 
              alt="La Cave des PERESS" 
              className="h-8 w-auto max-w-[150px] object-contain"
            />
          </div>
        </div>
        {pageTitle && (
          <span className="text-xs font-medium text-slate-300 truncate max-w-[140px]">{pageTitle}</span>
        )}
      </div>

      <main className="md:ml-64 flex-1 p-4 md:p-8 overflow-x-hidden print:ml-0 print:p-0 relative">
        {pageTitle && (
          <header className="flex justify-between items-center mb-6 md:mb-8 print:hidden">
            <div>
              <h2 className="font-serif text-2xl md:text-3xl font-bold text-slate-900 tracking-tight">
                {pageTitle}
              </h2>
            </div>
          </header>
        )}

        {isInitialBlockingLoad ? (
          <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-slate-600">
            <Loader2 size={32} className="animate-spin text-[#722f37]" />
            <p className="text-sm font-medium">Chargement de votre cave et de la comptabilité...</p>
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="min-h-[45vh] flex flex-col items-center justify-center gap-2.5 text-slate-500">
                <Loader2 size={24} className="animate-spin text-[#722f37]" />
                <span className="text-xs font-medium">Chargement du module...</span>
              </div>
            }
          >
            {currentView === 'dashboard' && (
              <Dashboard 
                wines={data.wines} 
                domains={data.domains}
                invoices={data.invoices} 
                movements={data.stockMovements} 
                clients={data.clients} 
                expenses={data.expenses}
                onNavigate={setCurrentView}
              />
            )}
            {currentView === 'stock_log' && (
              <StockLog 
                movements={data.stockMovements}
                wines={data.wines}
                domains={data.domains}
              />
            )}
            {currentView === 'projection' && (
              <StrategicAnalysis
                wines={data.wines}
                invoices={data.invoices}
                movements={data.stockMovements}
                clients={data.clients}
                expenses={data.expenses}
                domains={data.domains}
                selectedYear="all"
              />
            )}
            {currentView === 'inventory' && (
              <Inventory 
                wines={data.wines} 
                domains={data.domains} 
                clients={data.clients}
                invoices={data.invoices} 
                stockMovements={data.stockMovements} 
                facCount={data.facCount} 
                proCount={data.proCount}
                onStockUpdate={actions.handleStockUpdate} 
                onAddProduct={actions.handleAddProduct}
                onUpdateProduct={actions.handleUpdateProduct}
                onDeleteProduct={actions.handleDeleteProduct}
                onUpdateDomain={actions.handleUpdateDomain}
                onToggleArchive={actions.handleToggleArchive}
                onRestoreBackup={() => {}} 
                onResetData={() => {}} 
                onEditDomain={handleEditDomain} 
                onEditWine={handleEditWine}
                onOpenAdjustmentModal={(wine) => { setWineToAdjust(wine); setIsAdjustmentModalOpen(true); }}
                onTransferTo={handleTransferTo}
                onConfirmPurchase={actions.handleReception}
              />
            )}
            {currentView === 'mobile_inventory' && (
              <MobileInventory 
                wines={data.wines} 
                domains={data.domains}
                onStockUpdate={actions.handleStockUpdate}
                onOpenAdjustmentModal={(wine) => { setWineToAdjust(wine); setIsAdjustmentModalOpen(true); }}
                onAddProduct={actions.handleAddProduct}
                onExit={() => setCurrentView('dashboard')}
                onEditDomain={handleEditDomain} 
                onEditWine={handleEditWine}
              />
            )}
            {currentView === 'purchases' && (
              <Purchases 
                wines={data.wines} 
                domains={data.domains} 
                stockMovements={data.stockMovements}
                invoices={data.invoices}
                initialSelection={transferSelection}
                onClearInitialSelection={clearTransferSelection}
                onConfirmPurchase={actions.handleReception}
                onCancelPurchase={actions.handleCancelReception}
                onDeleteInvoice={actions.handleDeleteInvoice}
                onUpdatePurchaseItem={actions.handleUpdateReceptionItem}
                onUpdateShippingCost={actions.handleUpdateReceptionShippingCost}
                onEditDomain={handleEditDomain}
                onEditWine={handleEditWine}
                onUpdatePayment={actions.handleUpdatePurchasePayment}
                onAddDomain={actions.handleAddDomain}
                onAddProduct={actions.handleAddProduct}
              />
            )}
            {currentView === 'domains' && (
              <Domains 
                domains={data.domains} 
                onAddDomain={actions.handleAddDomain}
                onUpdateDomain={actions.handleUpdateDomain}
                onDeleteDomain={actions.handleDeleteDomain}
                onEditDomain={handleEditDomain} 
              />
            )}
            {currentView === 'sales' && (
              <Cart 
                 wines={data.wines} 
                 domains={data.domains} 
                 clients={data.clients} 
                 initialSelection={transferSelection}
                 onClearInitialSelection={clearTransferSelection}
                 onCreateInvoice={async (clientName, items, type, shipping) => {
                    const ok = await actions.handleCreateInvoice(clientName, items, type, undefined, shipping);
                    if (ok) {
                      setAccountingTab(type === 'Invoice' ? 'invoice' : 'proforma');
                      setCurrentView('accounting');
                    }
                    return ok;
                 }}
                 onEditDomain={handleEditDomain}
                 onEditWine={handleEditWine}
                 onEditClient={handleEditClient}
              />
            )}
            {currentView === 'clients' && (
              <Clients 
                clients={data.clients} 
                wines={data.wines} 
                domains={data.domains} 
                invoices={data.invoices}
                logo={data.logo}
                onUpdateClient={actions.handleClientUpdate}
                onAddClient={actions.handleAddClient}
                onDeleteClient={actions.handleDeleteClient}
                onCreateInvoice={async (name, items, type, clientId) => {
                   const ok = await actions.handleCreateInvoice(name, items, type, clientId);
                   if (ok) {
                     setAccountingTab(type === 'Invoice' ? 'invoice' : 'proforma');
                     setCurrentView('accounting');
                   }
                   return ok;
                }}
                onStockTransfer={actions.handleStockTransfer}
                onBulkStockTransfer={actions.handleBulkStockTransfer}
                onEditDomain={handleEditDomain}
                onEditWine={handleEditWine}
                onEditClient={handleEditClient}
              />
            )}
            {currentView === 'accounting' && (
              <Accounting 
                invoices={data.invoices}
                clients={data.clients}
                wines={data.wines}
                domains={data.domains}
                stockMovements={data.stockMovements}
                onUpdateStatus={actions.handleInvoiceStatusUpdate}
                onUpdateInvoice={actions.handleUpdateInvoice}
                onRenumberInvoice={actions.handleRenumberInvoice}
                onDeleteInvoice={actions.handleDeleteInvoice}
                onDeleteInvoiceWithoutStock={actions.handleDeleteInvoiceWithoutStock}
                logo={data.logo} 
                onEditClient={handleEditClient}
                onEditWine={handleEditWine}
                onImportHistoricalInvoice={actions.handleImportHistoricalInvoice}
                defaultTab={accountingTab}
              />
            )}
            {currentView === 'bilan' && (
              <GeneralAccounting 
                defaultTab="report"
                expenses={data.expenses}
                categories={data.expenseCategories}
                assets={data.assets}
                invoices={data.invoices}
                stockMovements={data.stockMovements}
                onAddExpense={actions.handleAddExpense}
                onDeleteExpense={actions.handleDeleteExpense}
                onAddCategory={actions.handleAddCategory}
                onDeleteCategory={actions.handleDeleteCategory}
                onAddAsset={actions.handleAddAsset}
                onDeleteAsset={actions.handleDeleteAsset}
              />
            )}
            {currentView === 'vat_report' && (
              <VatReport 
                invoices={data.invoices}
                expenses={data.expenses}
                wines={data.wines}
                domains={data.domains}
              />
            )}
            {currentView === 'wine_menu' && <WineMenu wines={data.wines} domains={data.domains} isEmbedded={true} logo={data.logo} onUpdateWine={actions.handleUpdateProduct} onEditWine={() => handleEditWine(null)} />}
            {currentView === 'settings' && (
              <SettingsView
                wines={data.wines}
                domains={data.domains}
                invoices={data.invoices}
                clients={data.clients}
                stockMovements={data.stockMovements}
                expenses={data.expenses}
                expenseCategories={data.expenseCategories}
                assets={data.assets}
                facCount={data.facCount}
                proCount={data.proCount}
                logo={data.logo} 
                onLogoUpdate={actions.setLogo}
              />
            )}
          </Suspense>
        )}

        {/* --- MODALES GLOBALES --- */}
        <DomainModal 
          isOpen={isDomainModalOpen}
          onClose={() => setIsDomainModalOpen(false)}
          domain={domainToEdit || undefined}
          onSave={handleSaveDomain}
        />

        <WineModal
          isOpen={isWineModalOpen}
          onClose={() => setIsWineModalOpen(false)}
          wine={wineToEdit || undefined}
          initialData={wineInitialData}
          wines={data.wines}
          domains={data.domains}
          invoices={data.invoices}
          clients={data.clients}
          onSave={handleSaveWine}
        />

        <ClientModal
          isOpen={isClientModalOpen}
          onClose={() => setIsClientModalOpen(false)}
          client={clientToEdit || undefined}
          onSave={handleSaveClient}
        />

        <AdjustmentModal 
          isOpen={isAdjustmentModalOpen}
          onClose={() => setIsAdjustmentModalOpen(false)}
          wine={wineToAdjust}
          onConfirm={actions.handleStockUpdate}
        />

      </main>
    </div>
  );
}

export default App;
