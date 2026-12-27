import type { CoreConfig } from '../core/types';

/** The board's required return per quarter (see CoreConfig.finance.capitalChargePerQuarter). */
export const DEFAULT_CAPITAL_CHARGE_PER_QUARTER = 0.025;
export const capitalChargeRate = (config: Pick<CoreConfig, 'finance'>) => config.finance.capitalChargePerQuarter ?? DEFAULT_CAPITAL_CHARGE_PER_QUARTER;
