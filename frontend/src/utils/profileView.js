const staffLabels = new Map([['admin', 'Administrateur'], ['manager', 'Gestionnaire'], ['founder', 'Fondateur']]);

// Presentation only. Admin routes still enforce the user's permissions.
export function profileView(user) {
  const staffLabel = staffLabels.get(user?.role);
  const kind = staffLabel ? 'staff' : user?.accountType === 'shop' ? 'shop' : 'personal';
  const tabs = {
    staff: ['profile', 'notifications', 'security'],
    personal: ['profile', 'orders', 'stats', 'notifications', 'security'],
    shop: ['profile', 'shop', 'stats', 'performance', 'notifications', 'security']
  }[kind];
  return { kind, staffLabel, tabs };
}
