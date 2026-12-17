import {
  computeOrderPayloadSignature,
  DeterministicOrderItemSignature,
  RuntimeMenuReadModel,
  calculateLineItemFinancials,
  calculateOrderTotals,
  CreateStaffOrderRequest,
} from '@restaurant-order/contracts';

export interface StaffDraftSelectedModifier {
  modifierGroupId: string;
  modifierOptionId: string;
  name: string;
  priceDeltaMinorUnits: number;
}

export interface StaffDraftLine {
  id: string;
  menuItemId: string;
  itemName: string;
  variantId: string | null;
  variantName: string | null;
  selectedModifierOptionIds: string[];
  selectedModifiers: StaffDraftSelectedModifier[];
  quantity: number;
  customerNote: string | null;
  unitPriceMinorUnits: number;
  lineTotalMinorUnits: number;
}

export interface StaffOrderFinancials {
  netSubtotalMinorUnits: number;
  taxMinorUnits: number;
  serviceChargeMinorUnits: number;
  grandTotalMinorUnits: number;
}

export interface StaffOrderDraft {
  tenantId: string;
  branchId: string;
  sessionId: string;
  staffUserId: string;
  items: StaffDraftLine[];
  idempotencyKey: string;
  lastPayloadSignature: string;
  isPendingSubmission?: boolean;
  pendingPayload?: CreateStaffOrderRequest;
  updatedAt: number;
}

/**
 * Sepeti güncel menü fiyatlarıyla yeniler. Yenilenmezse "fiyat değişti" yanıtından sonra aynı eski fiyat yeniden
 * gönderilir ve sipariş hiç verilemezdi. Menüde artık bulunmayan satıra dokunulmaz; onu sunucu nedeniyle reddeder.
 */
export function repriceStaffDraftLines(lines: StaffDraftLine[], menu: RuntimeMenuReadModel): StaffDraftLine[] {
  const items = new Map(menu.menus.flatMap((m) => m.categories).flatMap((c) => c.items).map((item) => [item.id, item]));
  let hasChanged = false;
  const repriced = lines.map((line) => {
    const item = items.get(line.menuItemId);
    const base = line.variantId ? item?.variants.find((v) => v.id === line.variantId)?.absolutePriceMinorUnits : item?.basePriceMinorUnits;
    if (!item || base === undefined) return line;

    const selectedModifiers = line.selectedModifiers.map((m) => {
      const option = item.modifierGroups.find((g) => g.id === m.modifierGroupId)?.options.find((o) => o.id === m.modifierOptionId);
      return option ? { ...m, priceDeltaMinorUnits: option.priceDeltaMinorUnits } : m;
    });
    const unitPriceMinorUnits = base + selectedModifiers.reduce((sum, m) => sum + m.priceDeltaMinorUnits, 0);
    if (unitPriceMinorUnits === line.unitPriceMinorUnits) return line;
    hasChanged = true;
    return { ...line, selectedModifiers, unitPriceMinorUnits, lineTotalMinorUnits: unitPriceMinorUnits * line.quantity };
  });
  return hasChanged ? repriced : lines;
}

