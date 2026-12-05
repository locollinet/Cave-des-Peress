
import React, { useMemo, useState } from 'react';
import { Package, TrendingUp, Euro, Wallet, TrendingDown, Scale, History } from 'lucide-react';
import { Wine, Invoice, StockMovement, Client, Expense, Domain } from '../types';
import { formatCurrency, getAvailableYears, getSellingPrice, isPurchaseInvoice, parseSmartDate, parseYear } from '../utils';
import { calculateVatReport } from '../src/services/vatService';

const Dashboard = ({ 
  wines, 
  domains,
  invoices, 
  movements,
  clients,
  expenses,
  onNavigate
}: { 
  wines: Wine[], 
  domains: Domain[],
  invoices: Invoice[], 
  movements: StockMovement[],
  clients: Client[],
  expenses: Expense[],
  onNavigate?: (view: string) => void
}) => {
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number | 'all'>(currentYear);
  const isGlobal = selectedYear === 'all';
  const activeWines = useMemo(() => wines.filter(w => !w.isArchived), [wines]);

  const wineMap = useMemo(() => new Map<string, Wine>(wines.map(w => [w.id, w])), [wines]);
  const domainMap = useMemo(() => new Map<string, Domain>(domains.map(d => [d.id, d])), [domains]);

  const availableYears = useMemo(() => {
    const dates = [
      ...invoices.flatMap(i => [i.invoiceDate, i.date, i.paymentDate]),
      ...expenses.map(e => e.date)
    ];
    return getAvailableYears(dates, 2023).sort((a, b) => b - a);
  }, [invoices, expenses]);
  
  // 1. STOCK VALORISATION (Identique)
  const mainStockValue = activeWines.reduce((acc, wine) => acc + (wine.buyingPriceHT * wine.stock), 0);
  const externalStockValue = clients.reduce((total, client) => {
    return total + client.externalStock.reduce((clientTotal, item) => {
      const wine = wineMap.get(item.wineId);
      return clientTotal + (item.quantity * (wine?.buyingPriceHT || 0));
    }, 0);
  }, 0);
  const totalStockValue = mainStockValue + externalStockValue;

  // 1.1 POTENTIAL REVENUE
  const totalPotentialRevenue = activeWines.reduce((acc, wine) => {
    const domain = domainMap.get(wine.domainId);
    const sellingPrice = getSellingPrice(wine, domain);
    return acc + (wine.stock * sellingPrice);
  }, 0) + clients.reduce((total, client) => {
    return total + client.externalStock.reduce((cTotal, item) => {
       const wine = wineMap.get(item.wineId);
       const domain = wine ? domainMap.get(wine.domainId) : undefined;
       const sellingPrice = wine ? getSellingPrice(wine, domain) : 0;
       return cTotal + (item.quantity * sellingPrice);
    }, 0);
  }, 0);

  const potentialMargin = totalPotentialRevenue - totalStockValue;

  // 2. CA ÉVOLUTIONS (Facturé vs Encaissé)
  const salesInvoices = invoices.filter(i => 
    i.type === 'Sale' && 
    (i.status === 'Paid' || i.status === 'Validated') &&
    (selectedYear === 'all' || parseYear(i.invoiceDate || i.date) === selectedYear)
  );

  // CA Facturé hors prestation (en respectant les cadeaux/offerts à 0€)
  const revenueFactureHT = salesInvoices.reduce((acc, inv) => {
     const invTotal = inv.items.filter(item => !item.isService).reduce((itemAcc, item) => {
       const unitPrice = item.isGift ? 0 : item.sellingPriceHT;
       return itemAcc + (unitPrice * item.quantity);
     }, 0);
     return acc + invTotal;
  }, 0);

  // Marge Commerciale (CA Facturé - Coût Achat des bouteilles vendues) - HORS PRESTATION
  const commercialMarginHT = salesInvoices.reduce((acc, inv) => {
    const invoiceMargin = inv.items.filter(item => !item.isService).reduce((itemAcc, item) => {
       const wine = wineMap.get(item.id);
       const unitPrice = item.isGift ? 0 : item.sellingPriceHT;
       const cost = (item as any).purchasePriceHT || wine?.buyingPriceHT || 0;
       return itemAcc + ((unitPrice - cost) * item.quantity);
    }, 0);
    return acc + invoiceMargin;
  }, 0);

  const marginPercentage = revenueFactureHT > 0 ? (commercialMarginHT / revenueFactureHT) * 100 : 0;
  
  // "En Caisse" = Status Paid, basé sur la date de PAIEMENT
  const paidInvoices = invoices.filter(i => 
    i.type === 'Sale' && 
    i.status === 'Paid' && 
    i.paymentDate && 
    (selectedYear === 'all' || parseYear(i.paymentDate) === selectedYear)
  );
  const revenuePaidTTC = paidInvoices.reduce((acc, i) => acc + i.totalTTC, 0);

  // "À Encaisser" = Status Validated, basé sur la date de FACTURE
  const pendingInvoices = invoices.filter(i => 
    i.type === 'Sale' && 
    i.status === 'Validated' &&
    (selectedYear === 'all' || parseYear(i.invoiceDate || i.date) === selectedYear)
  );
  const revenuePendingTTC = pendingInvoices.reduce((acc, i) => acc + i.totalTTC, 0);

  // 3. ACHATS VINS TTC (Dépenses Stock)
  const purchaseGroups = useMemo(() => {
     const groups: Record<string, { totalHT: number, totalTVA: number, totalTTC: number, status: string, date: string, paymentDate?: string }> = {};
     invoices
      .filter(isPurchaseInvoice)
      .forEach(i => {
         const key = `${i.id}`;
         if (!groups[key]) {
            groups[key] = { 
                totalHT: i.totalHT || 0, 
                totalTVA: i.totalTVA || 0, 
                totalTTC: i.totalTTC || 0, 
                status: i.status === 'Paid' ? 'Paid' : 'Pending', 
                date: i.invoiceDate || i.date, 
                paymentDate: i.paymentDate 
            };
         }
      });
     return Object.values(groups);
  }, [invoices]);

  const purchasePaidTTC = purchaseGroups
    .filter(g => g.status === 'Paid' && g.paymentDate && (selectedYear === 'all' || parseYear(g.paymentDate) === selectedYear))
    .reduce((acc, g) => acc + g.totalTTC, 0);

  const purchasePendingTTC = purchaseGroups
    .filter(g => g.status !== 'Paid' && (selectedYear === 'all' || parseYear(g.date) === selectedYear))
    .reduce((acc, g) => acc + g.totalTTC, 0);

  const purchaseTotalTVA = purchaseGroups
    .filter(g => selectedYear === 'all' || parseYear(g.date) === selectedYear)
    .reduce((acc, g) => acc + g.totalTVA, 0);

  // 4. FRAIS GÉNÉRAUX TTC (Respecte selectedYear)
  const filteredExpenses = expenses.filter(e => isGlobal || parseYear(e.date) === selectedYear);
  const totalExpensesTTC = filteredExpenses.reduce((acc, e) => acc + e.amountTTC, 0);
  const totalExpensesTVA = filteredExpenses.reduce((acc, e) => acc + e.amountTVA, 0);
  
  // 5. BILAN TVA (Aligné strictement avec calculateVatReport : Ventes encaissées - Achats - Frais)
  const vatStats = useMemo(() => {
    if (isGlobal) {
        return availableYears.reduce((acc, yr) => {
          const report = calculateVatReport(invoices, expenses, yr);
          report.forEach((curr) => {
            acc.collected += curr.collected;
            acc.deductible += curr.deductiblePurchases + curr.deductibleExpenses;
            acc.balance += curr.balance;
          });
          return acc;
        }, { collected: 0, deductible: 0, balance: 0 });
    } else {
        const report = calculateVatReport(invoices, expenses, selectedYear as number);
        return report.reduce((acc, curr) => ({
            collected: acc.collected + curr.collected,
            deductible: acc.deductible + curr.deductiblePurchases + curr.deductibleExpenses,
            balance: acc.balance + curr.balance
        }), { collected: 0, deductible: 0, balance: 0 });
    }
  }, [invoices, expenses, selectedYear, isGlobal, availableYears]);

  // 6. TRÉSORERIE NETTE
  const tresorerieNette = (revenuePaidTTC + revenuePendingTTC) - (purchasePaidTTC + purchasePendingTTC) - totalExpensesTTC - vatStats.balance;

  const clickableCardProps = (targetView: string) =>
    onNavigate
      ? {
          onClick: () => onNavigate(targetView),
          role: 'button' as const,
          tabIndex: 0,
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigate(targetView);
            }
          },
        }
      : {};
  
  return (
    <div className="space-y-6">
      
      {/* HEADER AVEC TOGGLE GLOBAL */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <h3 className="font-serif text-lg font-bold text-slate-900">Pilotage Financier & Exploitation</h3>
          <div className="flex items-center gap-2 mt-1">
            <label htmlFor="dashboard-year-select" className="text-xs font-medium text-slate-500">Période :</label>
            <select 
              id="dashboard-year-select"
              className="text-sm font-semibold text-[#722f37] bg-[#f8f7f4] border border-slate-200 rounded-lg px-2.5 py-1 focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] outline-none"
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            >
              <option value="all">Vue globale (toute période)</option>
              {availableYears.map(year => (
                <option key={year} value={year}>Exercice {year}</option>
              ))}
            </select>
          </div>
        </div>
      </div>
      
      {/* LIGNE 1 : SYNTHÈSE TRÉSORERIE & RÉSULTAT */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-6">
        
        {/* BLOC 1 : CA TTC */}
        <div
          {...clickableCardProps('accounting')}
          className={`bg-white p-5 rounded-xl shadow-xs border border-emerald-200/70 relative overflow-hidden flex flex-col justify-between h-40 ${onNavigate ? 'cursor-pointer hover:shadow-md hover:border-emerald-300 transition-all' : ''}`}
        >
           <div className="absolute right-0 top-0 p-4 opacity-10">
              <TrendingUp size={60} className="text-emerald-600" />
           </div>
           <div>
              <p className="text-xs font-bold text-emerald-800 uppercase tracking-wider mb-2">Encaissements TTC</p>
              <div className="space-y-1">
                 <div className="flex justify-between items-end">
                    <span className="text-sm text-slate-500">En Caisse (Payé)</span>
                    <span className="text-xl font-bold text-emerald-600 tabular-nums">{formatCurrency(revenuePaidTTC)}</span>
                 </div>
                 <div className="flex justify-between items-end">
                    <span className="text-sm text-slate-500">À Encaisser</span>
                    <span className="text-base font-semibold text-amber-600 tabular-nums">{formatCurrency(revenuePendingTTC)}</span>
                 </div>
              </div>
           </div>
        </div>

        {/* BLOC 2 : ACHATS VINS TTC */}
        <div
          {...clickableCardProps('purchases')}
          className={`bg-white p-5 rounded-xl shadow-xs border border-blue-200/70 relative overflow-hidden flex flex-col justify-between h-40 ${onNavigate ? 'cursor-pointer hover:shadow-md hover:border-blue-300 transition-all' : ''}`}
        >
           <div className="absolute right-0 top-0 p-4 opacity-10">
              <Package size={60} className="text-blue-600" />
           </div>
           <div>
              <p className="text-xs font-bold text-blue-800 uppercase tracking-wider mb-2">Achats Vins TTC</p>
              <div className="space-y-1">
                 <div className="flex justify-between items-end">
                    <span className="text-sm text-slate-500">Payé</span>
                    <span className="text-xl font-bold text-blue-600 tabular-nums">{formatCurrency(purchasePaidTTC)}</span>
                 </div>
                 <div className="flex justify-between items-end">
                    <span className="text-sm text-slate-500">À Payer</span>
                    <span className="text-base font-semibold text-amber-600 tabular-nums">{formatCurrency(purchasePendingTTC)}</span>
                 </div>
              </div>
           </div>
           <div className="mt-2 pt-2 border-t border-blue-50 text-xs text-blue-700 flex justify-between">
              <span>Dont TVA :</span>
              <span className="font-bold tabular-nums">{formatCurrency(purchaseTotalTVA)}</span>
           </div>
        </div>

        {/* BLOC 3 : FRAIS GÉNÉRAUX */}
        <div
          {...clickableCardProps('bilan')}
          className={`bg-white p-5 rounded-xl shadow-xs border border-orange-200/70 relative overflow-hidden flex flex-col justify-between h-40 ${onNavigate ? 'cursor-pointer hover:shadow-md hover:border-orange-300 transition-all' : ''}`}
        >
           <div className="absolute right-0 top-0 p-4 opacity-10">
              <TrendingDown size={60} className="text-orange-600" />
           </div>
           <div>
              <p className="text-xs font-bold text-orange-800 uppercase tracking-wider mb-2">Frais Généraux {isGlobal ? '(Global)' : `(${selectedYear})`}</p>
              <div className="flex flex-col gap-1">
                  <span className="text-xl font-bold text-orange-600 tabular-nums">{formatCurrency(totalExpensesTTC)}</span>
                  <span className="text-xs text-slate-500">Total TTC {isGlobal ? 'Historique' : 'Annuel'}</span>
              </div>
           </div>
           <div className="mt-2 pt-2 border-t border-orange-50 text-xs text-orange-700 flex justify-between">
              <span>Dont TVA :</span>
              <span className="font-bold tabular-nums">{formatCurrency(totalExpensesTVA)}</span>
           </div>
        </div>

        {/* BLOC 4 : TVA BALANCE (ESTIMATION) */}
        <div
          {...clickableCardProps('vat_report')}
          className={`bg-white p-5 rounded-xl shadow-xs border border-indigo-200/70 relative overflow-hidden flex flex-col justify-between h-40 ${onNavigate ? 'cursor-pointer hover:shadow-md hover:border-indigo-300 transition-all' : ''}`}
        >
           <div className="absolute right-0 top-0 p-4 opacity-10">
              <Scale size={60} className="text-indigo-600" />
           </div>
           <div>
              <p className="text-xs font-bold text-indigo-800 uppercase tracking-wider mb-2">Bilan TVA {isGlobal ? '(Global)' : selectedYear}</p>
              <div className="flex flex-col gap-1">
                 <div className="flex justify-between text-xs">
                    <span className="text-emerald-700">+ Collectée</span>
                    <span className="font-medium tabular-nums">{formatCurrency(vatStats.collected)}</span>
                 </div>
                 <div className="flex justify-between text-xs">
                    <span className="text-red-600">- Déductible</span>
                    <span className="font-medium tabular-nums">{formatCurrency(vatStats.deductible)}</span>
                 </div>
              </div>
           </div>
           <div className="mt-2 pt-2 border-t border-indigo-50 flex justify-between items-center">
              <span className="text-xs font-bold text-indigo-900">Solde {isGlobal ? 'Total' : selectedYear} :</span>
              <span className={`text-lg font-bold tabular-nums ${vatStats.balance > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                 {formatCurrency(vatStats.balance)}
              </span>
           </div>
        </div>

        {/* BLOC 5 : TRÉSORERIE NETTE */}
        <div
          {...clickableCardProps('bilan')}
          className={`bg-white p-5 rounded-xl shadow-xs border border-teal-200/70 relative overflow-hidden flex flex-col justify-between h-40 ${onNavigate ? 'cursor-pointer hover:shadow-md hover:border-teal-300 transition-all' : ''}`}
        >
           <div className="absolute right-0 top-0 p-4 opacity-10">
              <Wallet size={60} className="text-teal-600" />
           </div>
           <div>
              <p className="text-xs font-bold text-teal-800 uppercase tracking-wider mb-2">Trésorerie Nette</p>
              <div className="flex flex-col gap-1">
                  <span className={`text-2xl font-bold tabular-nums ${tresorerieNette >= 0 ? 'text-teal-600' : 'text-red-600'}`}>
                     {formatCurrency(tresorerieNette)}
                  </span>
              </div>
           </div>
           <div className="mt-2 pt-2 border-t border-teal-50 text-[10px] text-slate-500 flex justify-between">
              <span>CA TTC - Frais TTC - Achats TTC - Solde TVA</span>
           </div>
        </div>
      </div>

      {/* LIGNE 2 : MARGE HT & STOCK */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
         
         {/* MARGE NETTE APPROXIMATIVE */}
         <div
           {...clickableCardProps('projection')}
           className={`bg-white p-6 rounded-xl shadow-xs border border-slate-200 ${onNavigate ? 'cursor-pointer hover:shadow-md transition-all' : ''}`}
         >
            <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2">
               <Euro size={20} className="text-[#722f37]" /> Marge Commerciale (HT)
            </h3>
            <div className="space-y-4">
               <div className="flex justify-between items-center p-3 bg-emerald-50 rounded-lg">
                  <span className="text-sm font-medium text-emerald-800">CA Facturé HT</span>
                  <span className="font-bold text-emerald-700 tabular-nums">{formatCurrency(revenueFactureHT)}</span>
               </div>
               <div className="flex justify-between items-center px-3 text-sm text-slate-500">
                  <span>- Coût d'Achat (Total HT)</span>
                   <span className="text-red-500 tabular-nums">- {formatCurrency(revenueFactureHT - commercialMarginHT)}</span>
               </div>
               <div className="border-t border-slate-200 my-2"></div>
               <div className="flex justify-between items-center">
                  <div>
                    <span className="font-bold text-slate-900 block">Marge Commerciale</span>
                    <span className="text-xs text-slate-500">Soit {marginPercentage.toFixed(1)}% du CA</span>
                  </div>
                  <span className={`text-xl font-bold tabular-nums ${commercialMarginHT >= 0 ? 'text-[#722f37]' : 'text-red-600'}`}>
                     {formatCurrency(commercialMarginHT)}
                  </span>
               </div>
               <p className="text-xs text-slate-400 italic">Basé sur le CA facturé et les coûts d'achat historiques.</p>
            </div>
         </div>

         {/* VALORISATION STOCK */}
         <div
           {...clickableCardProps('inventory')}
           className={`bg-white p-6 rounded-xl shadow-xs border border-slate-200 relative overflow-hidden flex flex-col justify-between ${onNavigate ? 'cursor-pointer hover:shadow-md transition-all' : ''}`}
         >
           <div className="flex justify-between items-start">
              <div>
                 <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Valeur Stock Actif (HT)</p>
                 <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">{formatCurrency(totalStockValue)}</p>
              </div>
              <div className="p-2 bg-[#f8f7f4] rounded-lg text-[#722f37]"><Package size={24} /></div>
           </div>
           
           <div className="mt-4 flex gap-4 text-sm border-b border-slate-100 pb-4 mb-4">
              <div className="flex-1 bg-[#f8f7f4] p-2.5 rounded-lg">
                 <div className="text-slate-500 text-xs">Cave Principale</div>
                 <div className="font-bold text-slate-800 tabular-nums">{formatCurrency(mainStockValue)}</div>
              </div>
              <div className="flex-1 bg-orange-50 p-2.5 rounded-lg">
                 <div className="text-orange-700 text-xs">Stock Déporté</div>
                 <div className="font-bold text-orange-900 tabular-nums">{formatCurrency(externalStockValue)}</div>
              </div>
           </div>

           <div>
              <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Potentiel Vente (Est.)</p>
              <div className="flex justify-between items-end mt-1">
                 <p className="text-xl font-bold text-emerald-600 tabular-nums">{formatCurrency(totalPotentialRevenue)}</p>
                 <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-2 py-1 rounded tabular-nums">
                    Marge latente: +{formatCurrency(potentialMargin)}
                 </span>
              </div>
           </div>
         </div>
       </div>

       {/* RECENT MOVEMENTS */}
      <div className="bg-white rounded-xl shadow-xs border border-slate-200 overflow-hidden">
         <div className="p-4 border-b border-slate-200 bg-[#f8f7f4] flex justify-between items-center">
            <h3 className="font-bold text-slate-800 flex items-center gap-2">
               <History size={18} className="text-slate-500" /> Activité Récente (Stock)
            </h3>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-400">Derniers 10 mouvements</span>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('stock_log')}
                  className="text-xs font-semibold text-[#722f37] hover:underline"
                >
                  Voir tout →
                </button>
              )}
            </div>
         </div>
         <div className="max-h-[300px] overflow-auto">
            <table className="w-full text-left text-sm min-w-[600px]">
               <thead className="bg-slate-50 sticky top-0 z-10 border-b border-slate-100">
                  <tr>
                     <th className="px-6 py-3 font-semibold text-slate-500 text-xs uppercase">Date</th>
                     <th className="px-6 py-3 font-semibold text-slate-500 text-xs uppercase">Vin</th>
                     <th className="px-6 py-3 font-semibold text-slate-500 text-xs uppercase text-center">Type</th>
                     <th className="px-6 py-3 font-semibold text-slate-500 text-xs uppercase text-right">Quantité</th>
                     <th className="px-6 py-3 font-semibold text-slate-500 text-xs uppercase">Raison</th>
                  </tr>
               </thead>
               <tbody className="divide-y divide-slate-100">
                  {movements.slice(0, 10).map(move => {
                     const d = parseSmartDate(move.date);
                     return (
                       <tr key={move.id} className="hover:bg-slate-50/80">
                          <td className="px-6 py-3 text-slate-600 whitespace-nowrap">
                             {d.toLocaleDateString('fr-FR')} <span className="text-[10px] text-slate-400 ml-1">{d.toLocaleTimeString('fr-FR', {hour: '2-digit', minute:'2-digit'})}</span>
                          </td>
                          <td className="px-6 py-3 font-medium text-slate-900">{move.wineName}</td>
                          <td className="px-6 py-3 text-center">
                             <span className={`px-2 py-1 rounded text-[10px] font-bold uppercase ${
                                move.type === 'IN' ? 'bg-green-100 text-green-700' :
                                move.type === 'OUT' ? 'bg-red-100 text-red-700' :
                                move.type === 'ADJUST' ? 'bg-blue-100 text-blue-700' :
                                'bg-slate-100 text-slate-700'
                             }`}>
                                {move.type === 'IN' ? 'Entrée' : move.type === 'OUT' ? 'Sortie' : move.type === 'ADJUST' ? 'Ajust.' : 'Transfert'}
                             </span>
                          </td>
                          <td className={`px-6 py-3 text-right font-bold tabular-nums ${
                             move.type === 'IN' || (move.type === 'ADJUST' && move.quantity > 0) ? 'text-green-600' : 'text-red-600'
                          }`}>
                             {move.type === 'IN' || (move.type === 'ADJUST' && move.quantity > 0) ? '+' : '-'}{Math.abs(move.quantity)}
                          </td>
                          <td className="px-6 py-3 text-slate-500 text-xs truncate max-w-xs" title={move.reason}>
                             {move.reason || '-'}
                          </td>
                       </tr>
                     );
                  })}
                  {movements.length === 0 && (
                     <tr><td colSpan={5} className="p-6 text-center text-slate-400 italic">Aucune activité récente.</td></tr>
                  )}
               </tbody>
            </table>
         </div>
      </div>
    </div>
  );
};

export default Dashboard;
