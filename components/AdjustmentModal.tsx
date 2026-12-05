import React, { useEffect, useState } from 'react';
import { Wine } from '../types';
import { ADJUSTMENT_REASONS } from '../constants';
import SlideOver from './SlideOver';
import { Scale, Check } from 'lucide-react';

interface AdjustmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  wine: Wine | null;
  onConfirm: (id: string, newStock: number, reason: string) => void;
}

export const AdjustmentModal: React.FC<AdjustmentModalProps> = ({ 
  isOpen, 
  onClose, 
  wine, 
  onConfirm 
}) => {
  const [adjustmentQuantity, setAdjustmentQuantity] = useState(0);
  const [adjustmentReason, setAdjustmentReason] = useState(ADJUSTMENT_REASONS[0]);

  useEffect(() => {
    if (isOpen) {
      setAdjustmentQuantity(0);
      setAdjustmentReason(ADJUSTMENT_REASONS[0]);
    }
  }, [isOpen, wine?.id]);

  if (!wine) return null;

  const currentStock = wine.stock || 0;
  const targetStock = currentStock + adjustmentQuantity;

  return (
    <SlideOver
      isOpen={isOpen}
      onClose={onClose}
      title="Ajustement de Stock"
      subtitle={`${wine.name} (${wine.vintage || 'NV'})`}
      icon={<Scale className="text-[#722f37]" size={20} />}
      widthClass="max-w-md"
    >
      <div className="space-y-5">
        {/* Résumé stock actuel */}
        <div className="grid grid-cols-2 gap-3 p-4 bg-[#f8f7f4] rounded-xl border border-slate-200">
          <div>
            <span className="text-[11px] text-slate-500 font-medium uppercase tracking-wide block">Stock Actuel</span>
            <span className="text-xl font-bold font-mono text-slate-900 tabular-nums">{currentStock}</span>
            <span className="text-xs text-slate-500 ml-1">btls</span>
          </div>
          <div>
            <span className="text-[11px] text-slate-500 font-medium uppercase tracking-wide block">Nouveau Stock</span>
            <span className={`text-xl font-bold font-mono tabular-nums ${targetStock < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
              {targetStock}
            </span>
            <span className="text-xs text-slate-500 ml-1">btls</span>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
            Variation (+ pour ajout, - pour retrait)
          </label>
          <div className="relative">
            <input 
              type="number" 
              className="w-full px-4 py-3 bg-white border border-slate-300 rounded-lg text-lg font-mono font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37]" 
              value={adjustmentQuantity} 
              onChange={(e) => setAdjustmentQuantity(Number(e.target.value))} 
              autoFocus
            />
          </div>
          {/* Raccourcis rapides */}
          <div className="flex flex-wrap gap-2 mt-2.5">
            {[-12, -6, -1, 1, 6, 12].map(delta => (
              <button
                key={delta}
                type="button"
                onClick={() => setAdjustmentQuantity(prev => prev + delta)}
                className="px-2.5 py-1 text-xs font-mono font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md border border-slate-200 transition-colors"
              >
                {delta > 0 ? `+${delta}` : delta}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
            Motif de Régularisation
          </label>
          <select 
            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37]" 
            value={adjustmentReason} 
            onChange={(e) => setAdjustmentReason(e.target.value)}
          >
            {ADJUSTMENT_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>

        <div className="pt-6 border-t border-slate-200 flex gap-3">
          <button 
            type="button"
            onClick={onClose} 
            className="flex-1 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium text-sm transition-colors"
          >
            Annuler
          </button>
          <button 
            type="button"
            onClick={() => {
              onConfirm(wine.id, targetStock, adjustmentReason);
              onClose();
            }} 
            className="flex-1 px-4 py-2.5 bg-[#722f37] hover:bg-[#5b252c] text-white rounded-lg font-semibold shadow-sm flex items-center justify-center gap-2 transition-all active:scale-95 text-sm"
          >
            <Check size={16} /> Valider l'Ajustement
          </button>
        </div>
      </div>
    </SlideOver>
  );
};

export default AdjustmentModal;