export function calculateStaffOrderFinancials(
  items: StaffDraftLine[],
  runtimeMenu: RuntimeMenuReadModel
): StaffOrderFinancials {
  let netSubtotal = 0;
  let taxTotal = 0;

  for (const line of items) {
    const modifierSum = line.selectedModifiers.reduce((acc, m) => acc + m.priceDeltaMinorUnits, 0);
    const baseUnitPrice = line.unitPriceMinorUnits - modifierSum;

    const fin = calculateLineItemFinancials({
      unitPriceMinorUnits: Math.max(0, baseUnitPrice),
      modifierTotalMinorUnits: modifierSum,
      quantity: line.quantity,
      taxRateBps: runtimeMenu.defaultTaxRateBps || 0,
      pricesIncludeTax: runtimeMenu.pricesIncludeTax,
    });

    netSubtotal += fin.netSubtotalMinorUnits;
    taxTotal += fin.taxMinorUnits;
  }

  const orderTotals = calculateOrderTotals({
    netSubtotalMinorUnits: netSubtotal,
    taxTotalMinorUnits: taxTotal,
    isServiceChargeEnabled: runtimeMenu.isServiceChargeEnabled,
    serviceChargeRateBps: runtimeMenu.serviceChargeRateBps || 0,
  });

  return {
    netSubtotalMinorUnits: netSubtotal,
    taxMinorUnits: taxTotal,
    serviceChargeMinorUnits: orderTotals.serviceChargeMinorUnits,
    grandTotalMinorUnits: orderTotals.grandTotalMinorUnits,
  };
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `staff-ord-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export function getStaffDraftStorageKey(
  tenantId: string,
  branchId: string,
  sessionId: string,
  staffUserId: string
): string {
  return `ro_staff_order_draft_${tenantId}_${branchId}_${sessionId}_${staffUserId}`;
}

export function loadStaffOrderDraft(
  tenantId: string,
  branchId: string,
  sessionId: string,
  staffUserId: string
): StaffOrderDraft | null {
  try {
    const key = getStaffDraftStorageKey(tenantId, branchId, sessionId, staffUserId);
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StaffOrderDraft;
    if (
      parsed.tenantId !== tenantId ||
      parsed.branchId !== branchId ||
      parsed.sessionId !== sessionId ||
      parsed.staffUserId !== staffUserId
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveStaffOrderDraft(draft: StaffOrderDraft): void {
  try {
    const key = getStaffDraftStorageKey(
      draft.tenantId,
      draft.branchId,
      draft.sessionId,
      draft.staffUserId
    );
    localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Storage kotası veya erişim hatası durumunda sessizce devam edilir
  }
}

export function clearStaffOrderDraft(
  tenantId: string,
  branchId: string,
  sessionId: string,
  staffUserId: string
): void {
  try {
    const key = getStaffDraftStorageKey(tenantId, branchId, sessionId, staffUserId);
    localStorage.removeItem(key);
  } catch {
    // İhmal edilir
  }
}

/**
 * Computes deterministic signature for the current staff order lines and pricing policy.
 */
export function calculateStaffOrderPayloadSignature(
  items: StaffDraftLine[],
  pricingPolicyFingerprint: string,
  expectedTotalMinorUnits: number
): string {
  const deterministicItems: DeterministicOrderItemSignature[] = items.map((item) => ({
    menuItemId: item.menuItemId,
    itemVariantId: item.variantId,
    quantity: item.quantity,
    customerNote: item.customerNote,
    clientExpectedUnitPriceMinorUnits: item.unitPriceMinorUnits,
    selectedModifiers: item.selectedModifiers.map((m) => ({
      modifierGroupId: m.modifierGroupId,
      modifierOptionId: m.modifierOptionId,
    })),
  }));

  return computeOrderPayloadSignature({
    clientPricingPolicyFingerprint: pricingPolicyFingerprint,
    clientExpectedTotalMinorUnits: expectedTotalMinorUnits,
    items: deterministicItems,
  });
}

/**
 * Ensures idempotency key is preserved across retries of the exact same payload,
 * but refreshed whenever the payload content or pricing changes.
 */
export function resolveStaffOrderIdempotencyKey(
  existingDraft: StaffOrderDraft | null,
  newSignature: string
): { idempotencyKey: string; isReplayAttempt: boolean } {
  // Değişen içerik her zaman yeni anahtar alır; sunucu aynı anahtarla farklı siparişi reddeder.
  if (existingDraft?.idempotencyKey && existingDraft.lastPayloadSignature === newSignature) {
    return { idempotencyKey: existingDraft.idempotencyKey, isReplayAttempt: true };
  }

  return {
    idempotencyKey: generateIdempotencyKey(),
    isReplayAttempt: false,
  };
}
