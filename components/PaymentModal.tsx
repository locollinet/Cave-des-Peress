
import React, { useState } from 'react';
import { X, Calendar, CreditCard, Hash } from 'lucide-react';
import { parseSmartDate } from '../utils';

const PaymentModal = ({ 
  isOpen, 
  onClose, 
  onConfirm 
}: { 
  isOpen: boolean, 
  onClose: () => void, 
  onConfirm: (date: string, method: string, reference: string) => void 
}) => {
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [method, setMethod] = useState('Virement');
  const [reference, setReference] = useState('');

  if (!isOpen) return null;

  const selectedDateYear = parseSmartDate(date).getFullYear();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const [year, month, day] = date.split('-');
    onConfirm(`${day}/${month}/${year}`, method, reference);
    setReference('');
    setMethod('Virement');
  };

  return (
    <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center z-[110] p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex justify-between items-center bg-[#f8f7f4]">
          <h3 className="font-serif text-lg font-bold text-slate-900">Enregistrer un paiement</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 p-1 rounded-lg transition-colors">
            <X size={20} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 flex items-center gap-2">
              <Calendar size={14}/> Date de paiement
            </label>
            <input 
              type="date" 
              required
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] outline-none text-sm text-slate-900"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            {selectedDateYear < new Date().getFullYear() && (
              <p className="text-xs text-amber-700 mt-1 italic">
                Note : Cette date impactera la trésorerie de l'année {selectedDateYear}.
              </p>
            )}
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 flex items-center gap-2">
              <CreditCard size={14}/> Moyen de paiement
            </label>
            <select 
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] outline-none text-sm bg-white text-slate-900"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              <option value="Virement">Virement Bancaire</option>
              <option value="Chèque">Chèque</option>
              <option value="Espèces">Espèces</option>
              <option value="Carte Bancaire">Carte Bancaire</option>
              <option value="Compensation">Compensation</option>
              <option value="Sortie Perso">Sortie Perso (Comptable)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5 flex items-center gap-2">
              <Hash size={14}/> Référence (Optionnel)
            </label>
            <input 
              type="text" 
              placeholder={method === 'Chèque' ? "N° Bordereau / Chèque" : "ID Transaction"}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] outline-none text-sm text-slate-900"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
            {method === 'Chèque' && <p className="text-xs text-amber-700 mt-1">Recommandé pour les chèques.</p>}
          </div>
          <div className="pt-2 flex justify-end gap-2.5 border-t border-slate-100">
             <button type="button" onClick={onClose} className="px-4 py-2 text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg text-sm font-medium">Annuler</button>
             <button type="submit" className="px-5 py-2 bg-[#722f37] text-white rounded-lg hover:bg-[#5b252c] text-sm font-semibold shadow-sm">Confirmer Paiement</button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default PaymentModal;
