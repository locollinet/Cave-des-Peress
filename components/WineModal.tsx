import React, { useState, useEffect } from 'react';
import { Wine as WineIcon, Save, Copy, Search } from 'lucide-react';
import { Wine, Domain, WineColor, Invoice, Client } from '../types';
import { getSmartCoefficient } from '../utils';
import SlideOver from './SlideOver';
import { useFeedback } from './FeedbackProvider';

const BOTTLE_FORMATS = [
  'Demi-bouteille (37.5cl)',
  '50cl',
  'Bouteille (70cl)',
  'Bouteille (75cl)',
  '1L',
  'Magnum (1.5L)',
  'Jéroboam (3L)',
  'Mathusalem (6L)',
  'Autre'
];

interface WineModalProps {
  isOpen: boolean;
  onClose: () => void;
  wine?: Wine; // Si undefined, mode création
  initialData?: Partial<Wine>; // Pour la duplication ou pré-remplissage
  wines?: Wine[]; // Liste complète pour la recherche de duplication
  domains: Domain[];
  invoices?: Invoice[];
  clients?: Client[];
  onSave: (wine: Wine, domainName?: string, domainCoef?: number, domainRegion?: string) => void;
}

export const WineModal: React.FC<WineModalProps> = ({ 
  isOpen, 
  onClose, 
  wine, 
  initialData, 
  wines, 
  domains, 
  invoices, 
  clients, 
  onSave 
}) => {
  const { notify } = useFeedback();

  // États du formulaire
  const [name, setName] = useState('');
  const [vintage, setVintage] = useState(new Date().getFullYear().toString());
  const [color, setColor] = useState<WineColor>(WineColor.Red);
  const [price, setPrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [coef, setCoef] = useState('');
  const [stock, setStock] = useState('0');
  const [format, setFormat] = useState('Bouteille (75cl)');
  const [isPreSale, setIsPreSale] = useState(false);
  const [region, setRegion] = useState('');
  const [subRegion, setSubRegion] = useState('');
  const [domainId, setDomainId] = useState('');

  // États pour nouveau domaine à la volée
  const [newDomainName, setNewDomainName] = useState('');
  const [newDomainRegion, setNewDomainRegion] = useState('');
  const [newDomainCoef, setNewDomainCoef] = useState('1.5');

  // États pour la duplication interne (Recherche)
  const [importSearch, setImportSearch] = useState('');
  const [showImportSuggestions, setShowImportSuggestions] = useState(false);

  // Initialisation
  useEffect(() => {
    if (isOpen) {
      const source = wine || initialData || {};
      setName(source.name || '');
      setVintage(source.vintage || new Date().getFullYear().toString());
      setColor(source.color || WineColor.Red);
      
      const p = source.buyingPriceHT !== undefined ? source.buyingPriceHT.toString() : '';
      setPrice(p);
      setSellingPrice(source.sellingPriceHT ? source.sellingPriceHT.toString() : '');
      setFormat(source.format || 'Bouteille (75cl)');
      setIsPreSale(!!source.isPreSale);
      setRegion(source.region || '');
      setSubRegion(source.subRegion || '');
      
      if (wine) {
         setStock(source.stock !== undefined ? source.stock.toString() : '0');
         setCoef(source.coefficient ? source.coefficient.toString() : '');
         setDomainId(source.domainId || (domains.length > 0 ? domains[0].id : ''));
      } else {
         setStock(source.stock !== undefined ? source.stock.toString() : '0');
         if (source.domainId) {
             setDomainId(source.domainId);
         } else if (domains.length > 0) {
             setDomainId(domains[0].id);
         }
         
         if (p && !isNaN(parseFloat(p))) {
             const smart = getSmartCoefficient(parseFloat(p));
             setCoef(smart.toString());
         } else if (source.coefficient) {
             setCoef(source.coefficient.toString());
         } else {
             const d = domains.find(dom => dom.id === source.domainId);
             setCoef(d ? d.coefficient.toString() : '1.5');
         }
      }

      setNewDomainName('');
      setNewDomainRegion('');
      setNewDomainCoef('1.5');
      setImportSearch('');
      setShowImportSuggestions(false);
    }
  }, [isOpen, wine, initialData, domains]);

  useEffect(() => {
    if (!wine && domainId && domainId !== 'new') {
      const d = domains.find(dom => dom.id === domainId);
      if (d) {
        if (!region) setRegion(d.region || '');
      }
    }
  }, [domainId, domains, wine, region]);

  const buyers = React.useMemo(() => {
    if (!wine || !invoices || !clients) return [];
    
    const relevantInvoices = invoices.filter(inv => 
      inv.type === 'Sale' && 
      (inv.status === 'Validated' || inv.status === 'Paid') &&
      inv.items.some(item => item.id === wine.id)
    );
    
    const clientMap = new Map<string, { clientName: string, totalQuantity: number }>();
    
    relevantInvoices.forEach(inv => {
      const items = inv.items.filter(i => i.id === wine.id);
      const totalQuantityInInvoice = items.reduce((sum, i) => sum + i.quantity, 0);
      if (totalQuantityInInvoice === 0) return;
      
      const clientName = inv.clientName || 'Client Comptoir';
      const key = inv.clientId || clientName;
      
      const existing = clientMap.get(key);
      if (existing) {
        existing.totalQuantity += totalQuantityInInvoice;
      } else {
        clientMap.set(key, { clientName, totalQuantity: totalQuantityInInvoice });
      }
    });
    
    return Array.from(clientMap.values()).sort((a, b) => b.totalQuantity - a.totalQuantity);
  }, [wine, invoices, clients]);

  // Handlers intelligents de calcul
  const handlePriceChange = (val: string) => {
    setPrice(val);
    const p = parseFloat(val);

    if (!wine && !isNaN(p)) {
      const smartCoef = getSmartCoefficient(p);
      setCoef(smartCoef.toString());
      setSellingPrice(Math.ceil(p * smartCoef).toString());
    } else {
      const c = parseFloat(coef);
      if (!isNaN(p) && !isNaN(c)) {
        setSellingPrice(Math.ceil(p * c).toString());
      }
    }
  };

  const handleCoefChange = (val: string) => {
    setCoef(val);
    const c = parseFloat(val);
    const p = parseFloat(price);
    
    if (!isNaN(p) && !isNaN(c)) {
      setSellingPrice(Math.ceil(p * c).toString());
    }
  };

  const handleImportSelection = (sourceWine: Wine) => {
    setName(sourceWine.name);
    setVintage(sourceWine.vintage);
    setColor(sourceWine.color);
    setPrice(sourceWine.buyingPriceHT.toString());
    setSellingPrice(sourceWine.sellingPriceHT ? sourceWine.sellingPriceHT.toString() : '');
    setCoef(sourceWine.coefficient ? sourceWine.coefficient.toString() : '');
    setFormat(sourceWine.format);
    setRegion(sourceWine.region || '');
    setSubRegion(sourceWine.subRegion || '');
    setDomainId(sourceWine.domainId);
    setStock('0');
    setImportSearch('');
    setShowImportSuggestions(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    const cleanPrice = price.toString().replace(',', '.');
    const cleanSellingPrice = sellingPrice.toString().replace(',', '.');
    const cleanCoef = coef.toString().replace(',', '.');

    if (!name.trim() || cleanPrice === '') {
      notify("Le nom et le prix d'achat sont obligatoires (utilisez 0€ si besoin)", 'warning');
      return;
    }

    if (domainId === 'new' && !newDomainName.trim()) {
      notify("Nom du nouveau domaine obligatoire", 'warning');
      return;
    }

    const parsedPrice = parseFloat(cleanPrice);
    if (isNaN(parsedPrice)) {
      notify("Le prix d'achat n'est pas un nombre valide", 'warning');
      return;
    }

    const finalWine: Wine = {
      id: wine?.id || `w_${Date.now()}`,
      domainId: domainId === 'new' ? `d_${Date.now()}` : domainId,
      name: name.trim(),
      vintage: vintage.trim(),
      color,
      buyingPriceHT: parsedPrice,
      sellingPriceHT: cleanSellingPrice ? parseFloat(cleanSellingPrice) : undefined,
      coefficient: cleanCoef ? parseFloat(cleanCoef) : undefined,
      stock: isPreSale ? 0 : (parseInt(stock, 10) || 0),
      isPreSale,
      region: region.trim() || undefined,
      subRegion: subRegion.trim() || undefined,
      format,
      isArchived: wine?.isArchived || false
    };

    onSave(
      finalWine, 
      domainId === 'new' ? newDomainName.trim() : undefined, 
      domainId === 'new' ? (parseFloat(newDomainCoef) || 1.5) : undefined,
      domainId === 'new' ? newDomainRegion.trim() : undefined
    );
    onClose();
  };

  const sortedDomains = React.useMemo(
    () => [...domains].sort((a, b) => a.name.localeCompare(b.name)),
    [domains]
  );

  const filteredImportWines = wines 
    ? wines.filter(w => !w.isArchived && (
        w.name.toLowerCase().includes(importSearch.toLowerCase()) || 
        domains.find(d => d.id === w.domainId)?.name.toLowerCase().includes(importSearch.toLowerCase())
      )).slice(0, 5)
    : [];

  return (
    <SlideOver
      isOpen={isOpen}
      onClose={onClose}
      title={wine ? 'Modifier la Référence' : (initialData ? 'Dupliquer la Référence' : 'Ajouter un Vin')}
      subtitle={wine ? `${wine.name} (${wine.vintage})` : 'Fiche cuvée & tarification'}
      icon={<WineIcon size={20} className="text-[#722f37]" />}
      widthClass="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        
        {/* SECTION DUPLICATION (Seulement en mode création) */}
        {!wine && (
          <div className="bg-[#722f37]/5 border border-[#722f37]/15 rounded-xl p-3.5 mb-4 relative z-20">
            <label className="block text-xs font-semibold text-[#722f37] uppercase tracking-wide mb-1.5 flex items-center gap-1.5">
              <Copy size={13} /> Pré-remplir depuis un vin existant
            </label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
              <input 
                type="text" 
                placeholder="Rechercher pour dupliquer (ex: Chablis 2020)..."
                className="w-full pl-9 pr-4 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] outline-none"
                value={importSearch}
                onChange={(e) => { setImportSearch(e.target.value); setShowImportSuggestions(true); }}
                onFocus={() => setShowImportSuggestions(true)}
              />
              {showImportSuggestions && importSearch && filteredImportWines.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden z-50">
                  {filteredImportWines.map(w => {
                    const d = domains.find(dom => dom.id === w.domainId);
                    return (
                      <div 
                        key={w.id} 
                        className="px-3.5 py-2 hover:bg-slate-50 cursor-pointer border-b border-slate-100 last:border-0 flex justify-between items-center text-sm"
                        onClick={() => handleImportSelection(w)}
                      >
                        <div>
                          <span className="font-semibold text-slate-900">{d?.name}</span>
                          <span className="text-slate-700 ml-2">{w.name}</span>
                          <span className="text-slate-500 text-xs ml-1.5">({w.vintage})</span>
                        </div>
                        <div className="text-[#722f37] text-xs font-semibold">Dupliquer</div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Section Domaine */}
        <div className="bg-[#f8f7f4] p-4 rounded-xl border border-slate-200 space-y-3">
          <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide">
            Domaine Viticole
          </label>
          <select 
            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] outline-none text-slate-900 font-medium text-sm"
            value={domainId}
            onChange={(e) => setDomainId(e.target.value)}
          >
            {sortedDomains.map(d => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
            <option value="new" className="text-[#722f37] font-bold">+ Créer un nouveau domaine</option>
          </select>

          {domainId === 'new' && (
            <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3 pl-3.5 border-l-2 border-[#722f37]/40">
              <input type="text" placeholder="Nom du Domaine" className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-sm text-slate-900" value={newDomainName} onChange={e => setNewDomainName(e.target.value)} />
              <input type="text" placeholder="Région par défaut" className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-sm text-slate-900" value={newDomainRegion} onChange={e => setNewDomainRegion(e.target.value)} />
              <div className="md:col-span-2 flex items-center gap-2">
                <span className="text-xs text-slate-600">Coef. Défaut :</span>
                <input type="number" step="0.1" className="w-20 px-2 py-1 bg-white border border-slate-300 rounded-md text-sm text-slate-900" value={newDomainCoef} onChange={e => setNewDomainCoef(e.target.value)} />
              </div>
            </div>
          )}
        </div>

        {/* Cuvée & Millésime */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
              Nom de la cuvée
            </label>
            <input 
              type="text" 
              required 
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] outline-none text-slate-900 font-medium text-sm placeholder-slate-400" 
              value={name} 
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Les Charmes ou Chassagne-Montrachet"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
              Millésime
            </label>
            <input 
              type="text" 
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] outline-none text-slate-900 font-mono text-sm" 
              value={vintage} 
              onChange={(e) => setVintage(e.target.value)} 
            />
          </div>
        </div>

        {/* Région & Sous-Région */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">Région</label>
            <input 
              type="text" 
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] placeholder-slate-400" 
              value={region} 
              onChange={(e) => setRegion(e.target.value)}
              placeholder="Hérité du domaine"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">Sous-Région / Climat</label>
            <input 
              type="text" 
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] placeholder-slate-400" 
              value={subRegion} 
              onChange={(e) => setSubRegion(e.target.value)}
              placeholder="Ex: Côte de Nuits"
            />
          </div>
        </div>

        {/* Couleur & Format */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">Couleur</label>
            <div className="flex flex-wrap gap-1.5">
              {Object.values(WineColor).map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all ${
                    color === c 
                      ? 'bg-[#722f37] text-white border-[#722f37] shadow-xs' 
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">Format</label>
            <select 
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37]"
              value={format}
              onChange={(e) => setFormat(e.target.value)}
            >
              {BOTTLE_FORMATS.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
        </div>

        {/* Prix & Coefficient */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-3 border-t border-slate-200">
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
              Prix Achat HT
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-mono">€</span>
              <input 
                type="text"
                className="w-full pl-7 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37]" 
                value={price} 
                placeholder="0.00"
                onChange={(e) => handlePriceChange(e.target.value)} 
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
              Coefficient
            </label>
            <input 
              type="text"
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono text-center text-slate-900 outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37]" 
              value={coef} 
              onChange={(e) => handleCoefChange(e.target.value)} 
              title="< 70€ = 1.2 | >= 70€ = 1.1"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
              Prix Vente HT
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-mono">€</span>
              <input 
                type="text"
                className="w-full pl-7 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono font-bold text-emerald-700 outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600" 
                value={sellingPrice} 
                onChange={(e) => setSellingPrice(e.target.value)} 
                placeholder="Auto"
              />
            </div>
          </div>
        </div>

        {/* Stock & Prévente */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-[#f8f7f4] rounded-xl border border-slate-200">
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1">
              Stock Actuel (Bouteilles)
            </label>
            <input 
              type="number" 
              disabled={isPreSale}
              className="w-28 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm font-mono font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] disabled:bg-slate-100 disabled:text-slate-400" 
              value={stock} 
              onChange={(e) => setStock(e.target.value)} 
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 select-none">
            <input 
              type="checkbox" 
              id="isPreSale"
              checked={isPreSale}
              onChange={(e) => setIsPreSale(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-[#722f37] focus:ring-[#722f37]"
            />
            <span>Cuvée en prévente (n'impacte pas le stock)</span>
          </label>
        </div>

        {/* Historique des acheteurs (si vin existant) */}
        {wine && (
          <div className="pt-3 border-t border-slate-200">
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
              Historique des Ventes
            </label>
            {buyers.length > 0 ? (
              <div className="bg-[#f8f7f4] rounded-lg border border-slate-200 overflow-hidden text-xs">
                <table className="w-full text-left">
                  <thead className="bg-slate-100 text-slate-600 uppercase text-[10px] font-mono">
                    <tr>
                      <th className="px-3 py-2">Client</th>
                      <th className="px-3 py-2 text-right">Quantité Achetée</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-slate-700 bg-white">
                    {buyers.map(({ clientName, totalQuantity }, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-medium text-slate-900">{clientName}</td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">{totalQuantity} btls</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-xs text-slate-500 italic bg-[#f8f7f4] p-3 rounded-lg border border-slate-200 text-center">
                Aucune vente enregistrée pour cette référence.
              </div>
            )}
          </div>
        )}

        <div className="pt-6 border-t border-slate-200 flex gap-3">
          <button 
            type="button" 
            onClick={onClose} 
            className="flex-1 px-4 py-2.5 text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg font-medium transition-colors text-sm"
          >
            Annuler
          </button>
          <button 
            type="submit" 
            className="flex-1 px-4 py-2.5 bg-[#722f37] hover:bg-[#5b252c] text-white rounded-lg font-semibold shadow-sm flex items-center justify-center gap-2 transition-all active:scale-95 text-sm"
          >
            <Save size={16} /> Enregistrer la Référence
          </button>
        </div>
      </form>
    </SlideOver>
  );
};

export default WineModal;
