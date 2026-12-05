import React, { useState, useEffect } from 'react';
import { User, Save, Phone, Mail, MapPin } from 'lucide-react';
import { Client } from '../types';
import SlideOver from './SlideOver';
import { useFeedback } from './FeedbackProvider';

interface ClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  client?: Client; // Si undefined, mode création
  onSave: (client: Client) => void;
}

export const ClientModal: React.FC<ClientModalProps> = ({ isOpen, onClose, client, onSave }) => {
  const { notify } = useFeedback();
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneLandline, setPhoneLandline] = useState('');
  const [address, setAddress] = useState('');

  useEffect(() => {
    if (isOpen) {
      if (client) {
        setName(client.name);
        setContactName(client.contactName || '');
        setEmail(client.email || '');
        setPhone(client.phone || '');
        setPhoneLandline(client.phoneLandline || '');
        setAddress(client.address || '');
      } else {
        setName('');
        setContactName('');
        setEmail('');
        setPhone('');
        setPhoneLandline('');
        setAddress('');
      }
    }
  }, [isOpen, client]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !address.trim()) {
      notify("Nom et Adresse obligatoires", 'warning');
      return;
    }
    
    const finalClient: Client = {
      id: client?.id || `cli_${Date.now()}`,
      name: name.trim(),
      contactName: contactName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      phoneLandline: phoneLandline.trim(),
      address: address.trim(),
      externalStock: client?.externalStock || []
    };

    onSave(finalClient);
    onClose();
  };

  return (
    <SlideOver
      isOpen={isOpen}
      onClose={onClose}
      title={client ? 'Modifier le Client' : 'Nouveau Compte Client'}
      subtitle={client ? client.name : 'Création de fiche client / restaurateur'}
      icon={<User className="text-[#722f37]" size={20} />}
      widthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
            Nom de l'établissement / Client
          </label>
          <input 
            type="text" 
            required 
            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] outline-none transition-all font-semibold text-base text-slate-900 placeholder-slate-400" 
            value={name} 
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex: Restaurant L'Ogre ou M. Dupont"
          />
        </div>
        
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">Contact</label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
              <input 
                type="text" 
                className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder-slate-400 outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37]" 
                value={contactName} 
                onChange={e => setContactName(e.target.value)} 
                placeholder="Nom du contact" 
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">Email</label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
              <input 
                type="email" 
                className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder-slate-400 outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37]" 
                value={email} 
                onChange={e => setEmail(e.target.value)} 
                placeholder="contact@cave.fr" 
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">Mobile</label>
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
              <input 
                type="text" 
                className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder-slate-400 outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] font-mono" 
                value={phone} 
                onChange={e => setPhone(e.target.value)} 
                placeholder="06 12 34 56 78" 
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">Fixe</label>
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
              <input 
                type="text" 
                className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder-slate-400 outline-none focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] font-mono" 
                value={phoneLandline} 
                onChange={e => setPhoneLandline(e.target.value)} 
                placeholder="03 80 00 00 00" 
              />
            </div>
          </div>
        </div>
        
        <div>
          <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
            Adresse de Facturation & Livraison
          </label>
          <div className="relative">
            <MapPin className="absolute left-3 top-3 text-slate-400 w-4 h-4" />
            <textarea 
              required
              className="w-full pl-9 pr-3.5 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:ring-2 focus:ring-[#722f37]/20 focus:border-[#722f37] outline-none transition-all h-24 resize-none" 
              value={address} 
              onChange={(e) => setAddress(e.target.value)} 
              placeholder="Numéro, Rue&#10;Code Postal, Ville"
            />
          </div>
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

export default ClientModal;
