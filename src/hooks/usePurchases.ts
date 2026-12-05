import { Dispatch, SetStateAction } from 'react';
import { PurchaseItem, StockMovement, Wine, Invoice } from '../../types';
import { api } from '../../api';
import { calculateNewCump } from '../services/stockService';
import { calculateInvoiceTotals, getBottleEquivalent } from '../../utils';
import { useFeedback } from '../../components/FeedbackProvider';

export const usePurchases = (
  wines: Wine[],
  stockMovements: StockMovement[],
  setWines: Dispatch<SetStateAction<Wine[]>>,
  setStockMovements: Dispatch<SetStateAction<StockMovement[]>>,
  fetchData: () => Promise<void>
) => {
  const { notify } = useFeedback();

  const handleReception = async (provider: string, reference: string, items: PurchaseItem[], date?: string, shippingCostHT: number = 0, impactStock: boolean = true) => {
    const safeItems = Array.isArray(items) ? items : [];
    if (safeItems.length === 0) {
      console.warn("handleReception: No valid items provided", items);
      return false;
    }

    const movementsToCreate: StockMovement[] = [];
    const winesToUpdate: Wine[] = [];
    
    let now = new Date().toISOString();
    if (date) {
        try {
            if (date.includes('/')) {
                const parts = date.split('/');
                if (parts.length === 2) {
                    // MM/YYYY format
                    const [month, year] = parts;
                    now = `${year}-${month.padStart(2, '0')}-01T12:00:00.000Z`;
                } else if (parts.length === 3) {
                    // DD/MM/YYYY format
                    const [day, month, year] = parts;
                    now = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T12:00:00.000Z`;
                } else {
                    now = `${date}T12:00:00.000Z`;
                }
            } else {
                // YYYY-MM-DD or YYYY-MM format
                if (date.includes('T')) {
                    now = date; // Already an ISO string
                } else if (date.split('-').length === 2) {
                    now = `${date}-01T12:00:00.000Z`;
                } else {
                    now = `${date}T12:00:00.000Z`;
                }
            }
            
            // Validate the date by creating a Date object. If it's invalid, it will throw.
            if (isNaN(new Date(now).getTime())) {
                throw new Error("Invalid date");
            }
        } catch (e) {
            console.warn("Invalid date format, using current date", date);
            now = new Date().toISOString();
        }
    }
    
    // 1. Prepare Data Logic
    console.log("DEBUG: handleReception started. Provider:", provider, "Reference:", reference, "Items:", safeItems.length, "ImpactStock:", impactStock);
    const itemToMovementId = new Map<string, string>();

    // Ensure we have the most up-to-date wines list (e.g. if newly created via import modal before render update)
    let currentWinesList = wines;
    const hasMissingWine = safeItems.some(item => !currentWinesList.some(w => w.id === item.id));
    if (hasMissingWine) {
      try {
        const latestWines = await api.fetchWines();
        if (latestWines && latestWines.length > 0) {
          currentWinesList = latestWines;
        }
      } catch (err) {
        console.warn("Could not fetch latest wines from API in handleReception", err);
      }
    }

    const totalEquivalents = safeItems.reduce((sum, item) => {
        const currentWine = currentWinesList.find(w => w.id === item.id);
        const format = currentWine?.format || (item as any)?.format || 'Bouteille (75cl)';
        return sum + (item.quantity * getBottleEquivalent(format));
    }, 0);

    for (const item of safeItems) {
      let currentWine = currentWinesList.find(w => w.id === item.id);
      
      // If wine was just created or missing from cache, reconstruct safe fallback
      if (!currentWine) {
        currentWine = {
          id: item.id,
          domainId: item.domainId || '',
          name: item.name,
          vintage: item.vintage || '',
          color: (item as any).color || 'Rouge',
          buyingPriceHT: item.purchasePriceHT || 0,
          sellingPriceHT: (item as any).sellingPriceHT || item.purchasePriceHT || 0,
          coefficient: (item as any).coefficient || 1.2,
          stock: 0,
          region: (item as any).region || '',
          subRegion: (item as any).subRegion || '',
          isArchived: false,
          format: (item as any).format || 'Bouteille (75cl)',
          isPreSale: (item as any).isPreSale || false
        };
      }

      const movementId = `mv_in_${crypto.randomUUID()}`;
      itemToMovementId.set(item.id, movementId);

      const format = currentWine.format || (item as any)?.format || 'Bouteille (75cl)';
      const itemEquivalents = item.quantity * getBottleEquivalent(format);
      const itemShippingCost = totalEquivalents > 0 ? (shippingCostHT / totalEquivalents) * itemEquivalents : 0;

      const newMovement: StockMovement = {
        id: movementId, 
        date: now,
        wineId: item.id,
        wineName: item.name,
        type: 'IN',
        quantity: item.quantity,
        reason: impactStock ? `Réception Fournisseur` : `Rétro-documentation (Sans Impact Stock)`,
        price: item.purchasePriceHT,
        vatRate: item.vatRate || 20,
        tva: (item.purchasePriceHT * item.quantity + itemShippingCost) * ((item.vatRate || 20) / 100),
        provider: provider.trim(),
        reference: reference.trim(),
        paymentStatus: 'Pending',
        shippingCost: itemShippingCost, 
        impactStock: impactStock
      };
      movementsToCreate.push(newMovement);

      const { stock, buyingPriceHT } = calculateNewCump(currentWine, newMovement);

      winesToUpdate.push({
        ...currentWine,
        stock: stock,
        buyingPriceHT: buyingPriceHT
      });
    }

    // 2. Execution
    console.log("DEBUG: handleReception preparing to call API. Movements:", movementsToCreate.length);
    try {
      await api.createMovements(movementsToCreate);
      console.log("DEBUG: createMovements successful.");
      await Promise.all(winesToUpdate.map(w => api.updateWine(w)));
      console.log("DEBUG: updateWine successful.");
      
      // Create invoice for all purchases
      console.log("DEBUG: Creating invoice for purchase.");
      const itemsWithPrice = safeItems.map(item => ({
          ...item,
          sellingPriceHT: item.purchasePriceHT,
          isGift: false,
          healthInfo: undefined,
          fromExternalStock: false,
          isService: false,
          movementId: itemToMovementId.get(item.id)
      }));
      const totals = calculateInvoiceTotals(itemsWithPrice, shippingCostHT, 0);
      
      const safeRefForId = reference.trim().replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 40) || 'noref';
      const newInvoice: Invoice = {
          id: `inv_pur_${safeRefForId}_${Date.now()}`,
          date: now,
          invoiceDate: now,
          clientName: provider,
          items: itemsWithPrice,
          totalHT: totals.totalHT,
          totalTVA: totals.totalTVA,
          totalTTC: totals.totalTTC,
          discount: 0,
          shippingCost: shippingCostHT,
          status: 'Validated',
          type: 'Purchase',
          paymentReference: reference.trim()
      };
      console.log("DEBUG: Invoice object:", newInvoice);
      await api.createInvoice(newInvoice);
      console.log("DEBUG: createInvoice successful.");

      await fetchData();
      console.log("DEBUG: fetchData successful. Returning true.");
      return true;
    } catch (e: any) {
      console.error("DEBUG: handleReception caught error:", e);
      notify("Erreur critique réception : " + (e.message || e), 'error');
      fetchData(); 
      return false;
    }
  };

  return { handleReception };
};
