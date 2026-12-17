import type { AvailabilityContract, CategoryContract, MenuContract, MenuItemContract, RuntimeMenuReadModel } from '@restaurant-order/contracts';
import { bump, bySortOrder, DemoHttpError, DemoRequest, find, route, touch } from '../http';
import { emit, isItemAvailable, policyFingerprint, settingsOf } from '../orders';
import { slugify } from '../seedMenu';
import { DemoState, newId, nowIso } from '../state';

const B = '/catalog/branches/*';
const M = `${B}/menus/*`;
const I = `${M}/items/*`;
const G = `${B}/modifier-groups`;

/** Gövdeden yalnızca izin verilen alanları alır; kimlik ve sürüm istekle değiştirilemez. */
const pick = (body: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((k) => body[k] !== undefined).map((k) => [k, body[k]]));
const ITEM = ['categoryId', 'name', 'slug', 'shortDescription', 'fullDescription', 'imageUrl', 'sortOrder', 'basePriceMinorUnits', 'spicyLevel', 'dietaryTags', 'allergenTags', 'preparationStationId'];

const menuAt = (r: DemoRequest) => find(r.state.menus, r.params[1], 'Menü');
const categoryAt = (r: DemoRequest) => find(r.state.categories, r.params[2], 'Kategori');
const itemAt = (r: DemoRequest) => find(r.state.items, r.params[2], 'Ürün');
const variantsAt = (r: DemoRequest) => (itemAt(r).variants ??= []);
const variantAt = (r: DemoRequest) => find(variantsAt(r), r.params[3], 'Porsiyon');
const groupAt = (r: DemoRequest) => find(r.state.groups, r.params[1], 'Seçenek grubu');
const optionsAt = (r: DemoRequest) => (groupAt(r).options ??= []);
const optionAt = (r: DemoRequest) => find(optionsAt(r), r.params[2], 'Seçenek');
const scope = ({ state, params }: DemoRequest) => ({ id: newId(), tenantId: state.tenantId, branchId: params[0]!, concurrencyToken: newId() });
const active = <T extends { isActive: boolean; sortOrder: number }>(list: T[] | undefined): T[] => (list ?? []).filter((x) => x.isActive).sort(bySortOrder);

function assertFreeSlug(list: { slug: string }[], slug: string): void {
  if (list.some((x) => x.slug === slug)) throw new DemoHttpError(409, 'Bu slug zaten kullanılıyor.');
}

function edit<T extends { concurrencyToken: string }>(at: (r: DemoRequest) => T, keys: string[], fixed: Record<string, unknown> = {}) {
  return (r: DemoRequest): T => {
    const entity = at(r);
    touch(entity, r);
    return Object.assign(entity, pick(r.body, keys), fixed);
  };
}

function reorder<T extends { id: string; sortOrder: number; concurrencyToken: string }>(listAt: (r: DemoRequest) => T[]) {
  return (r: DemoRequest): T[] => {
    const list = listAt(r);
    (r.body.items as { id: string; sortOrder?: number }[]).forEach((x, index) => {
      const entity = find(list, x.id);
      entity.sortOrder = x.sortOrder ?? index;
      bump(entity);
    });
    return [...list].sort(bySortOrder);
  };
}

/** Ürünler bağlı grubun kopyasını taşır; grup değişince kopyalar yenilenir. */
function refreshGroups<T>(handle: (r: DemoRequest) => T) {
  return (r: DemoRequest): T => {
    const result = handle(r);
    for (const link of r.state.items.flatMap((i) => i.modifierGroups ?? [])) {
      const group = r.state.groups.find((g) => g.id === link.modifierGroupId);
      if (group) Object.assign(link, { name: group.name, minSelections: group.minSelections, maxSelections: group.maxSelections, isActive: group.isActive, options: group.options });
    }
    return result;
  };
}

const runtimeItem = (state: DemoState, i: MenuItemContract) => ({
  id: i.id, name: i.name, slug: i.slug, shortDescription: i.shortDescription, fullDescription: i.fullDescription, imageUrl: i.imageUrl, basePriceMinorUnits: i.basePriceMinorUnits, sortOrder: i.sortOrder,
  spicyLevel: i.spicyLevel, dietaryTags: i.dietaryTags, allergenTags: i.allergenTags, isAvailable: isItemAvailable(state, i.id), expectedAvailableAtUtc: null,
  variants: active(i.variants).map(({ id, name, code, absolutePriceMinorUnits, sortOrder, isDefault }) => ({
    id, name, code, absolutePriceMinorUnits, sortOrder, isDefault, isAvailable: isItemAvailable(state, i.id), expectedAvailableAtUtc: null,
  })),
  modifierGroups: active(i.modifierGroups).map((g) => ({
    id: g.modifierGroupId, name: g.name, minSelections: g.minSelections, maxSelections: g.maxSelections, sortOrder: g.sortOrder,
    options: active(g.options).map(({ id, name, priceDeltaMinorUnits, sortOrder, isDefault }) => ({ id, name, priceDeltaMinorUnits, sortOrder, isDefault })),
  })),
});

