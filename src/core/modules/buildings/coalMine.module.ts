import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const coalMineModule: BuildingModuleDefinition = {
  id: 'coal_mine',
  entityType: 'building',
  tier: 2,
  visualKind: 'coal_mine',
  getParams: (params) => params.buildings.coal_mine,
};
