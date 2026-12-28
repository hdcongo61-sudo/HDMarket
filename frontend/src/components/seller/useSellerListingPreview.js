import { useEffect, useState } from 'react';
import { useSellerScope } from './useSellerResource';
import { clearSellerListingPreview, sellerPreviewGeneration } from '../../utils/sellerSessionMemory';
import { readSellerListingPreview, sellerPreviewIdentity, writeSellerListingPreview } from '../../utils/sellerListingPreview';

export default function useSellerListingPreview(request) {
  const scope = useSellerScope();
  const [preview, setPreview] = useState(null);
  const { data, updatedAt, denied } = request;
  useEffect(() => {
    let active = true;
    if (denied) {
      clearSellerListingPreview();
      setPreview(null);
      return;
    }
    const generation = sellerPreviewGeneration();
    sellerPreviewIdentity(scope).then(identity => {
      if (!active || !identity || generation !== sellerPreviewGeneration()) return;
      if (Array.isArray(data)) {
        writeSellerListingPreview(identity, data, updatedAt, generation);
      } else {
        setPreview({key: scope.key, token: scope.token, view: readSellerListingPreview(identity)});
      }
    });
    return () => { active = false; };
  }, [scope.key, scope.token, data, updatedAt, denied]);
  return !denied && !data && preview?.key === scope.key && preview.token === scope.token ? preview.view : null;
}
