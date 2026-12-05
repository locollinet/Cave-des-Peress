import React from 'react';
import { Wine, Invoice, StockMovement, Domain } from '../../types';
import { api } from '../../api';
import { useFeedback } from '../../components/FeedbackProvider';

export const useWines = (
  setWines: React.Dispatch<React.SetStateAction<Wine[]>>,
  invoices: Invoice[],
  stockMovements: StockMovement[],
  setDomains?: React.Dispatch<React.SetStateAction<Domain[]>>,
  wines: Wine[] = [],
  setStockMovements?: React.Dispatch<React.SetStateAction<StockMovement[]>>
) => {
  const { notify, confirmAction } = useFeedback();

  const handleAddProduct = async (newWine: Wine, domainName?: string, domainCoef?: number, domainRegion?: string) => {
    try {
      if (domainName) {
        const newDomain: Domain = {
          id: newWine.domainId,
          name: domainName,
          region: domainRegion || '',
          coefficient: domainCoef || 1.5,
          isArchived: false
        };
        await api.createDomain(newDomain);
        if (setDomains) {
          setDomains(prev => [...prev, newDomain]);
        }
      }
      await api.createWine(newWine);
      setWines(prev => [...prev, newWine]);
      if (newWine.stock !== 0) {
        const initMove: StockMovement = {
          id: `mv_init_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          date: new Date().toISOString(),
          wineId: newWine.id,
          wineName: newWine.name,
          type: 'ADJUST',
          quantity: newWine.stock,
          reason: 'Création référence (stock initial)'
        };
        await api.createMovement(initMove);
        if (setStockMovements) {
          setStockMovements(prev => [initMove, ...prev]);
        }
      }
      notify(`Référence « ${newWine.name} » ajoutée au catalogue.`, 'success');
    } catch (e: any) {
      console.error(e);
      notify("Erreur ajout produit : " + (e.message || e), 'error');
    }
  };

  const handleUpdateProduct = async (updatedWine: Wine) => {
    try {
      const prevWine = wines.find(w => w.id === updatedWine.id);
      await api.updateWine(updatedWine);
      setWines(prev => prev.map(w => w.id === updatedWine.id ? updatedWine : w));

      if (prevWine && prevWine.stock !== updatedWine.stock) {
        const diff = updatedWine.stock - prevWine.stock;
        const adjustMove: StockMovement = {
          id: `mv_adj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          date: new Date().toISOString(),
          wineId: updatedWine.id,
          wineName: updatedWine.name,
          type: 'ADJUST',
          quantity: diff,
          reason: 'Modification fiche produit'
        };
        await api.createMovement(adjustMove);
        if (setStockMovements) {
          setStockMovements(prev => [adjustMove, ...prev]);
        }
      }
      notify(`Fiche « ${updatedWine.name} » mise à jour.`, 'success');
    } catch (e: any) {
      console.error(e);
      notify("Erreur modification produit : " + (e.message || e), 'error');
    }
  };

  const handleDeleteProduct = async (id: string) => {
    const hasInvoices = invoices.some(i => i.items.some((item: any) => item.id === id));
    const hasMovements = stockMovements.some(m => m.wineId === id);

    if (hasInvoices || hasMovements) {
      notify(
        "Impossible de supprimer ce vin car il est lié à des factures ou des mouvements de stock. Veuillez l'archiver à la place.",
        'warning'
      );
      return;
    }

    const ok = await confirmAction({
      title: 'Supprimer la référence',
      message: 'Êtes-vous sûr de vouloir supprimer définitivement cette référence ?',
      confirmText: 'Supprimer',
      tone: 'danger'
    });
    if (!ok) return;

    try {
      await api.deleteWine(id);
      setWines(prev => prev.filter(w => w.id !== id));
      notify('Référence supprimée définitivement.', 'success');
    } catch (e: any) {
      console.error(e);
      notify("Erreur suppression produit : " + (e.message || e), 'error');
    }
  };

  const handleToggleArchive = async (id: string, currentWines: Wine[]) => {
      const wine = currentWines.find(w => w.id === id);
      if (!wine) return;
      const updatedWine = { ...wine, isArchived: !wine.isArchived };
      
      try {
          await api.updateWine(updatedWine);
          setWines(prev => prev.map(w => w.id === id ? updatedWine : w));
          notify(updatedWine.isArchived ? `« ${wine.name} » archivé.` : `« ${wine.name} » réactivé.`, 'info');
      } catch (e: any) {
          console.error(e);
          notify("Erreur archivage produit : " + (e.message || e), 'error');
      }
  };

  return { handleAddProduct, handleUpdateProduct, handleDeleteProduct, handleToggleArchive };
};
