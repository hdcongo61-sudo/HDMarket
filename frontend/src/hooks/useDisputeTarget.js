import { useLocation } from 'react-router-dom';

function revealDispute(node) {
  if (!node) return;
  requestAnimationFrame(() => {
    if (!node.isConnected) return;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: 'start', behavior: 'instant' });
  });
}

export default function useDisputeTarget() {
  const { search } = useLocation();
  const id = new URLSearchParams(search).get('disputeId');
  const disputeId = /^[a-f0-9]{24}$/i.test(id) ? id.toLowerCase() : '';
  return {
    disputeId,
    targetProps: itemId => disputeId && itemId === disputeId
      ? { ref: revealDispute, tabIndex: -1, style: { scrollMarginTop: '7rem', outline: '2px solid #ea580c' } }
      : {}
  };
}
