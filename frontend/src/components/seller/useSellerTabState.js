import { useLayoutEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';

// Only view preferences are stored here; no customer or order records.
// The layout discards this memory on account/country change or workspace exit.
export default function useSellerTabState(name, initialValue) {
  const { tabMemory } = useOutletContext() || {};
  const [value, setValue] = useState(() => tabMemory?.has(name) ? tabMemory.get(name) : initialValue);
  useLayoutEffect(() => {
    tabMemory?.set(name, value);
  }, [tabMemory, name, value]);
  return [value, setValue];
}
