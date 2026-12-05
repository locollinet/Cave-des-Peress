import React, { useMemo, useState } from 'react';
import { Wine, Invoice, StockMovement, Client, Expense, Domain, WineColor } from '../types';
import { formatCurrency, getAvailableYears, isPurchaseInvoice, parseSmartDate } from '../utils';
import DormantStock from './DormantStock';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line } from 'recharts';
import { Percent, ShoppingBag, Calendar } from 'lucide-react';

const COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042', '#8884d8', '#82ca9d'];
const PIE_COLORS: Record<string, string> = {
  [WineColor.Red]: '#722f37', 
  [WineColor.White]: '#fbbf24', 
  [WineColor.Rose]: '#f472b6', 
  [WineColor.Sparkling]: '#94a3b8', 
  [WineColor.Liquor]: '#7c3aed', 
};

interface StrategicAnalysisProps {
  invoices: Invoice[];
  wines: Wine[];
  domains: Domain[];
  movements: StockMovement[];
  clients: Client[];
  expenses: Expense[];
  selectedYear: number | 'all';
}

const StrategicAnalysis = ({ invoices, wines, domains, movements, clients, expenses, selectedYear }: StrategicAnalysisProps) => {
  const [localYear, setLocalYear] = useState<number | 'all'>(selectedYear);

  const wineMap = useMemo(() => new Map<string, Wine>(wines.map(w => [w.id, w])), [wines]);
  const domainMap = useMemo(() => new Map<string, Domain>(domains.map(d => [d.id, d])), [domains]);

  const availableYears = useMemo(() => {
    const dates = [
      ...invoices.flatMap(i => [i.invoiceDate, i.date, i.paymentDate]),
      ...expenses.map(e => e.date),
      ...movements.map(m => m.date)
    ];
    return getAvailableYears(dates, 2023).sort((a, b) => b - a);
  }, [invoices, expenses, movements]);

  // --- SALES ANALYSIS LOGIC ---
  const salesData = useMemo(() => {
    const filteredInvoices = invoices.filter(i => 
        i.type === 'Sale' && 
        (i.status === 'Paid' || i.status === 'Validated') &&
        (localYear === 'all' || parseSmartDate(i.invoiceDate || i.date).getFullYear() === localYear)
    );

    let totalRevenue = 0;
    let totalMargin = 0;
    let totalItemsCount = 0;
    const clientSales: Record<string, { name: string, total: number }> = {};
    const wineSales: Record<string, { name: string, quantity: number }> = {};
    const regionSales: Record<string, number> = {};
    const marginByRegion: Record<string, { revenue: number, margin: number }> = {};
    const salesByColor: Record<string, number> = {};

    filteredInvoices.forEach(inv => {
        let invHTForMetrics = 0;
        
        inv.items.forEach(item => {
            const isOil = item.name.toLowerCase().includes('huile');
            if (isOil) return;

            const unitPrice = item.isGift ? 0 : item.sellingPriceHT;

            if (!item.isService) {
                invHTForMetrics += unitPrice * item.quantity;
            }
            
            if (!item.isService && !isOil) {
                if (!wineSales[item.id]) wineSales[item.id] = { name: item.name, quantity: 0 };
                wineSales[item.id].quantity += item.quantity;

                const wine = wineMap.get(item.id);
                const domain = wine ? domainMap.get(wine.domainId) : undefined;
                const region = wine?.region || domain?.region || 'Inconnue';
                regionSales[region] = (regionSales[region] || 0) + item.quantity;

                // Marges et Couleurs
                const color = wine?.color || 'Autre';
                salesByColor[color] = (salesByColor[color] || 0) + (item.quantity * unitPrice);

                if (!marginByRegion[region]) marginByRegion[region] = { revenue: 0, margin: 0 };
                const lineRevenue = unitPrice * item.quantity;
                const lineCost = (wine?.buyingPriceHT || 0) * item.quantity;
                marginByRegion[region].revenue += lineRevenue;
                marginByRegion[region].margin += (lineRevenue - lineCost);
                
                totalMargin += (lineRevenue - lineCost);
            }
        });

        totalRevenue += invHTForMetrics;
        if (invHTForMetrics > 0) totalItemsCount++;

        const clientId = inv.clientId;
        let client = clientId ? clients.find(c => c.id === clientId) : undefined;
        const normalizedInvoiceName = inv.clientName.toLowerCase().trim();
        
        if (!client) {
            client = clients.find(c => c.name.toLowerCase().trim() === normalizedInvoiceName);
        }
        
        const key = client ? client.name.toLowerCase().trim() : normalizedInvoiceName;
        const displayName = client ? client.name : inv.clientName;
        
        if (!clientSales[key]) {
            clientSales[key] = { name: displayName, total: 0 };
        }
        clientSales[key].total += inv.totalTTC;
    });

    const averageOrderValue = totalItemsCount > 0 ? totalRevenue / totalItemsCount : 0;
    const overallMarginRate = totalRevenue > 0 ? (totalMargin / totalRevenue) * 100 : 0;
    const topClients = Object.values(clientSales).sort((a,b) => b.total - a.total).slice(0, 10);
    const topWines = Object.values(wineSales).sort((a,b) => b.quantity - a.quantity).slice(0, 10);
    const topRegions = Object.entries(regionSales).sort((a,b) => b[1] - a[1]).slice(0, 5);
    
    const marginChartData = Object.entries(marginByRegion).map(([name, stats]) => ({
        name,
        marge: Math.round(stats.margin),
        percent: stats.revenue > 0 ? Math.round((stats.margin / stats.revenue) * 100) : 0
    })).sort((a, b) => b.marge - a.marge).slice(0, 7);

    const colorData = Object.entries(salesByColor).map(([name, value]) => ({ name, value }));
    
    return { averageOrderValue, topClients, topWines, topRegions, marginChartData, colorData, overallMarginRate };
  }, [invoices, wineMap, domainMap, localYear, clients]);

  const cashflowYear = localYear === 'all' ? new Date().getFullYear() : localYear;

  const cashflowData = useMemo(() => {
    const months = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
    let cumulatedSales = 0;
    let cumulatedExpenses = 0;

    return months.map((month, index) => {
      const monthSales = invoices.filter(i => {
            if (i.type !== 'Sale' || i.status !== 'Paid') return false;
            const d = parseSmartDate(i.paymentDate || i.invoiceDate || i.date);
            return d.getMonth() === index && d.getFullYear() === cashflowYear;
        }).reduce((acc, i) => acc + i.totalHT, 0);
      
      const monthOverhead = expenses.filter(e => {
            const d = parseSmartDate(e.date);
            return d.getMonth() === index && d.getFullYear() === cashflowYear;
        }).reduce((acc, e) => acc + e.amountHT, 0);

      const monthStockPurchase = movements.filter(m => {
            if (m.type !== 'IN') return false;
            const d = parseSmartDate(m.date);
            return d.getMonth() === index && d.getFullYear() === cashflowYear;
        }).reduce((acc, m) => acc + (m.quantity * (m.price || 0)), 0);

      cumulatedSales += monthSales;
      cumulatedExpenses += (monthOverhead + monthStockPurchase);

      return { name: month, Ventes: cumulatedSales, Depenses: cumulatedExpenses, Benefice: cumulatedSales - cumulatedExpenses };
    });
  }, [invoices, expenses, movements, cashflowYear]);

  const [selectedTopList, setSelectedTopList] = useState<'clients' | 'wines' | 'regions'>('clients');

  // --- DORMANT STOCK LOGIC ---
  const dormantData = useMemo(() => {
    const today = new Date();
    const movementsIN = movements.filter(m => m.type === 'IN');
    const activeWines = wines.filter(w => !w.isArchived);
    
    const winesWithFirstPurchase = activeWines.filter(w => w.stock > 0).map(w => {
        const firstMove = movementsIN
          .filter(m => m.wineId === w.id)
          .sort((a, b) => parseSmartDate(a.date).getTime() - parseSmartDate(b.date).getTime())[0];
        const purchaseDateFromInvoices = invoices
          .filter(i => isPurchaseInvoice(i) && i.items.some(item => item.id === w.id))
          .map(i => parseSmartDate(i.invoiceDate || i.date))
          .sort((a, b) => b.getTime() - a.getTime());
        const lastInvoicePurchaseDate = purchaseDateFromInvoices.length > 0 ? purchaseDateFromInvoices[0] : null;
        const bestDate: Date = lastInvoicePurchaseDate || (firstMove ? parseSmartDate(firstMove.date) : new Date(today.getFullYear(), 0, 1));
        const domain = domainMap.get(w.domainId);
        return { ...w, firstPurchaseDate: bestDate, domainName: domain?.name || 'Inconnu' };
    });
      
    const topDormantByDuration = [...winesWithFirstPurchase].sort((a, b) => {
        const diffA = today.getTime() - a.firstPurchaseDate.getTime();
        const diffB = today.getTime() - b.firstPurchaseDate.getTime();
        if (diffB !== diffA) return diffB - diffA; 
        return (b.stock * b.buyingPriceHT) - (a.stock * a.buyingPriceHT);
    }).slice(0, 10);
      
    const topDormantByValue = [...winesWithFirstPurchase].sort((a, b) => (b.stock * b.buyingPriceHT) - (a.stock * a.buyingPriceHT)).slice(0, 10);
      
    return { topDormantByDuration, topDormantByValue, allWinesWithPurchaseDate: winesWithFirstPurchase };
  }, [wines, movements, invoices, domainMap]);

  return (
    <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-sm text-slate-600">
            Indicateurs commerciaux {localYear === 'all' ? '(cumul historique)' : `(exercice ${localYear})`}
          </div>
          <div className="flex items-center gap-2 bg-[#f8f7f4] px-3 py-1.5 rounded-lg border border-slate-200">
            <Calendar size={16} className="text-[#722f37]" />
            <select
              className="bg-transparent text-sm font-semibold text-slate-800 outline-none"
              value={localYear}
              onChange={(e) => setLocalYear(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            >
              <option value="all">Toute période</option>
              {availableYears.map(y => (
                <option key={y} value={y}>Exercice {y}</option>
              ))}
            </select>
          </div>
        </div>
        
        {/* KPI Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
           <div className="bg-white p-5 rounded-xl shadow-xs border border-slate-200 flex items-center justify-between">
              <div>
                 <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Panier Moyen (HT)</p>
                 <p className="text-2xl font-bold text-teal-600 mt-1 tabular-nums">{formatCurrency(salesData.averageOrderValue)}</p>
              </div>
              <div className="p-3 bg-teal-50 rounded-full text-teal-600"><ShoppingBag size={24} /></div>
           </div>
  
           <div className="bg-white p-5 rounded-xl shadow-xs border border-slate-200 flex items-center justify-between">
              <div>
                 <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Taux de Marge Global</p>
                 <p className="text-xl font-bold text-[#722f37] mt-1 tabular-nums">
                    {salesData.overallMarginRate.toFixed(1)}%
                 </p>
                 <p className="text-[10px] text-slate-500 mt-1 italic">Marge (CA - Coût d'achat) / CA</p>
              </div>
              <div className="p-3 bg-[#722f37]/10 rounded-full text-[#722f37]"><Percent size={24} /></div>
           </div>
        </div>

        {/* Analytics Row */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white p-6 rounded-xl shadow-xs border border-slate-200">
              <h3 className="text-lg font-bold text-slate-800 mb-2">Rentabilité par Région</h3>
              <p className="text-xs text-slate-500 mb-6 italic">CA facturé de la période et coût d'achat historique</p>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={salesData.marginChartData} layout="vertical" margin={{ left: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} />
                    <XAxis type="number" hide />
                    <YAxis dataKey="name" type="category" width={110} tick={{fontSize: 12}} />
                    <Tooltip formatter={(val: any) => formatCurrency(Number(val) || 0)} />
                    <Bar dataKey="marge" fill="#059669" radius={[0, 4, 4, 0]} barSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            
            <div className="bg-white p-6 rounded-xl shadow-xs border border-slate-200">
               <h3 className="text-lg font-bold text-slate-800 mb-6">Répartition Ventes</h3>
               <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={salesData.colorData} innerRadius={60} outerRadius={80} paddingAngle={5} dataKey="value">
                        {salesData.colorData.map((entry, index) => <Cell key={index} fill={PIE_COLORS[entry.name] || COLORS[index % COLORS.length]} />)}
                      </Pie>
                      <Tooltip formatter={(val: any) => formatCurrency(Number(val) || 0)} />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
               </div>
            </div>
        </div>

        {/* Lists */}
        <div className="bg-white p-5 rounded-xl shadow-xs border border-slate-200">
            <div className="flex justify-between items-center mb-4">
               <h3 className="font-bold text-slate-800">Top Analyse</h3>
               <select 
                 className="text-sm bg-[#f8f7f4] border border-slate-300 rounded-lg px-3 py-1.5 outline-none focus:border-[#722f37]"
                 value={selectedTopList}
                 onChange={(e) => setSelectedTopList(e.target.value as any)}
                >
                  <option value="clients">Top 10 Clients</option>
                  <option value="wines">Top Ventes (Réfs)</option>
                  <option value="regions">Top Régions</option>
               </select>
            </div>
            <ul className="text-sm space-y-2 divide-y divide-slate-100">
                {selectedTopList === 'clients' && salesData.topClients.map((c, i) => (
                    <li key={i} className="flex justify-between pt-2 first:pt-0"><span className="text-slate-700">{c.name}</span><span className="font-bold text-slate-900 tabular-nums">{formatCurrency(c.total)}</span></li>
                ))}
                {selectedTopList === 'wines' && salesData.topWines.map((w, i) => (
                    <li key={i} className="flex justify-between pt-2 first:pt-0"><span className="text-slate-700">{w.name}</span><span className="font-bold text-slate-900 tabular-nums">{w.quantity} btl</span></li>
                ))}
                {selectedTopList === 'regions' && salesData.topRegions.map((r, i) => (
                    <li key={i} className="flex justify-between pt-2 first:pt-0"><span className="text-slate-700">{r[0]}</span><span className="font-bold text-slate-900 tabular-nums">{r[1]} btl</span></li>
                ))}
            </ul>
        </div>
        
        {/* Cashflow Row */}
        <div className="grid grid-cols-1 gap-6">
           <div className="bg-white p-6 rounded-xl shadow-xs border border-slate-200">
              <h3 className="text-lg font-bold text-slate-800 mb-1">Atterrissage Financier ({cashflowYear})</h3>
              <p className="text-xs text-slate-500 mb-6">Cumul mensuel ventes encaissées HT vs achats & frais HT</p>
              <div className="h-72">
                 <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={cashflowData} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
                       <CartesianGrid stroke="#f1f5f9" />
                       <XAxis dataKey="name" tick={{fontSize: 11}} />
                       <YAxis tickFormatter={(val) => `${Math.round(val / 1000)}k`} tick={{fontSize: 11}} />
                       <Tooltip formatter={(val: any) => formatCurrency(Number(val) || 0)} />
                       <Legend />
                       <Line type="monotone" dataKey="Ventes" stroke="#059669" strokeWidth={2} dot={false} name="Ventes (Enc.)" />
                       <Line type="monotone" dataKey="Depenses" stroke="#dc2626" strokeWidth={2} dot={false} name="Dépenses (Total)" />
                       <Line type="monotone" dataKey="Benefice" stroke="#722f37" strokeWidth={2} strokeDasharray="5 5" dot={false} name="Résultat Net" />
                    </LineChart>
                 </ResponsiveContainer>
              </div>
           </div>
        </div>

        <DormantStock {...dormantData} />
    </div>
  );
};
export default StrategicAnalysis;
