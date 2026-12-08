import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const marketModule: BuildingModuleDefinition = {
  id: 'market',
  entityType: 'building',
  tier: 2,
  visualKind: 'market',
  getParams: (params) => params.buildings.market,
};
