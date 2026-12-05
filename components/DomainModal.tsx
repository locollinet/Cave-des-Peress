import React, { useState, useEffect } from 'react';
import { Globe, Save } from 'lucide-react';
import { Domain } from '../types';
import SlideOver from './SlideOver';
import { useFeedback } from './FeedbackProvider';

interface DomainModalProps {
  isOpen: boolean;
  onClose: () => void;
  domain?: Domain; // Si undefined, mode création
  onSave: (domainData: Partial<Domain>) => void;
}

export const DomainModal: React.FC<DomainModalProps> = ({ isOpen, onClose, domain, onSave }) => {
  const { notify } = useFeedback();
  const [name, setName] = useState('');
  const [region, setRegion] = useState('');
  const [coefficient, setCoefficient] = useState('1.5');

  useEffect(() => {
    if (isOpen) {
      if (domain) {
        setName(domain.name);
        setRegion(domain.region);
        setCoefficient(domain.coefficient.toString());
      } else {
        setName('');
        setRegion('');
        setCoefficient('1.5');
      }
    }
  }, [isOpen, domain]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !region.trim()) {
      notify("Nom et région obligatoires", 'warning');
      return;
    }
    onSave({
      name: name.trim(),
      region: region.trim(),
      coefficient: parseFloat(coefficient) || 1.5
    });
    onClose();
  };

  return (
    <SlideOver
      isOpen={isOpen}
      onClose={onClose}
      title={domain ? 'Modifier le Domaine' : 'Nouveau Domaine'}
      subtitle={domain ? domain.name : 'Ajouter un producteur viticole au catalogue'}
      icon={<Globe className="text-[#722f37]" size={20} />}
      widthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
            Nom du Domaine
          </label>
          <input 
            type="text" 
            required 
            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] outline-none transition-all font-medium text-slate-900 placeholder-slate-400 text-sm" 
            value={name} 
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex: Domaine Leflaive"
          />
        </div>
        
        <div>
          <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
            Région Viticole
          </label>
          <input 
            type="text" 
            required
            placeholder="Ex: Bourgogne"
            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] outline-none transition-all text-slate-900 placeholder-slate-400 text-sm" 
            value={region} 
            onChange={(e) => setRegion(e.target.value)} 
          />
        </div>
        
        <div>
          <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
            Coefficient Multiplicateur par Défaut
          </label>
          <div className="relative">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold">x</span>
            <input 
              type="number" 
              step="0.1" 
              required
              className="w-full pl-8 pr-3.5 py-2.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] outline-none transition-all font-mono font-bold text-base text-[#722f37]" 
              value={coefficient} 
              onChange={(e) => setCoefficient(e.target.value)} 
            />
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            Ce coefficient s'appliquera par défaut au calcul du prix de vente des cuvées de ce domaine.
          </p>
        </div>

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
            <Save size={16} /> Enregistrer
          </button>
        </div>
      </form>
    </SlideOver>
  );
};

export default DomainModal;