function runtimeMenu({ state, params }: DemoRequest): RuntimeMenuReadModel {
  const branchId = params[0]!;
  const { currency, pricesIncludeTax, defaultTaxRateBps, isServiceChargeEnabled, serviceChargeRateBps } = settingsOf(state, branchId);
  return {
    branchId, currency, pricesIncludeTax, defaultTaxRateBps, isServiceChargeEnabled, serviceChargeRateBps, pricingPolicyFingerprint: policyFingerprint(state, branchId),
    menus: state.menus.filter((m) => m.branchId === branchId && m.status === 'Active').sort(bySortOrder).map((m) => ({
      id: m.id, name: m.name, slug: m.slug, description: m.description, sortOrder: m.sortOrder,
      categories: active(state.categories.filter((c) => c.menuId === m.id)).map((c) => ({
        id: c.id, name: c.name, slug: c.slug, description: c.description, sortOrder: c.sortOrder, items: active(state.items.filter((i) => i.categoryId === c.id)).map((i) => runtimeItem(state, i)),
      })),
    })),
  };
}

function setAvailability(isAvailable: boolean) {
  return ({ state, params, body }: DemoRequest): AvailabilityContract => {
    const item = find(state.items, params[2], 'Ürün');
    let entry = state.availability.find((a) => a.menuItemId === item.id);
    if (!entry) {
      entry = { id: newId(), branchId: item.branchId, menuItemId: item.id, itemVariantId: null, isAvailable, reasonCode: 'Manual', note: null, expectedAvailableAtUtc: null, concurrencyToken: newId() };
      state.availability.push(entry);
    }
    Object.assign(entry, { isAvailable, reasonCode: body.reasonCode ?? 'Manual', note: body.note ?? null, concurrencyToken: newId() });
    emit(state, item.branchId, 'menu.item_availability_changed', item.id, {
      menu_item_id: item.id, item_variant_id: null, is_available: isAvailable, reason_code: entry.reasonCode, changed_at_utc: nowIso(),
    });
    return entry;
  };
}

