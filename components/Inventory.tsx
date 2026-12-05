import React, { useState, useMemo } from 'react';
import { Search, Plus, Eye, EyeOff, ChevronRight, ChevronDown, Pencil, Trash2, Copy, Package, History, ShoppingCart, CheckSquare } from 'lucide-react';
import { Wine, Domain, Invoice, StockMovement, Client, PurchaseItem } from '../types';
import { formatCurrency, getColorBadgeClass, getSellingPrice, getSmartCoefficient, parseSmartDate } from '../utils';

const Inventory = ({ 
  wines, 
  domains,
  clients,
  stockMovements,
  onStockUpdate,
  onToggleArchive,
  onEditDomain,
  onEditWine,
  onOpenAdjustmentModal,
  onTransferTo,
}: { 
  wines: Wine[], 
  domains: Domain[],
  clients: Client[],
  invoices: Invoice[],
  stockMovements: StockMovement[],
  facCount: number,
  proCount: number,
  onStockUpdate: (id: string, newStock: number, reason: string) => void,
  onAddProduct: (wine: Wine, domainName?: string, domainCoef?: number, domainRegion?: string) => void,
  onUpdateProduct: (wine: Wine, domainName?: string, domainCoef?: number, domainRegion?: string) => void,
  onDeleteProduct: (id: string) => void,
  onUpdateDomain: (id: string, updates: Partial<Domain>) => void,
  onToggleArchive: (id: string) => void,
  onRestoreBackup: (data: any) => void,
  onResetData: () => void,
  onEditDomain: (domainId: string) => void,
  onEditWine: (wineId: string | null, initialData?: Partial<Wine>) => void,
  onOpenAdjustmentModal?: (wine: Wine) => void,
  onTransferTo: (wineIds: string[], destination: 'sales' | 'purchases') => void,
  onConfirmPurchase: (provider: string, reference: string, items: PurchaseItem[], date?: string, shippingCostHT?: number, impactStock?: boolean) => Promise<boolean>
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [domainFilter, setDomainFilter] = useState('all');
  const [regionFilter, setRegionFilter] = useState('all');
  const [subRegionFilter, setSubRegionFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState('all'); 
  const [showArchived, setShowArchived] = useState(false);
  const [collapsedRegions, setCollapsedRegions] = useState<string[]>([]);
  
  // Selection State
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const domainMap = useMemo(() => new Map<string, Domain>(domains.map(d => [d.id, d])), [domains]);
  const sortedDomains = useMemo(() => [...domains].sort((a, b) => a.name.localeCompare(b.name)), [domains]);

  const toggleRegion = (region: string) => {
    setCollapsedRegions(prev => 
      prev.includes(region) ? prev.filter(r => r !== region) : [...prev, region]
    );
  };

  const handleDuplicateClick = (wine: Wine) => {
    const copyData: Partial<Wine> = {
       ...wine,
       id: undefined, 
       stock: 0, 
    };
    onEditWine(null, copyData);
  };

  // Selection handlers
  const toggleSelection = (id: string) => {
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) {
        newSet.delete(id);
    } else {
        newSet.add(id);
    }
    setSelectedIds(newSet);
  };

  const selectRegion = (winesInRegion: Wine[]) => {
    const newSet = new Set(selectedIds);
    const allSelected = winesInRegion.every(w => newSet.has(w.id));
    
    if (allSelected) {
        winesInRegion.forEach(w => newSet.delete(w.id));
    } else {
        winesInRegion.forEach(w => newSet.add(w.id));
    }
    setSelectedIds(newSet);
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  // Calcul du stock déporté total par vin
  const externalStockDetails = useMemo(() => {
    const map: Record<string, { total: number, details: string[] }> = {};
    clients.forEach(c => {
      c.externalStock.forEach(item => {
        if (!map[item.wineId]) map[item.wineId] = { total: 0, details: [] };
        map[item.wineId].total += item.quantity;
        map[item.wineId].details.push(`${c.name} (${item.quantity})`);
      });
    });
    return map;
  }, [clients]);

  const filteredWines = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return wines.filter(wine => {
      if (wine.isArchived && !showArchived) return false;

      const domain = domainMap.get(wine.domainId);
      if (!domain) return false;
      
      const effectiveRegion = wine.region || domain.region;
      const effectiveSubRegion = wine.subRegion;

      const matchesSearch = !q ||
                            wine.name.toLowerCase().includes(q) || 
                            domain.name.toLowerCase().includes(q) ||
                            (wine.vintage || '').toLowerCase().includes(q);
      const matchesDomain = domainFilter === 'all' || wine.domainId === domainFilter;
      const matchesRegion = regionFilter === 'all' || effectiveRegion === regionFilter;
      const matchesSubRegion = subRegionFilter === 'all' || effectiveSubRegion === subRegionFilter;
      const matchesStock =
        stockFilter === 'all'
          ? true
          : stockFilter === 'in_stock'
            ? wine.stock > 0
            : stockFilter === 'low_stock'
              ? wine.stock > 0 && wine.stock <= 6
              : wine.stock <= 0;
      
      return matchesSearch && matchesDomain && matchesRegion && matchesSubRegion && matchesStock;
    });
  }, [wines, domainMap, searchTerm, domainFilter, regionFilter, subRegionFilter, stockFilter, showArchived]);

  const winesByRegion = useMemo<Record<string, Wine[]>>(() => {
    const grouped: Record<string, Wine[]> = {};
    
    filteredWines.forEach(wine => {
        const domain = domainMap.get(wine.domainId);
        const region = wine.region || domain?.region || 'Autre';
        
        if (!grouped[region]) grouped[region] = [];
        grouped[region].push(wine);
    });

    Object.keys(grouped).forEach(region => {
       grouped[region].sort((a, b) => {
          const domA = domainMap.get(a.domainId)?.name || '';
          const domB = domainMap.get(b.domainId)?.name || '';
          
          const domainCompare = domA.localeCompare(domB);
          if (domainCompare !== 0) return domainCompare;
          
          return a.name.localeCompare(b.name);
       });
    });

    return grouped;
  }, [filteredWines, domainMap]);

  const allRegions = useMemo(() => {
    const s = new Set<string>();
    wines.forEach(w => {
       if(w.region) s.add(w.region);
       else {
         const d = domainMap.get(w.domainId);
         if(d) s.add(d.region);
       }
    });
    return [...s].filter(Boolean).sort();
  }, [wines, domainMap]);

  const availableSubRegions = useMemo<string[]>(() => {
    const s = new Set<string>();
    filteredWines.forEach(w => {
        const d = domainMap.get(w.domainId);
        const r = w.region || d?.region;
        const sr = w.subRegion; 
        if (regionFilter === 'all' || r === regionFilter) {
            if (sr) s.add(sr);
        }
    });
    return [...s].sort();
  }, [filteredWines, domainMap, regionFilter]);

  const sortedRegionKeys = Object.keys(winesByRegion).sort();

  const openAdjust = (wine: Wine) => {
    if (onOpenAdjustmentModal) {
      onOpenAdjustmentModal(wine);
    } else {
      onStockUpdate(wine.id, wine.stock, 'Ajustement');
    }
  };

  return (
    <div className="space-y-4 pb-20 relative h-full flex flex-col">
      
      {/* BARRE D'ACTION FLOTTANTE (MULTI-SELECTION) */}
      {selectedIds.size > 0 && (
          <div className="fixed bottom-6 left-1/2 transform -translate-x-1/2 bg-slate-900 text-white px-6 py-3 rounded-2xl shadow-2xl z-[100] flex items-center gap-6 border border-slate-700">
             <div className="flex items-center gap-3 border-r border-slate-700 pr-6">
                 <span className="bg-white text-slate-900 font-bold w-6 h-6 rounded-full flex items-center justify-center text-xs">
                     {selectedIds.size}
                 </span>
                 <span className="font-medium text-sm">Sélectionnés</span>
             </div>
             
             <div className="flex items-center gap-3">
                 <button 
                    onClick={() => onTransferTo(Array.from(selectedIds), 'sales')}
                    className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg font-bold text-sm transition-colors"
                 >
                     <ShoppingCart size={18} /> Vendre
                 </button>
             </div>

             <button 
                onClick={clearSelection}
                className="ml-2 text-slate-400 hover:text-white"
                aria-label="Effacer la sélection"
             >
                 <Trash2 size={18} />
             </button>
          </div>
      )}

      {/* SEARCH & FILTER BAR */}
      <div className="bg-white p-4 rounded-xl shadow-xs border border-slate-200 shrink-0 space-y-3">
        <div className="flex flex-col lg:flex-row justify-between gap-3">
          <div className="flex flex-1 gap-3">
            <div className="relative flex-1">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Search className="h-5 w-5 text-slate-400" />
              </div>
              <input
                type="text"
                placeholder="Rechercher (vin, domaine, millésime)..."
                className="block w-full pl-10 pr-3 py-2 border border-slate-300 rounded-lg leading-5 bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] sm:text-sm transition"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            
            <button 
               onClick={() => setShowArchived(!showArchived)}
               className={`px-3.5 py-2 border rounded-lg flex items-center gap-2 text-sm font-medium transition-colors shrink-0 ${showArchived ? 'bg-orange-50 border-orange-200 text-orange-700' : 'bg-[#f8f7f4] border-slate-300 text-slate-600 hover:bg-slate-100'}`}
             >
               {showArchived ? <Eye size={16} /> : <EyeOff size={16} />}
               <span className="hidden md:inline">{showArchived ? "Masquer Archives" : "Voir Archives"}</span>
             </button>
          </div>

          <div className="flex gap-2">
             <button onClick={() => onEditWine(null)} className="px-4 py-2 bg-[#722f37] text-white rounded-lg hover:bg-[#5b252c] transition-colors flex items-center justify-center gap-2 text-sm font-semibold shadow-sm flex-1 lg:flex-none">
               <Plus size={18} /> <span>Nouveau Vin</span>
             </button>
          </div>
        </div>

        {/* Filter Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
          <select
            className="w-full px-3 py-2 text-sm border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] rounded-lg bg-[#f8f7f4] text-slate-700"
            value={regionFilter}
            onChange={(e) => {
              setRegionFilter(e.target.value);
              setSubRegionFilter('all');
            }}
          >
            <option value="all">Toutes régions</option>
            {allRegions.map(r => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>

          <select
            className="w-full px-3 py-2 text-sm border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] rounded-lg bg-[#f8f7f4] text-slate-700"
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value)}
          >
            <option value="all">Tous domaines</option>
            {sortedDomains.map(d => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>

          <select
            className="w-full px-3 py-2 text-sm border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] rounded-lg bg-[#f8f7f4] text-slate-700"
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value)}
          >
            <option value="all">Tous niveaux de stock</option>
            <option value="in_stock">En stock (&gt; 0)</option>
            <option value="low_stock">Stock faible (1 à 6)</option>
            <option value="out_of_stock">Rupture (0)</option>
          </select>

          {availableSubRegions.length > 0 && (
            <select
              className="w-full px-3 py-2 text-sm border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] rounded-lg bg-[#f8f7f4] text-slate-700"
              value={subRegionFilter}
              onChange={(e) => setSubRegionFilter(e.target.value)}
            >
              <option value="all">Toutes sous-régions</option>
              {availableSubRegions.map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div className="flex gap-6 flex-1 min-h-0 flex-col md:flex-row">
        {/* MAIN INVENTORY TABLE */}
        <div className="bg-white rounded-xl shadow-xs border border-slate-200 overflow-hidden flex flex-col transition-all duration-300 w-full">
          
          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto flex-1">
            <table className="w-full text-left relative">
              <thead className="bg-[#f8f7f4] border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th className="w-12 px-4 py-3 bg-[#f8f7f4] text-center"></th>
                  <th className="px-6 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Domaine / Vin</th>
                  <th className="px-6 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Millésime</th>
                  <th className="px-6 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Prix Achat HT</th>
                  <th className="px-6 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Prix Vente HT</th>
                  <th className="px-6 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider text-center">Stocks</th>
                  <th className="px-6 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 overflow-y-auto">
                {sortedRegionKeys.map(region => {
                  const regionWines = winesByRegion[region];
                  const isCollapsed = collapsedRegions.includes(region);
                  const isRegionAllSelected = regionWines.length > 0 && regionWines.every(w => selectedIds.has(w.id));

                  return (
                    <React.Fragment key={region}>
                      <tr className="bg-slate-100 hover:bg-slate-200 cursor-pointer">
                        <td className="w-12 px-4 py-2 text-center" onClick={(e) => { e.stopPropagation(); selectRegion(regionWines); }}>
                            <div className={`w-5 h-5 border-2 rounded flex items-center justify-center transition-colors ${isRegionAllSelected ? 'bg-[#722f37] border-[#722f37]' : 'border-slate-300 hover:border-slate-400 bg-white'}`}>
                                {isRegionAllSelected && <CheckSquare size={14} className="text-white" />}
                            </div>
                        </td>
                        <td colSpan={6} className="px-6 py-2 font-bold text-slate-700 uppercase tracking-wide text-xs" onClick={() => toggleRegion(region)}>
                          <div className="flex items-center gap-2">
                            {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                            {region} <span className="text-slate-400 font-normal ml-1">({regionWines?.length || 0} références)</span>
                          </div>
                        </td>
                      </tr>
                      {!isCollapsed && regionWines?.map(wine => {
                        const domain = domainMap.get(wine.domainId);
                        const sellingPrice = getSellingPrice(wine, domain);
                        const effectiveSubRegion = wine.subRegion;
                        const extStock = externalStockDetails[wine.id];
                        const externalStock = extStock?.total || 0;
                        const externalStockTooltip = extStock ? `Stock en dépôt :\n${extStock.details.join('\n')}` : "Stock en dépôt chez les clients";
                        const isSelected = selectedIds.has(wine.id);
                        
                        return (
                          <tr 
                              key={wine.id} 
                              className={`transition-colors border-l-4 
                                  ${isSelected ? 'bg-blue-50/80 border-transparent' : 'hover:bg-slate-50/70 border-transparent'} 
                                  ${wine.stock === 0 && !wine.isArchived ? 'opacity-65' : ''} 
                                  ${wine.isArchived ? 'bg-orange-50/70 opacity-80' : ''}`
                              }
                              onClick={() => {
                                 toggleSelection(wine.id);
                              }}
                          >
                            <td className="w-12 px-4 py-4 text-center cursor-pointer">
                                <div className={`w-5 h-5 border-2 rounded mx-auto flex items-center justify-center transition-colors ${isSelected ? 'bg-[#722f37] border-[#722f37]' : 'border-slate-300 bg-white'}`}>
                                    {isSelected && <CheckSquare size={14} className="text-white" />}
                                </div>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex items-center">
                                <div className="ml-0">
                                  <div className="text-sm font-medium text-slate-900 flex items-center gap-2 group">
                                    <span 
                                      onClick={(e) => { e.stopPropagation(); onEditDomain(wine.domainId); }}
                                      className="cursor-pointer hover:text-[#722f37] hover:underline font-semibold"
                                    >
                                      {domain?.name}
                                    </span>
                                    {effectiveSubRegion && <span className="ml-1 text-xs text-slate-500 font-normal bg-slate-100 px-1.5 py-0.5 rounded-full">{effectiveSubRegion}</span>}
                                    {wine.isArchived && <span className="ml-1 text-xs bg-orange-200 text-orange-800 px-1 rounded border border-orange-300">Archivé</span>}
                                  </div>
                                  <div 
                                    className="text-sm text-slate-600 cursor-pointer hover:text-[#722f37] hover:underline mb-1"
                                    onClick={(e) => { e.stopPropagation(); onEditWine(wine.id); }}
                                  >
                                     {wine.name}
                                  </div>
                                  <div className="flex gap-2 items-center">
                                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium border ${getColorBadgeClass(wine.color)}`}>
                                        {wine.color}
                                      </span>
                                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                                         {wine.format || 'Bouteille (75cl)'}
                                      </span>
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-6 py-4 text-sm text-slate-500 font-mono">{wine.vintage}</td>
                            <td className="px-6 py-4 text-sm text-slate-900 font-medium tabular-nums">{formatCurrency(wine.buyingPriceHT)}</td>
                            <td className="px-6 py-4 text-sm text-emerald-700 font-bold tabular-nums">{formatCurrency(sellingPrice)}</td>
                            <td className="px-6 py-4">
                               <div className="flex flex-col gap-1 items-center">
                                  {/* STOCK CAVE */}
                                  <div className="flex items-center space-x-1">
                                     <span className={`inline-flex items-center justify-center w-12 py-0.5 rounded text-xs font-bold border tabular-nums ${
                                        wine.stock > 10 ? 'bg-green-100 text-green-800 border-green-200' : 
                                        wine.stock > 0 ? 'bg-yellow-100 text-yellow-800 border-yellow-200' : (wine.stock === 0 ? 'bg-red-100 text-red-800 border-red-200' : 'bg-red-600 text-white border-red-700')
                                     }`}>
                                        {wine.stock}
                                     </span>
                                     <button onClick={(e) => { e.stopPropagation(); openAdjust(wine); }} className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[10px] font-bold">Ajuster</button>
                                  </div>
                                  {/* STOCK EXTERNE */}
                                  {externalStock > 0 && (
                                     <div className="flex items-center gap-1 text-[10px] text-orange-700 bg-orange-50 px-2 py-0.5 rounded-full border border-orange-100 cursor-help" title={externalStockTooltip}>
                                        <Package size={10} /> Dépôt: <b>{externalStock}</b>
                                     </div>
                                  )}
                               </div>
                            </td>
                            <td className="px-6 py-4 text-right" onClick={(e) => e.stopPropagation()}>
                               <div className="flex justify-end gap-2">
                                 <button onClick={() => onEditWine(wine.id)} className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors" title="Modifier">
                                   <Pencil size={16} />
                                 </button>
                                 
                                 <button onClick={() => handleDuplicateClick(wine)} className="p-1.5 text-slate-500 hover:text-[#722f37] hover:bg-rose-50 rounded transition-colors" title="Dupliquer (Créer nouveau millésime)">
                                   <Copy size={16} />
                                 </button>

                                 <button onClick={() => onToggleArchive(wine.id)} className="p-1.5 text-slate-500 hover:text-orange-600 hover:bg-orange-50 rounded transition-colors" title={wine.isArchived ? "Désarchiver" : "Archiver"}>
                                   {wine.isArchived ? <Eye size={16} /> : <EyeOff size={16} />}
                                 </button>
                               </div>
                            </td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
                {sortedRegionKeys.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center text-slate-400 italic">
                      Aucune référence ne correspond à vos filtres.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden flex-1 overflow-y-auto p-2 space-y-3 bg-[#f8f7f4]">
            {sortedRegionKeys.map(region => {
              const regionWines = winesByRegion[region];
              const isCollapsed = collapsedRegions.includes(region);
              const isRegionAllSelected = regionWines.length > 0 && regionWines.every(w => selectedIds.has(w.id));

              return (
                <div key={region} className="bg-white rounded-xl shadow-xs border border-slate-200 overflow-hidden">
                  <div 
                    className="bg-slate-100 px-4 py-3 flex items-center justify-between cursor-pointer"
                    onClick={() => toggleRegion(region)}
                  >
                    <div className="flex items-center gap-2">
                        <div 
                          className={`w-5 h-5 border-2 rounded flex items-center justify-center transition-colors ${isRegionAllSelected ? 'bg-[#722f37] border-[#722f37]' : 'border-slate-300 bg-white'}`}
                          onClick={(e) => { e.stopPropagation(); selectRegion(regionWines); }}
                        >
                          {isRegionAllSelected && <CheckSquare size={14} className="text-white" />}
                        </div>
                      <span className="font-bold text-slate-700 uppercase tracking-wide text-xs">{region}</span>
                      <span className="text-slate-400 font-normal text-xs">({regionWines?.length || 0})</span>
                    </div>
                    {isCollapsed ? <ChevronRight size={16} className="text-slate-500" /> : <ChevronDown size={16} className="text-slate-500" />}
                  </div>

                  {!isCollapsed && (
                    <div className="divide-y divide-slate-100">
                      {regionWines?.map(wine => {
                        const domain = domainMap.get(wine.domainId);
                        const sellingPrice = getSellingPrice(wine, domain);
                        const isSelected = selectedIds.has(wine.id);
                        const extStock = externalStockDetails[wine.id];
                        const externalStock = extStock?.total || 0;
                        const externalStockTooltip = extStock ? `Stock en dépôt :\n${extStock.details.join('\n')}` : "Stock en dépôt chez les clients";

                        return (
                          <div 
                            key={wine.id} 
                            className={`p-4 flex gap-3 relative transition-colors ${isSelected ? 'bg-blue-50/80' : ''}`}
                            onClick={() => toggleSelection(wine.id)}
                          >
                            <div className="pt-1">
                                <div className={`w-5 h-5 border-2 rounded flex items-center justify-center transition-colors ${isSelected ? 'bg-[#722f37] border-[#722f37]' : 'border-slate-300 bg-white'}`}>
                                  {isSelected && <CheckSquare size={14} className="text-white" />}
                                </div>
                            </div>
                            
                            <div className="flex-1 min-w-0">
                              <div className="flex justify-between items-start mb-1">
                                <div className="truncate pr-2">
                                  <span className="text-xs font-bold text-slate-900 truncate" onClick={(e) => { e.stopPropagation(); onEditDomain(wine.domainId); }}>{domain?.name}</span>
                                  {wine.isArchived && <span className="ml-2 text-[10px] bg-orange-200 text-orange-800 px-1 rounded">Archivé</span>}
                                </div>
                                <span className="text-xs text-slate-500 font-mono whitespace-nowrap">{wine.vintage}</span>
                              </div>
                              <div className="text-sm text-slate-700 mb-2 truncate font-medium" onClick={(e) => { e.stopPropagation(); onEditWine(wine.id); }}>{wine.name}</div>
                              
                              <div className="flex flex-wrap gap-2 mb-3">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium border ${getColorBadgeClass(wine.color)}`}>{wine.color}</span>
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200">{wine.format || 'Bouteille (75cl)'}</span>
                              </div>

                              <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100">
                                <div className="flex gap-4">
                                  <div>
                                    <div className="text-[10px] text-slate-400 uppercase">Achat HT</div>
                                    <div className="text-sm font-medium tabular-nums">{formatCurrency(wine.buyingPriceHT)}</div>
                                  </div>
                                  <div>
                                    <div className="text-[10px] text-slate-400 uppercase">Vente HT</div>
                                    <div className="text-sm font-bold text-emerald-700 tabular-nums">{formatCurrency(sellingPrice)}</div>
                                  </div>
                                </div>
                                
                                <div className="flex flex-col items-end gap-1">
                                  <div className="flex items-center gap-2">
                                    <span className={`inline-flex items-center justify-center px-2 py-1 rounded text-xs font-bold border tabular-nums ${wine.stock > 10 ? 'bg-green-100 text-green-800 border-green-200' : wine.stock > 0 ? 'bg-yellow-100 text-yellow-800 border-yellow-200' : wine.stock === 0 ? 'bg-red-100 text-red-800 border-red-200' : 'bg-red-600 text-white border-red-700'}`}>
                                      {wine.stock}
                                    </span>
                                    <button onClick={(e) => { e.stopPropagation(); openAdjust(wine); }} className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[10px] font-bold">Ajuster</button>
                                  </div>
                                  {externalStock > 0 && (
                                    <div className="text-[10px] text-orange-700 bg-orange-50 px-1.5 py-0.5 rounded-full border border-orange-100 cursor-help" title={externalStockTooltip}>
                                      Dépôt: {externalStock}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* Actions */}
                              <div className="flex justify-end gap-2 mt-3 pt-2 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                                <button onClick={() => onEditWine(wine.id)} className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors" title="Modifier">
                                  <Pencil size={16} />
                                </button>
                                <button onClick={() => handleDuplicateClick(wine)} className="p-1.5 text-slate-500 hover:text-[#722f37] hover:bg-rose-50 rounded transition-colors" title="Dupliquer">
                                  <Copy size={16} />
                                </button>
                                <button onClick={() => onToggleArchive(wine.id)} className="p-1.5 text-slate-500 hover:text-orange-600 hover:bg-orange-50 rounded transition-colors" title={wine.isArchived ? "Désarchiver" : "Archiver"}>
                                  {wine.isArchived ? <Eye size={16} /> : <EyeOff size={16} />}
                                </button>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

      </div>

      {/* HISTORIQUE */}
      <div className="bg-white rounded-xl shadow-xs border border-slate-200 overflow-hidden mt-4 shrink-0">
           <div className="p-4 border-b border-slate-200 bg-[#f8f7f4] flex justify-between items-center">
              <h3 className="font-bold text-slate-800 flex items-center gap-2">
                 <History size={18} className="text-slate-500" /> Historique des Mouvements
              </h3>
              <span className="text-xs text-slate-400">Derniers 200 mouvements</span>
           </div>
           <div className="max-h-[300px] overflow-y-auto overflow-x-auto">
              <table className="w-full text-left text-sm min-w-[800px]">
                 <thead className="bg-slate-50 sticky top-0 z-10 border-b border-slate-100">
                    <tr>
                       <th className="px-6 py-3 font-semibold text-slate-500 text-xs uppercase">Date</th>
                       <th className="px-6 py-3 font-semibold text-slate-500 text-xs uppercase">Vin</th>
                       <th className="px-6 py-3 font-semibold text-slate-500 text-xs uppercase text-center">Type</th>
                       <th className="px-6 py-3 font-semibold text-slate-500 text-xs uppercase text-right">Quantité</th>
                       <th className="px-6 py-3 font-semibold text-slate-500 text-xs uppercase">Raison / Référence</th>
                    </tr>
                 </thead>
                 <tbody className="divide-y divide-slate-100">
                    {stockMovements.slice(0, 200).map(move => {
                       const d = parseSmartDate(move.date);
                       return (
                         <tr key={move.id} className="hover:bg-slate-50/70">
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
                               {move.provider && <span className="ml-1 text-slate-400">({move.provider})</span>}
                            </td>
                         </tr>
                       );
                    })}
                    {stockMovements.length === 0 && (
                       <tr><td colSpan={5} className="p-6 text-center text-slate-400 italic">Aucun mouvement enregistré.</td></tr>
                    )}
                 </tbody>
              </table>
           </div>
        </div>
    </div>
  );
};

export default Inventory;
