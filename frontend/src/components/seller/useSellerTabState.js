import { useLayoutEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';

// Only view preferences are stored here; no customer or order records.
// The current login can leave and return to the seller workspace.
// Account/country changes and logout discard its view memory.
export default function useSellerTabState(name, initialValue) {
  const { tabMemory } = useOutletContext() || {};
  const [value, setValue] = useState(() => tabMemory?.has(name) ? tabMemory.get(name) : initialValue);
  useLayoutEffect(() => {
    tabMemory?.set(name, value);
  }, [tabMemory, name, value]);
  return [value, setValue];
}