export const catalogRoutes = [
  route('GET', `${B}/runtime-menu`, runtimeMenu),
  route('GET', `${B}/availability`, ({ state, params }) => state.availability.filter((a) => a.branchId === params[0])),
  route('GET', `${B}/menus`, ({ state, params }) => state.menus.filter((m) => m.branchId === params[0]).sort(bySortOrder)),
  route('POST', `${B}/menus`, (r) => {
    assertFreeSlug(r.state.menus.filter((m) => m.branchId === r.params[0]), r.body.slug);
    const menu: MenuContract = { ...scope(r), name: r.body.name, slug: r.body.slug, description: r.body.description || null, sortOrder: r.body.sortOrder ?? 0, status: 'Draft' };
    r.state.menus.push(menu);
    return menu;
  }),
  route('PUT', M, edit(menuAt, ['name', 'description', 'sortOrder'])),
  route('POST', `${M}/activate`, edit(menuAt, [], { status: 'Active' })),
  route('POST', `${M}/archive`, edit(menuAt, [], { status: 'Archived' })),

  route('GET', `${M}/categories`, ({ state, params }) => state.categories.filter((c) => c.menuId === params[1]).sort(bySortOrder)),
  route('POST', `${M}/categories/reorder`, reorder((r) => r.state.categories.filter((c) => c.menuId === r.params[1]))),
  route('POST', `${M}/categories`, (r) => {
    assertFreeSlug(r.state.categories.filter((c) => c.menuId === r.params[1]), r.body.slug);
    const category: CategoryContract = { ...scope(r), menuId: r.params[1]!, name: r.body.name, slug: r.body.slug, description: r.body.description || null, sortOrder: r.body.sortOrder ?? 0, isActive: true };
    r.state.categories.push(category);
    return category;
  }),
  route('PUT', `${M}/categories/*`, edit(categoryAt, ['name', 'slug', 'description', 'sortOrder'])),
  route('POST', `${M}/categories/*/activate`, edit(categoryAt, [], { isActive: true })),
  route('POST', `${M}/categories/*/deactivate`, edit(categoryAt, [], { isActive: false })),
  route('POST', `${M}/categories/*/items/reorder`, reorder((r) => r.state.items.filter((i) => i.categoryId === r.params[2]))),

  route('GET', `${M}/items`, ({ state, params, query }) => {
    const category = query.get('categoryId');
    return state.items.filter((i) => i.menuId === params[1] && (!category || i.categoryId === category)).sort(bySortOrder);
  }),
  route('POST', `${M}/items`, (r) => {
    assertFreeSlug(r.state.items.filter((i) => i.menuId === r.params[1]), r.body.slug);
    const item: MenuItemContract = {
      ...scope(r), menuId: r.params[1]!, categoryId: '', name: '', slug: '', shortDescription: null, fullDescription: null, imageUrl: null, basePriceMinorUnits: 0, sortOrder: 0, isActive: true,
      spicyLevel: 0, dietaryTags: [], allergenTags: [], preparationStationId: r.state.stations.find((s) => s.branchId === r.params[0] && s.stationType === 'Kitchen')?.id ?? null,
      variants: [], modifierGroups: [], ...pick(r.body, ITEM),
    };
    r.state.items.push(item);
    return item;
  }),
  route('PUT', I, edit(itemAt, ITEM)),
  route('PUT', `${I}/price`, edit(itemAt, ['basePriceMinorUnits'])),
  route('PUT', `${I}/metadata`, edit(itemAt, ['spicyLevel', 'dietaryTags', 'allergenTags'])),
  route('POST', `${I}/activate`, edit(itemAt, [], { isActive: true })),
  route('POST', `${I}/deactivate`, edit(itemAt, [], { isActive: false })),
  route('POST', `${I}/quick-86`, setAvailability(false)),
  route('POST', `${I}/restock`, setAvailability(true)),

  route('GET', `${I}/variants`, (r) => [...variantsAt(r)].sort(bySortOrder)),
  route('POST', `${I}/variants/reorder`, reorder(variantsAt)),
  route('POST', `${I}/variants`, (r) => {
    const list = variantsAt(r);
    const { name, code = slugify(name).toUpperCase(), absolutePriceMinorUnits = 0, sortOrder = list.length, isDefault = list.length === 0 } = r.body;
    const variant = { id: newId(), name, code, absolutePriceMinorUnits, sortOrder, isDefault, isActive: true, concurrencyToken: newId() };
    list.push(variant);
    return variant;
  }),
  route('PUT', `${I}/variants/*`, edit(variantAt, ['name', 'code', 'absolutePriceMinorUnits', 'sortOrder', 'isDefault', 'isActive'])),
  route('PUT', `${I}/variants/*/price`, edit(variantAt, ['absolutePriceMinorUnits'])),
  route('POST', `${I}/modifier-groups`, refreshGroups((r) => {
    const item = itemAt(r);
    touch(item, r);
    const links = (item.modifierGroups ??= []);
    const { modifierGroupId } = r.body;
    if (!links.some((g) => g.modifierGroupId === modifierGroupId)) links.push({ modifierGroupId, name: '', minSelections: 0, maxSelections: 1, sortOrder: links.length, isActive: true, options: [] });
    return item;
  })),
  route('DELETE', `${I}/modifier-groups/*`, (r) => {
    const item = itemAt(r);
    touch(item, r);
    item.modifierGroups = (item.modifierGroups ?? []).filter((g) => g.modifierGroupId !== r.params[3]);
    return item;
  }),

  route('GET', G, ({ state, params }) => state.groups.filter((g) => g.branchId === params[0]).map((g) => ({ ...g, options: [...(g.options ?? [])].sort(bySortOrder) }))),
  route('POST', G, (r) => {
    const { name, minSelections = 0, maxSelections = 1 } = r.body;
    const group = { id: newId(), branchId: r.params[0]!, name, minSelections, maxSelections, sortOrder: r.state.groups.length, isActive: true, concurrencyToken: newId(), options: [] };
    r.state.groups.push(group);
    return group;
  }),
  route('PUT', `${G}/*`, refreshGroups(edit(groupAt, ['name', 'minSelections', 'maxSelections', 'sortOrder', 'isActive']))),
  route('POST', `${G}/*/options/reorder`, refreshGroups(reorder(optionsAt))),
  route('POST', `${G}/*/options`, refreshGroups((r) => {
    const list = optionsAt(r);
    const { name, priceDeltaMinorUnits = 0, isDefault = false } = r.body;
    const option = { id: newId(), modifierGroupId: r.params[1]!, name, priceDeltaMinorUnits, sortOrder: list.length, isDefault, isActive: true, concurrencyToken: newId() };
    list.push(option);
    return option;
  })),
  route('PUT', `${G}/*/options/*`, refreshGroups(edit(optionAt, ['name', 'priceDeltaMinorUnits', 'sortOrder', 'isDefault', 'isActive']))),
  route('PUT', `${G}/*/options/*/price`, refreshGroups(edit(optionAt, ['priceDeltaMinorUnits']))),
];
