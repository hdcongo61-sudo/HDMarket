# HDMarket — interface design

The marketplace is built for shopping, selling, and order management. Product photos, availability, price, trust, and the next action have priority over decoration.

- Use the existing brand orange for primary actions and selected states, white surfaces, warm neutral backgrounds, and subtle dividers. Keep green, amber and red meaningful (delivery, payment, warnings and destructive actions). Keep provider branding, including WhatsApp.
- Use shared typography and radius tokens in `frontend/src/index.css`. Prefer 8–16 px corners, consistent spacing, and flat cards; reserve elevation for overlays and menus. Don't add gradients, floating decorative shapes, glow, or hover lift to ordinary cards.
- Use short, specific French labels instead of promotional filler or duplicate headings. Do not invent prices, availability, savings or urgency; render backend state.
- Movement explains an interaction: real loading/progress, tab and menu transitions, a favorite action, gesture feedback. No looping promotional shine, idle pulsing, decorative scroll entrances or simulated pending states. Respect reduced motion.
- Keep layouts usable at 320, 390 and 1366 px. Interactive targets must be easy to hit. Preserve stable content, scroll and filters when navigating; prioritize actual product imagery, understandable errors and recovery.
- Preserve existing feature flags, admin-supplied images, financial logic, and accessibility. Test with representative product/variant data and real network-state transitions.
