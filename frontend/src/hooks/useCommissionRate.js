import { useMemo } from 'react';
import { useAppSettings } from '../context/AppSettingsContext';

const DEFAULT_COMMISSION_RATE = 3;

const resolveCommissionRateValue = (values = [], fallback = DEFAULT_COMMISSION_RATE) => {
  for (const candidate of values) {
    if (candidate === null || candidate === undefined || candidate === '' || typeof candidate === 'boolean') continue;
    const parsed = Number(candidate);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return fallback;
};

const formatCommissionRateLabel = (value) => {
  const rounded = Number(Number(value || 0).toFixed(2));
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(/\.?0+$/, '');
};

export default function useCommissionRate() {
  const { runtime, app, getRuntimeValue } = useAppSettings();

  const configuredRate = useMemo(
    () =>
      resolveCommissionRateValue([
        getRuntimeValue?.('commission_rate'),
        getRuntimeValue?.('commissionRate'),
        runtime?.commission_rate,
        runtime?.commissionRate,
        app?.commissionRate
      ], null),
    [app?.commissionRate, getRuntimeValue, runtime?.commissionRate, runtime?.commission_rate]
  );

  const commissionRatePercent = configuredRate ?? DEFAULT_COMMISSION_RATE;
  const commissionRateLabel = useMemo(
    () => formatCommissionRateLabel(commissionRatePercent),
    [commissionRatePercent]
  );

  return {
    commissionRatePercent,
    commissionRateLabel,
    hasConfiguredRate: configuredRate !== null
  };
}
