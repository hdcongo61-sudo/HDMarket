import { useState, useEffect, useMemo, useContext, useCallback } from 'react';
import CountryContext from '../context/CountryContext';
import api from '../services/api';
import legacyCategoryGroups from '../data/categories';
import { BuildingOffice2Icon, CubeIcon, DevicePhoneMobileIcon, FireIcon, GlobeAltIcon, HeartIcon, HomeIcon, ShoppingBagIcon, SparklesIcon, TruckIcon } from '@heroicons/react/24/outline';

// Maps iconKey strings from the admin category model to Heroicons components.
// The keys are persisted values on Category documents in MongoDB — renaming a
// key silently breaks every category already saved with it, so they stay fixed
// even though the components they point to have changed.
const ICON_MAP = {
  Smartphone: DevicePhoneMobileIcon,
  Shirt: ShoppingBagIcon,
  Dumbbell: FireIcon,
  Home: HomeIcon,
  Factory: BuildingOffice2Icon,
  HeartPulse: HeartIcon,
  Car: TruckIcon,
  Truck: TruckIcon,
  Package: CubeIcon,
  ShoppingBag: ShoppingBagIcon,
  Sparkles: SparklesIcon,
  Globe: GlobeAltIcon
};

const DEFAULT_ICON = CubeIcon;

export const resolveIcon = (iconKey) => {
  if (!iconKey) return DEFAULT_ICON;
  return ICON_MAP[iconKey] || DEFAULT_ICON;
};

// Flattens the API tree into the legacy categoryGroups shape:
// [{ id, label, description, icon, options: [{ value, label }] }]
const normalizeTree = (tree = []) => {
  return tree
    .filter((node) => node.level === 0)
    .map((group) => {
      const children = (group.children || [])
        .filter((child) => child.level === 1)
        .map((child) => ({
          value: child.slug || child._id,
          label: child.name,
          id: child.id || child._id,
          parentId: group.id || group._id,
          path: child.path || '',
          productCount: typeof child.publicProductCount === 'number' ? child.publicProductCount : null,
          imageUrl: child.imageUrl || ''
        }));
      const rootValue = group.slug || group._id;
      return {
        id: rootValue,
        value: rootValue,
        label: group.name,
        description: group.description || '',
        icon: resolveIcon(group.iconKey),
        productCount: typeof group.publicProductCount === 'number' ? group.publicProductCount : null,
        imageUrl: group.imageUrl || '',
        options: children.length > 0
          ? children
          : [{
              value: rootValue,
              label: group.name,
              id: group.id || group._id,
              parentId: null,
              path: group.path || rootValue,
              productCount: typeof group.publicProductCount === 'number' ? group.publicProductCount : null
            }]
      };
    })
    .filter((group) => group.options.length > 0);
};

// Build a flat map of value → { value, label, group } for getCategoryMeta
const buildCategoryMap = (groups) => {
  const map = new Map();
  groups.forEach((group) => {
    if (group.value || group.id) {
      map.set(group.value || group.id, {
        value: group.value || group.id,
        label: group.label,
        group,
        isRoot: true,
        productCount: group.productCount ?? null
      });
    }
    group.options.forEach((option) => {
      map.set(option.value, { ...option, group, isRoot: option.value === (group.value || group.id) });
    });
  });
  return map;
};

// Build flat array of all options for allCategoryOptions
const buildAllOptions = (groups) => {
  return groups.flatMap((group) => group.options);
};

// Browse collections are real server filters over existing products; they are
// not fake database category IDs and are never offered as seller selections
// until added via the category manager.
const buildBrowseGroups = (groups, collections) => {
  const merged = groups.map(group => {
    const options = group.options.map(option => ({ ...option }));
    for (const item of collections.filter(c => c.rootSlug === group.id)) {
      const index = options.findIndex(option => option.value === item.slug);
      const detail = { value: item.slug, label: item.name,
        collectionParent: item.parent, productCount: item.productCount ?? null,
        isBrowseCollection: true };
      if (index >= 0) options[index] = { ...options[index], ...detail };
      else options.push(detail);
    }
    return { ...group, options };
  });
  return merged.sort((a, b) => Number((b.productCount ?? 0) > 0) - Number((a.productCount ?? 0) > 0));
};

export const populatedCategoryGroups = groups => {
  const available = groups.filter(group => (group.productCount ?? 0) > 0);
  return available.length ? available : groups;
};

const legacyBrowseAliases = {
  'pret-porter': 'fashion', 'bijoux': 'bijoux-montres', 'sacs': 'sacs-accessoires',
  audio: 'audio-video', 'sports,-loisirs': 'sports-loisirs',
  entretien: 'entretien-reparation', bus: 'bus-minibus', outils: 'outils-professionnels'
};

export default function useCategories() {
  const countryContext = useContext(CountryContext);
  const market = countryContext?.country;
  const scope = String(market?.id || market?._id || market?.code || 'default');
  const [result, setResult] = useState({ scope: null, tree: [], collections: [], error: null });

  useEffect(() => {
    let cancelled = false;
    let generation = 0;
    const fetchCategories = async (force = false) => {
      const request = ++generation;
      try {
        const { data } = await api.get('/categories/tree', {
          ...(market?.id || market?._id ? { headers: { 'x-country-id': market.id || market._id } } : {}),
          silentGlobalError: true,
          ...(force ? { skipCache: true } : {})
        });
        if (!cancelled && request === generation) setResult({
          scope, tree: Array.isArray(data?.tree) ? data.tree : [],
          collections: Array.isArray(data?.browseCollections) ? data.browseCollections : [],
          error: null
        });
      } catch (error) {
        if (!cancelled && request === generation) setResult({ scope, tree: [], collections: [], error });
      }
    };
    fetchCategories();
    const refresh = () => fetchCategories(true);
    window.addEventListener('hdmarket:categories-changed', refresh);
    return () => { cancelled = true; window.removeEventListener('hdmarket:categories-changed', refresh); };
  }, [scope]);
  const scoped = result.scope === scope;
  const tree = useMemo(() => scoped ? result.tree : [], [scoped, result.tree]);
  const collections = useMemo(() => scoped ? result.collections : [], [scoped, result.collections]);
  const categoryGroups = useMemo(() => normalizeTree(tree), [tree]);
  const effectiveCategoryGroups = useMemo(
    () => (categoryGroups.length > 0 ? categoryGroups : legacyCategoryGroups),
    [categoryGroups]
  );
  const browseCategoryGroups = useMemo(() => buildBrowseGroups(effectiveCategoryGroups, collections), [effectiveCategoryGroups, collections]);
  const categoryMap = useMemo(() => {
    const activeMap = buildCategoryMap(browseCategoryGroups);
    const map = buildCategoryMap([...legacyCategoryGroups, ...browseCategoryGroups]);
    for (const [oldValue, newValue] of Object.entries(legacyBrowseAliases)) {
      if (!activeMap.has(oldValue) && activeMap.has(newValue)) map.set(oldValue, activeMap.get(newValue));
    }
    return map;
  }, [browseCategoryGroups]);
  const allCategoryOptions = useMemo(() => buildAllOptions(effectiveCategoryGroups), [effectiveCategoryGroups]);

  const getCategoryMeta = useCallback(value => categoryMap.get(value) || null, [categoryMap]);

  return {
    categoryGroups: effectiveCategoryGroups,
    dynamicCategoryGroups: categoryGroups,
    effectiveCategoryGroups,
    browseCategoryGroups,
    allCategoryOptions,
    getCategoryMeta,
    loading: !scoped,
    error: scoped ? result.error : null,
    rawTree: tree
  };
}
